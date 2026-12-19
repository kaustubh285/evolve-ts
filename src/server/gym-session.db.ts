// Server-only DB helpers for D-Terra's logger (T2): reading sessions, "last time", and
// one write per action. Only import this from inside handlers (see gym.db.ts for why).
//
// Every write takes ids made on the phone and is safe to send twice: a create whose id
// already exists does nothing, and updates set state ("this set is done, with these
// values") rather than change it ("one more set"). That's the shape T4's offline queue
// needs. Every write checks the row belongs to the user through its session.

import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  max,
  ne,
  sql,
} from "drizzle-orm";
import { db, type Tx } from "#/db";
import { gymExercise, gymSession, gymSessionItem, gymSet } from "#/db/schema";
import {
  durationMinutes,
  fitsTrackingType,
  type LastTime,
  needsSkipReason,
  resolveItemStatus,
  type SetValues,
  type Target,
  targetsFrom,
} from "#/lib/gym/logger";
import type { GymItemStatus, GymSkipReason } from "#/lib/zod-schemas/gym";

type Q = Tx | typeof db;

// ── Reads ────────────────────────────────────────────────────────────────────

/** A session with its items in order, each with its exercise and its sets in order. */
const withItems = {
  items: {
    where: isNull(gymSessionItem.deletedAt),
    orderBy: [asc(gymSessionItem.position)],
    with: {
      exercise: {
        columns: {
          id: true as const,
          name: true as const,
          trackingType: true as const,
          images: true as const,
        },
      },
      sets: {
        where: isNull(gymSet.deletedAt),
        orderBy: [asc(gymSet.position)],
      },
    },
  },
};

export async function loadSession(q: Q, userId: string, id: string) {
  return q.query.gymSession.findFirst({
    where: (s, { and, eq, isNull }) =>
      and(eq(s.id, id), eq(s.userId, userId), isNull(s.deletedAt)),
    with: withItems,
  });
}

export type SessionFull = NonNullable<Awaited<ReturnType<typeof loadSession>>>;

/**
 * Sessions on some dates, oldest first within a day. Drafts (a plan, not something that
 * happened) only when asked for: D-Sol and the history leave them out.
 */
export async function sessionsOn(
  userId: string,
  filter: { from: string; to: string } | { dates: string[] },
  { drafts = false } = {},
) {
  if ("dates" in filter && filter.dates.length === 0) return [];
  return db.query.gymSession.findMany({
    where: (s, { and, eq, gte, lte, inArray, isNull, ne }) =>
      and(
        eq(s.userId, userId),
        "dates" in filter
          ? inArray(s.date, filter.dates)
          : and(gte(s.date, filter.from), lte(s.date, filter.to)),
        isNull(s.deletedAt),
        drafts ? undefined : ne(s.status, "draft"),
      ),
    orderBy: (s, { asc }) => [asc(s.date), asc(s.startedAt), asc(s.createdAt)],
    with: withItems,
  });
}

/** The most recent submitted session on or before `date`, or null. */
async function lastSubmitted(q: Q, userId: string, date: string) {
  const [row] = await q
    .select({
      id: gymSession.id,
      date: gymSession.date,
      title: gymSession.title,
    })
    .from(gymSession)
    .where(
      and(
        eq(gymSession.userId, userId),
        isNull(gymSession.deletedAt),
        eq(gymSession.status, "submitted"),
        lte(gymSession.date, date),
      ),
    )
    .orderBy(
      desc(gymSession.date),
      sql`${gymSession.submittedAt} desc nulls last`,
    )
    .limit(1);
  return row ?? null;
}

/**
 * For each exercise: its finished sets from the most recent submitted session on or
 * before `date` where it had any (not counting `excludeSessionId`, the one being
 * logged). Skipped and swapped items have no finished sets, so they never count.
 */
export async function lastTimeFor(
  q: Q,
  userId: string,
  exerciseIds: string[],
  { date, excludeSessionId }: { date: string; excludeSessionId?: string },
): Promise<Map<string, LastTime>> {
  const result = new Map<string, LastTime>();
  if (exerciseIds.length === 0) return result;

  const latest = await q
    .selectDistinctOn([gymSessionItem.exerciseId], {
      exerciseId: gymSessionItem.exerciseId,
      itemId: gymSessionItem.id,
      date: gymSession.date,
    })
    .from(gymSessionItem)
    .innerJoin(gymSession, eq(gymSession.id, gymSessionItem.sessionId))
    .where(
      and(
        eq(gymSession.userId, userId),
        isNull(gymSession.deletedAt),
        isNull(gymSessionItem.deletedAt),
        eq(gymSession.status, "submitted"),
        lte(gymSession.date, date),
        excludeSessionId ? ne(gymSession.id, excludeSessionId) : undefined,
        inArray(gymSessionItem.exerciseId, [...new Set(exerciseIds)]),
        // Written out in full: inside a sql`` subquery Drizzle may leave column names
        // unqualified, and "item_id" = "id" would then compare gym_set with itself.
        sql`exists (select 1 from "gym_set" where "gym_set"."item_id" = "gym_session_item"."id" and "gym_set"."deleted_at" is null and "gym_set"."completed_at" is not null)`,
      ),
    )
    .orderBy(
      gymSessionItem.exerciseId,
      desc(gymSession.date),
      sql`${gymSession.submittedAt} desc nulls last`,
      desc(gymSessionItem.position),
    );
  if (latest.length === 0) return result;

  const sets = await q
    .select()
    .from(gymSet)
    .where(
      and(
        inArray(
          gymSet.itemId,
          latest.map((l) => l.itemId),
        ),
        isNull(gymSet.deletedAt),
        isNotNull(gymSet.completedAt),
      ),
    )
    .orderBy(asc(gymSet.position));

  for (const l of latest) {
    result.set(l.exerciseId, {
      date: l.date,
      sets: sets
        .filter((s) => s.itemId === l.itemId)
        .map((s) => ({
          weightKg: s.weightKg,
          reps: s.reps,
          distanceM: s.distanceM,
          durationSec: s.durationSec,
          rpe: s.rpe,
        })),
    });
  }
  return result;
}

/** A date's sessions (drafts too), the one still open, and what Repeat would copy. */
export async function loadDay(userId: string, date: string) {
  const [sessions, repeatFrom] = await Promise.all([
    sessionsOn(userId, { dates: [date] }, { drafts: true }),
    lastSubmitted(db, userId, date),
  ]);
  // In progress beats a draft (you're mid-workout); the newest of each.
  const open =
    sessions.filter((s) => s.status === "in_progress").at(-1) ??
    sessions.filter((s) => s.status === "draft").at(-1) ??
    null;
  return { sessions, open, repeatFrom };
}

// ── Ownership ────────────────────────────────────────────────────────────────

async function ownedSession(tx: Tx, userId: string, id: string) {
  const [row] = await tx
    .select()
    .from(gymSession)
    .where(
      and(
        eq(gymSession.id, id),
        eq(gymSession.userId, userId),
        isNull(gymSession.deletedAt),
      ),
    );
  if (!row) throw new Error("Session not found");
  return row;
}

/** The item, its session and its exercise's tracking type; throws if not the user's. */
async function ownedItem(tx: Tx, userId: string, itemId: string) {
  const [row] = await tx
    .select({
      item: gymSessionItem,
      session: gymSession,
      trackingType: gymExercise.trackingType,
    })
    .from(gymSessionItem)
    .innerJoin(gymSession, eq(gymSession.id, gymSessionItem.sessionId))
    .innerJoin(gymExercise, eq(gymExercise.id, gymSessionItem.exerciseId))
    .where(
      and(
        eq(gymSessionItem.id, itemId),
        eq(gymSession.userId, userId),
        isNull(gymSessionItem.deletedAt),
        isNull(gymSession.deletedAt),
      ),
    );
  if (!row) throw new Error("Exercise not found in this session");
  return row;
}

async function ownedExercise(tx: Tx, userId: string, id: string) {
  const [row] = await tx
    .select()
    .from(gymExercise)
    .where(
      and(
        eq(gymExercise.id, id),
        eq(gymExercise.userId, userId),
        isNull(gymExercise.deletedAt),
      ),
    );
  if (!row) throw new Error("Exercise not found");
  return row;
}

/** True when a row with this id exists at all (any user): a repeated create. */
async function exists(
  tx: Tx,
  table: typeof gymSession | typeof gymSessionItem | typeof gymSet,
  id: string,
) {
  const [row] = await tx
    .select({ id: table.id })
    .from(table)
    .where(eq(table.id, id));
  return !!row;
}

// ── Writes ───────────────────────────────────────────────────────────────────

type NewSet = { itemId: string; position: number } & Partial<{
  targetWeightKg: number | null;
  targetReps: number | null;
  targetDistanceM: number | null;
  targetDurationSec: number | null;
}>;

const targetColumns = (t: Target) => ({
  targetWeightKg: t.weightKg,
  targetReps: t.reps,
  targetDistanceM: t.distanceM,
  // gym_set needs a positive duration.
  targetDurationSec: t.durationSec && t.durationSec > 0 ? t.durationSec : null,
});

/** `count` sets for an item, targets from `targets` where there is one. */
function plannedSets(
  itemId: string,
  count: number,
  targets: Target[],
): NewSet[] {
  return Array.from({ length: Math.max(1, count) }, (_, position) => ({
    itemId,
    position,
    ...(targets[position] ? targetColumns(targets[position]) : {}),
  }));
}

/**
 * Starts a session on `date`: empty, or a repeat of the last submitted session. A repeat
 * copies its exercises in order (not the swapped-out ones), each with as many sets as
 * last time and last time's numbers as targets. "Last time" is per exercise, so an
 * exercise skipped in that session gets the numbers from the time before.
 */
export async function startSession(
  tx: Tx,
  userId: string,
  input: { id: string; date: string; mode: "empty" | "repeat" },
) {
  if (await exists(tx, gymSession, input.id)) {
    await ownedSession(tx, userId, input.id); // a resend: just check it's ours
    return { id: input.id };
  }

  const from =
    input.mode === "repeat"
      ? await lastSubmitted(tx, userId, input.date)
      : null;
  if (input.mode === "repeat" && !from)
    throw new Error("No finished session to repeat yet");

  await tx.insert(gymSession).values({
    id: input.id,
    userId,
    date: input.date,
    status: "draft",
    source: input.mode === "repeat" ? "repeat" : "manual",
    title: from?.title ?? null,
  });
  if (!from) return { id: input.id };

  const source = await loadSession(tx, userId, from.id);
  const items = (source?.items ?? []).filter((i) => i.status !== "swapped");
  if (items.length === 0) return { id: input.id };

  const last = await lastTimeFor(
    tx,
    userId,
    items.map((i) => i.exerciseId),
    { date: input.date, excludeSessionId: input.id },
  );
  const itemRows = items.map((item, position) => ({
    id: crypto.randomUUID(),
    sessionId: input.id,
    exerciseId: item.exerciseId,
    position,
    status: "planned" as const,
  }));
  await tx.insert(gymSessionItem).values(itemRows);

  const setRows = items.flatMap((item, i) => {
    const prev = last.get(item.exerciseId);
    if (prev)
      return plannedSets(
        itemRows[i].id,
        prev.sets.length,
        targetsFrom(prev.sets),
      );
    // Never finished anywhere: same number of sets, with the targets it had.
    return plannedSets(
      itemRows[i].id,
      item.sets.length,
      item.sets.map((s) => ({
        weightKg: s.targetWeightKg,
        reps: s.targetReps,
        distanceM: s.targetDistanceM,
        durationSec: s.targetDurationSec,
      })),
    );
  });
  await tx.insert(gymSet).values(setRows);
  return { id: input.id };
}

/**
 * Adds an exercise at the end, or swaps one (`replacesItemId`): the new item goes right
 * after the busy one, which is marked swapped (not skipped). Sets: last time's for this
 * exercise as targets; a swap gets as many sets as the busy one had left.
 *
 * Status: planned while the session is still a draft (it's part of the plan), added once
 * it has started. A swap replaces a planned item with a planned one, and an added one
 * with an added one.
 */
export async function addItem(
  tx: Tx,
  userId: string,
  input: {
    id: string;
    sessionId: string;
    exerciseId: string;
    replacesItemId: string | null;
  },
) {
  if (await exists(tx, gymSessionItem, input.id)) {
    await ownedItem(tx, userId, input.id);
    return { id: input.id };
  }
  const session = await ownedSession(tx, userId, input.sessionId);
  await ownedExercise(tx, userId, input.exerciseId);

  let position: number;
  let status: GymItemStatus = session.status === "draft" ? "planned" : "added";
  let setCount: number | null = null;

  if (input.replacesItemId) {
    const { item: busy } = await ownedItem(tx, userId, input.replacesItemId);
    if (busy.sessionId !== session.id)
      throw new Error("That exercise is in another session");
    if (busy.status === "swapped") throw new Error("Already swapped");

    const busySets = await tx
      .select({ completedAt: gymSet.completedAt })
      .from(gymSet)
      .where(and(eq(gymSet.itemId, busy.id), isNull(gymSet.deletedAt)));
    setCount = busySets.filter((s) => !s.completedAt).length;
    status = busy.status === "added" ? "added" : "planned";

    position = busy.position + 1;
    await tx
      .update(gymSessionItem)
      .set({ position: sql`${gymSessionItem.position} + 1` })
      .where(
        and(
          eq(gymSessionItem.sessionId, session.id),
          gt(gymSessionItem.position, busy.position),
        ),
      );
    await tx
      .update(gymSessionItem)
      .set({ status: "swapped" })
      .where(eq(gymSessionItem.id, busy.id));
  } else {
    const [{ top }] = await tx
      .select({ top: max(gymSessionItem.position) })
      .from(gymSessionItem)
      .where(eq(gymSessionItem.sessionId, session.id));
    position = (top ?? -1) + 1;
  }

  await tx.insert(gymSessionItem).values({
    id: input.id,
    sessionId: session.id,
    exerciseId: input.exerciseId,
    position,
    status,
    replacesItemId: input.replacesItemId,
  });

  const prev = (
    await lastTimeFor(tx, userId, [input.exerciseId], {
      date: session.date,
      excludeSessionId: session.id,
    })
  ).get(input.exerciseId);
  const targets = prev ? targetsFrom(prev.sets) : [];
  await tx
    .insert(gymSet)
    .values(plannedSets(input.id, setCount ?? targets.length, targets));
  return { id: input.id };
}

/**
 * Skip (one tap, no reason asked) or un-skip an exercise. Un-skipping makes it planned:
 * at submit that becomes done if a set got finished. (An added item that's skipped and
 * un-skipped comes back as planned, so it ends up "done", not "added". Rare enough.)
 */
export async function skipItem(
  tx: Tx,
  userId: string,
  input: { itemId: string; skipped: boolean },
) {
  const { item } = await ownedItem(tx, userId, input.itemId);
  if (item.status === "swapped")
    throw new Error("A swapped exercise can't be skipped");
  const status: GymItemStatus = input.skipped
    ? "skipped"
    : item.status === "skipped"
      ? "planned"
      : item.status;
  await tx
    .update(gymSessionItem)
    .set({ status, skipReason: input.skipped ? item.skipReason : null })
    .where(eq(gymSessionItem.id, item.id));
  return { id: item.id, status };
}

/**
 * Saves a set as the phone has it: the values (target already filled in by the phone:
 * lib/gym/logger.ts acceptTarget) and whether it's checked. The first checked set starts
 * the session (in progress, start time now).
 */
export async function saveSet(
  tx: Tx,
  userId: string,
  input: { id: string; itemId: string; values: SetValues; done: boolean },
) {
  const { item, session, trackingType } = await ownedItem(
    tx,
    userId,
    input.itemId,
  );
  if (!fitsTrackingType(trackingType, input.values))
    throw new Error("Those values don't fit this exercise's tracking type");

  const now = new Date();
  const [existing] = await tx
    .select({ itemId: gymSet.itemId, completedAt: gymSet.completedAt })
    .from(gymSet)
    .where(and(eq(gymSet.id, input.id), isNull(gymSet.deletedAt)));
  if (existing && existing.itemId !== item.id) throw new Error("Set not found");

  const fields = {
    ...input.values,
    // A resend keeps the first time it was checked.
    completedAt: input.done ? (existing?.completedAt ?? now) : null,
  };
  if (existing) {
    await tx.update(gymSet).set(fields).where(eq(gymSet.id, input.id));
  } else {
    // Removed already (a save queued before the remove): nothing to do.
    if (await exists(tx, gymSet, input.id)) return { id: input.id };
    const [{ top }] = await tx
      .select({ top: max(gymSet.position) })
      .from(gymSet)
      .where(eq(gymSet.itemId, item.id));
    await tx.insert(gymSet).values({
      id: input.id,
      itemId: item.id,
      position: (top ?? -1) + 1,
      ...fields,
    });
  }

  if (input.done && session.status === "draft") {
    await tx
      .update(gymSession)
      .set({ status: "in_progress", startedAt: session.startedAt ?? now })
      .where(eq(gymSession.id, session.id));
  }
  return { id: input.id };
}

/**
 * Starts a draft (the "Start workout" button): in progress, start time now. A session
 * already started keeps its start time, so pressing it twice changes nothing.
 * Checking the first set does the same (saveSet).
 */
export async function beginSession(tx: Tx, userId: string, id: string) {
  const session = await ownedSession(tx, userId, id);
  if (session.status === "draft")
    await tx
      .update(gymSession)
      .set({
        status: "in_progress",
        startedAt: session.startedAt ?? new Date(),
      })
      .where(eq(gymSession.id, id));
  return { id };
}

/** One more set at the end, aimed at what the last set did (or was aiming at). */
export async function addSet(
  tx: Tx,
  userId: string,
  input: { id: string; itemId: string },
) {
  if (await exists(tx, gymSet, input.id)) return { id: input.id };
  const { item } = await ownedItem(tx, userId, input.itemId);
  const [last] = await tx
    .select()
    .from(gymSet)
    .where(and(eq(gymSet.itemId, item.id), isNull(gymSet.deletedAt)))
    .orderBy(desc(gymSet.position))
    .limit(1);
  const target: Target = last?.completedAt
    ? last
    : {
        weightKg: last?.targetWeightKg ?? null,
        reps: last?.targetReps ?? null,
        distanceM: last?.targetDistanceM ?? null,
        durationSec: last?.targetDurationSec ?? null,
      };
  await tx.insert(gymSet).values({
    id: input.id,
    itemId: item.id,
    position: (last?.position ?? -1) + 1,
    ...targetColumns(target),
  });
  return { id: input.id };
}

/** Soft-deletes a set. Removing one that's already gone does nothing. */
export async function removeSet(tx: Tx, userId: string, id: string) {
  const [row] = await tx
    .select({ itemId: gymSet.itemId })
    .from(gymSet)
    .where(and(eq(gymSet.id, id), isNull(gymSet.deletedAt)));
  if (!row) return { id };
  await ownedItem(tx, userId, row.itemId);
  await tx
    .update(gymSet)
    .set({ deletedAt: new Date() })
    .where(eq(gymSet.id, id));
  return { id };
}

export async function updateSession(
  tx: Tx,
  userId: string,
  {
    id,
    ...fields
  }: {
    id: string;
    date?: string;
    title?: string | null;
    notes?: string | null;
    quality?: number | null;
  },
) {
  await ownedSession(tx, userId, id);
  if (Object.keys(fields).length)
    await tx.update(gymSession).set(fields).where(eq(gymSession.id, id));
  return { id };
}

/**
 * Finishes a session: each planned or added item becomes done (or added) when it has a
 * finished set, skipped when it has none (lib/gym/logger.ts resolveItemStatus).
 * Submitting again after editing a finished session re-checks the items and keeps the
 * first submit time and duration. needsReason: the skipped items with no reason yet, which
 * the review screen asks about (T5).
 */
export async function submitSession(tx: Tx, userId: string, id: string) {
  const session = await ownedSession(tx, userId, id);
  const items = await tx
    .select({
      id: gymSessionItem.id,
      status: gymSessionItem.status,
      skipReason: gymSessionItem.skipReason,
    })
    .from(gymSessionItem)
    .where(
      and(eq(gymSessionItem.sessionId, id), isNull(gymSessionItem.deletedAt)),
    )
    .orderBy(asc(gymSessionItem.position));
  const counts = items.length
    ? await tx
        .select({ itemId: gymSet.itemId, n: count() })
        .from(gymSet)
        .where(
          and(
            inArray(
              gymSet.itemId,
              items.map((i) => i.id),
            ),
            isNull(gymSet.deletedAt),
            isNotNull(gymSet.completedAt),
          ),
        )
        .groupBy(gymSet.itemId)
    : [];
  const finished = new Map(counts.map((c) => [c.itemId, c.n]));
  const needsReason: string[] = [];
  for (const item of items) {
    const status = resolveItemStatus(item.status, finished.get(item.id) ?? 0);
    if (status !== item.status)
      await tx
        .update(gymSessionItem)
        .set({ status })
        .where(eq(gymSessionItem.id, item.id));
    if (needsSkipReason({ status, skipReason: item.skipReason }))
      needsReason.push(item.id);
  }

  if (session.status !== "submitted") {
    const now = new Date();
    await tx
      .update(gymSession)
      .set({
        status: "submitted",
        submittedAt: now,
        durationMin:
          session.durationMin ?? durationMinutes(session.startedAt, now),
      })
      .where(eq(gymSession.id, id));
  }
  return { id, needsReason };
}

/**
 * The review screen's answers (T5): a reason, or carry_over, for skipped exercises of one
 * session. Every item must be in that session and skipped, or nothing is saved. Sets
 * state, so sending it twice changes nothing.
 */
export async function saveSkipReasons(
  tx: Tx,
  userId: string,
  input: {
    sessionId: string;
    reasons: { itemId: string; reason: GymSkipReason }[];
  },
) {
  await ownedSession(tx, userId, input.sessionId);
  if (!input.reasons.length) return { id: input.sessionId };
  const ids = input.reasons.map((r) => r.itemId);
  const skipped = await tx
    .select({ id: gymSessionItem.id })
    .from(gymSessionItem)
    .where(
      and(
        inArray(gymSessionItem.id, ids),
        eq(gymSessionItem.sessionId, input.sessionId),
        eq(gymSessionItem.status, "skipped"),
        isNull(gymSessionItem.deletedAt),
      ),
    );
  if (skipped.length !== new Set(ids).size)
    throw new Error(
      "Some of those exercises aren't skipped in this workout. Reload and try again.",
    );
  for (const r of input.reasons)
    await tx
      .update(gymSessionItem)
      .set({ skipReason: r.reason })
      .where(eq(gymSessionItem.id, r.itemId));
  return { id: input.sessionId };
}

/** Soft delete. Its items and sets are only ever read through it. */
export async function deleteSession(tx: Tx, userId: string, id: string) {
  await ownedSession(tx, userId, id);
  await tx
    .update(gymSession)
    .set({ deletedAt: new Date() })
    .where(eq(gymSession.id, id));
  return { id };
}
