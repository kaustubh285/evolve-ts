// What the D-Terra coach's MCP tools read and write (T3b). Every function takes the
// user id from the verified access token (src/routes/api/mcp.ts), never from the tool's
// input, so Claude can only ever see and change that user's data.
//
// Writes are drafts only: a coach plan, never a logged workout. Sessions already
// started or submitted can't be changed from here.

import { and, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { db, type Tx } from "#/db";
import {
  checkIn,
  gymExercise,
  gymSession,
  gymSessionItem,
  gymSet,
  healthEvent,
} from "#/db/schema";
import env from "#/env";
import { addDays, todayIso } from "#/lib/dates";
import {
  type CoachItem,
  type CreateWorkoutInput,
  checkDraftDate,
  checkPlan,
  checkRange,
  MAX_HISTORY_SESSIONS,
  newExerciseNames,
  planFingerprint,
  type ResolvedItem,
  type UpdateWorkoutInput,
} from "#/lib/gym/coach-plan";
import { cleanName, nameKey } from "#/lib/gym/legacy";
import type { GymTrackingType } from "#/lib/zod-schemas/gym";
import { createExerciseRow, lastUsedDates } from "#/server/gym.db";
import { loadSession, sessionsOn } from "#/server/gym-session.db";

/** A problem Claude caused and can fix (bad input, a draft that already exists). */
export class CoachInputError extends Error {}

const today = () => todayIso(env.APP_TIMEZONE);

// ── Reads ────────────────────────────────────────────────────────────────────

export async function listExercises(userId: string) {
  const [rows, lastUsed] = await Promise.all([
    db
      .select({
        id: gymExercise.id,
        name: gymExercise.name,
        trackingType: gymExercise.trackingType,
      })
      .from(gymExercise)
      .where(and(eq(gymExercise.userId, userId), isNull(gymExercise.deletedAt)))
      .orderBy(gymExercise.name),
    lastUsedDates(userId),
  ]);
  return rows.map((r) => ({ ...r, lastDone: lastUsed.get(r.id) ?? null }));
}

/** Sessions between two dates (drafts included, marked as such), oldest first. */
export async function workoutHistory(
  userId: string,
  input: { from: string; to: string; exerciseIds?: string[] },
) {
  const bad = checkRange(input.from, input.to);
  if (bad) throw new CoachInputError(bad);
  const only = input.exerciseIds ? new Set(input.exerciseIds) : null;
  const all = (await sessionsOn(userId, input, { drafts: true }))
    .map((s) => ({
      sessionId: s.id,
      date: s.date,
      status: s.status,
      source: s.source,
      title: s.title,
      durationMin: s.durationMin,
      quality: s.quality,
      notes: s.notes,
      coachNote: s.coachNote,
      items: s.items
        .filter((i) => !only || only.has(i.exerciseId))
        .map((i) => ({
          exerciseId: i.exerciseId,
          exercise: i.exercise.name,
          trackingType: i.exercise.trackingType,
          status: i.status,
          skipReason: i.skipReason,
          coachNote: i.coachNote,
          sets: i.sets.map((set) => ({
            target: {
              weightKg: set.targetWeightKg,
              reps: set.targetReps,
              distanceM: set.targetDistanceM,
              durationSec: set.targetDurationSec,
            },
            actual: set.completedAt
              ? {
                  weightKg: set.weightKg,
                  reps: set.reps,
                  distanceM: set.distanceM,
                  durationSec: set.durationSec,
                  rpe: set.rpe,
                }
              : null,
          })),
        })),
    }))
    .filter((s) => !only || s.items.length > 0);
  // Too many for one answer: keep the newest, and say so.
  const truncated = all.length > MAX_HISTORY_SESSIONS;
  return {
    sessions: truncated ? all.slice(-MAX_HISTORY_SESSIONS) : all,
    truncated,
    ...(truncated
      ? {
          note: `Only the newest ${MAX_HISTORY_SESSIONS} of ${all.length} sessions. Ask for a shorter range for older ones.`,
        }
      : {}),
  };
}

/**
 * What a coach needs before planning today: how long since the last workout, recent
 * sleep, drafts already waiting, and (separately, so it can be left out) health events
 * from today and yesterday. Their free-text notes and medication names only when asked.
 */
export async function recentContext(
  userId: string,
  {
    includeHealthEvents,
    includeHealthNotes,
  }: { includeHealthEvents: boolean; includeHealthNotes: boolean },
) {
  const day = today();
  const [last] = await db
    .select({ date: gymSession.date })
    .from(gymSession)
    .where(
      and(
        eq(gymSession.userId, userId),
        isNull(gymSession.deletedAt),
        eq(gymSession.status, "submitted"),
        lte(gymSession.date, day),
      ),
    )
    .orderBy(desc(gymSession.date))
    .limit(1);

  const sleep = await db
    .select({
      date: checkIn.date,
      sleepStart: checkIn.sleepStart,
      sleepEnd: checkIn.sleepEnd,
      sleepQuality: checkIn.sleepQuality,
    })
    .from(checkIn)
    .where(
      and(
        eq(checkIn.userId, userId),
        isNull(checkIn.deletedAt),
        gte(checkIn.date, addDays(day, -2)),
        lte(checkIn.date, day),
      ),
    )
    .orderBy(desc(checkIn.date));

  const drafts = await db
    .select({
      sessionId: gymSession.id,
      date: gymSession.date,
      title: gymSession.title,
    })
    .from(gymSession)
    .where(
      and(
        eq(gymSession.userId, userId),
        isNull(gymSession.deletedAt),
        eq(gymSession.status, "draft"),
        gte(gymSession.date, day),
      ),
    )
    .orderBy(gymSession.date);

  const events = includeHealthEvents
    ? await db
        .select({
          date: healthEvent.date,
          type: healthEvent.type,
          startedAt: healthEvent.startedAt,
          endedAt: healthEvent.endedAt,
          severity: healthEvent.severity,
          medication: healthEvent.medication,
          notes: healthEvent.notes,
        })
        .from(healthEvent)
        .where(
          and(
            eq(healthEvent.userId, userId),
            isNull(healthEvent.deletedAt),
            gte(healthEvent.date, addDays(day, -1)),
            lte(healthEvent.date, day),
          ),
        )
        .orderBy(healthEvent.date)
    : null;
  const health = events?.map(({ medication, notes, ...event }) =>
    includeHealthNotes ? { ...event, medication, notes } : event,
  );

  const daysSince = last
    ? Math.round(
        (Date.parse(`${day}T00:00:00Z`) -
          Date.parse(`${last.date}T00:00:00Z`)) /
          86_400_000,
      )
    : null;

  return {
    today: day,
    lastWorkoutDate: last?.date ?? null,
    daysSinceLastWorkout: daysSince,
    sleep: sleep.map((s) => ({
      night: s.date, // the night that ended on this morning
      hours:
        s.sleepStart && s.sleepEnd
          ? Math.round(
              ((s.sleepEnd.getTime() - s.sleepStart.getTime()) / 3_600_000) *
                10,
            ) / 10
          : null,
      quality1to5: s.sleepQuality,
    })),
    draftsWaiting: drafts,
    // null when left out on purpose, [] when there were none.
    healthEvents: health ?? null,
  };
}

// ── Writes ───────────────────────────────────────────────────────────────────

/** The user's exercises among `ids`: id → tracking type. */
async function trackingTypes(tx: Tx, userId: string, ids: string[]) {
  const rows = await tx
    .select({ id: gymExercise.id, trackingType: gymExercise.trackingType })
    .from(gymExercise)
    .where(
      and(
        eq(gymExercise.userId, userId),
        isNull(gymExercise.deletedAt),
        inArray(gymExercise.id, [...new Set(ids)]),
      ),
    );
  return new Map<string, GymTrackingType>(
    rows.map((r) => [r.id, r.trackingType]),
  );
}

/** A new exercise a plan asked for, after the write: added, or matched to one already there. */
type NewExerciseResult = {
  name: string; // as stored (a catalog name keeps the catalog's spelling)
  exerciseId: string;
  trackingType: GymTrackingType;
  added: boolean; // false = it was already in the library under this name
};

/** The user's exercise with this name (case and spacing ignored), as it is. */
async function existingByName(tx: Tx, userId: string, name: string) {
  const [row] = await tx
    .select({
      id: gymExercise.id,
      name: gymExercise.name,
      trackingType: gymExercise.trackingType,
    })
    .from(gymExercise)
    .where(
      and(
        eq(gymExercise.userId, userId),
        sql`lower(${gymExercise.name}) = lower(${cleanName(name)})`,
        isNull(gymExercise.deletedAt),
      ),
    );
  return row ?? null;
}

/**
 * Gives every item an exercise id. A name already in the library (any case or spacing)
 * is that exercise, used exactly as it is: naming it never changes it. A new one goes
 * through the logger's "New exercise" path, so a catalog name gets the catalog's details
 * and tracking type. Runs in the write's transaction, so a plan that's refused
 * afterwards leaves nothing behind.
 */
async function resolveItems(tx: Tx, userId: string, items: CoachItem[]) {
  // Names in one fixed order, like every other path that creates exercises, so two
  // transactions at once queue up instead of deadlocking.
  const wanted = newExerciseNames(items).sort((a, b) => {
    const [x, y] = [nameKey(a.name), nameKey(b.name)];
    return x < y ? -1 : x > y ? 1 : 0;
  });
  const byKey = new Map<string, NewExerciseResult>();
  for (const ex of wanted) {
    const id = crypto.randomUUID();
    const row =
      (await existingByName(tx, userId, ex.name)) ??
      (await createExerciseRow(tx, userId, { id, ...ex }));
    byKey.set(nameKey(ex.name), {
      name: row.name,
      exerciseId: row.id,
      trackingType: row.trackingType,
      added: row.id === id,
    });
  }
  const resolved: ResolvedItem[] = items.map(
    ({ exerciseId, newExercise, ...rest }) => ({
      ...rest,
      exerciseId:
        exerciseId ??
        (byKey.get(nameKey(newExercise?.name ?? "")) as NewExerciseResult)
          .exerciseId,
    }),
  );
  return { resolved, newExercises: [...byKey.values()] };
}

/**
 * Resolves new exercises, then checks every target against each exercise's real
 * tracking type. Throws (rolling back any exercises it just created) if anything's wrong.
 */
async function preparePlan(tx: Tx, userId: string, items: CoachItem[]) {
  const { resolved, newExercises } = await resolveItems(tx, userId, items);
  const types = await trackingTypes(
    tx,
    userId,
    resolved.map((i) => i.exerciseId),
  );
  const problems = checkPlan(resolved, types);
  if (problems.length > 0) {
    // A new name that matched an existing exercise keeps that exercise's tracking type,
    // which may not be the one Claude asked for. Say so, or the error makes no sense.
    const asked = new Map(
      newExerciseNames(items).map((e) => [nameKey(e.name), e.trackingType]),
    );
    for (const ex of newExercises) {
      const wanted = asked.get(nameKey(ex.name));
      if (wanted && wanted !== ex.trackingType)
        problems.push(
          `"${ex.name}" is ${ex.added ? "in the exercise catalog" : `already in the library (id ${ex.exerciseId})`} as a ${ex.trackingType} exercise, so its sets take ${ex.trackingType} targets, not ${wanted}.`,
        );
    }
    throw new CoachInputError(problems.join("\n"));
  }
  return { resolved, newExercises };
}

/** Inserts a plan's items (status planned) and sets (targets only) under a session. */
async function writePlan(tx: Tx, sessionId: string, items: ResolvedItem[]) {
  const itemRows = items.map((item, position) => ({
    id: crypto.randomUUID(),
    sessionId,
    exerciseId: item.exerciseId,
    position,
    status: "planned" as const,
    coachNote: item.note || null,
  }));
  await tx.insert(gymSessionItem).values(itemRows);
  await tx.insert(gymSet).values(
    items.flatMap((item, i) =>
      item.sets.map((set, position) => ({
        itemId: itemRows[i].id,
        position,
        targetWeightKg: set.weightKg ?? null,
        targetReps: set.reps ?? null,
        targetDistanceM: set.distanceM ?? null,
        targetDurationSec: set.durationSec ?? null,
      })),
    ),
  );
}

/** The session the way the tools return it after a write. */
async function summary(tx: Tx, userId: string, sessionId: string) {
  const s = await loadSession(tx, userId, sessionId);
  if (!s) throw new Error("Session vanished after writing it");
  return {
    sessionId: s.id,
    date: s.date,
    status: s.status,
    title: s.title,
    note: s.coachNote,
    items: s.items.map((i) => ({
      exercise: i.exercise.name,
      note: i.coachNote,
      sets: i.sets.length,
    })),
  };
}

async function byIdempotencyKey(tx: Tx, userId: string, key: string) {
  const [row] = await tx
    .select({
      id: gymSession.id,
      fingerprint: gymSession.idempotencyFingerprint,
    })
    .from(gymSession)
    .where(
      and(eq(gymSession.userId, userId), eq(gymSession.idempotencyKey, key)),
    );
  return row ?? null;
}

/**
 * Writes a coach draft for a day. The same idempotency key with the same plan returns
 * the first call's session (even if it was changed since: a retry never makes a second
 * one). The same key with a different plan is refused, so Claude never thinks a new
 * plan was saved when it wasn't.
 * One coach draft per day: if there is one, Claude is told to update it instead.
 */
export async function createWorkout(userId: string, input: CreateWorkoutInput) {
  const result = await db.transaction(async (tx) => {
    // Serialises creates for this user, so two retries arriving together can't both
    // pass the checks below. Released at the end of the transaction.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`gym-coach:${userId}`}))`,
    );

    const fingerprint = planFingerprint(input);
    const earlier = await byIdempotencyKey(tx, userId, input.idempotencyKey);
    if (earlier) {
      if (earlier.fingerprint !== fingerprint)
        throw new CoachInputError(
          `This idempotency key was already used for a different plan (session ${earlier.id}), so nothing was saved. Use a new key for a new plan, or gym_update_workout to change that one.`,
        );
      const s = await loadSession(tx, userId, earlier.id);
      if (!s)
        throw new CoachInputError(
          `This idempotency key already made session ${earlier.id}, which has since been deleted. Use a new key to make another.`,
        );
      return { created: false, ...(await summary(tx, userId, earlier.id)) };
    }

    const badDate = checkDraftDate(input.date, today());
    if (badDate) throw new CoachInputError(badDate);

    const [existing] = await tx
      .select({ id: gymSession.id })
      .from(gymSession)
      .where(
        and(
          eq(gymSession.userId, userId),
          eq(gymSession.date, input.date),
          eq(gymSession.status, "draft"),
          eq(gymSession.source, "coach"),
          isNull(gymSession.deletedAt),
        ),
      )
      .limit(1);
    if (existing)
      throw new CoachInputError(
        `There's already a coach draft for ${input.date} (sessionId ${existing.id}). Change it with gym_update_workout instead.`,
      );

    const { resolved, newExercises } = await preparePlan(
      tx,
      userId,
      input.items,
    );

    const id = crypto.randomUUID();
    await tx.insert(gymSession).values({
      id,
      userId,
      date: input.date,
      status: "draft",
      source: "coach",
      title: input.title ?? null,
      coachNote: input.note,
      idempotencyKey: input.idempotencyKey,
      idempotencyFingerprint: fingerprint,
    });
    await writePlan(tx, id, resolved);
    return {
      created: true,
      ...(await summary(tx, userId, id)),
      newExercises,
    };
  });
  return result;
}

/**
 * Replaces a draft's whole plan and its reasoning (and its title, if given). Only
 * drafts that haven't been started: once I start logging, the session is mine.
 * Sending the same plan twice leaves the same plan.
 */
export async function updateWorkout(userId: string, input: UpdateWorkoutInput) {
  return db.transaction(async (tx) => {
    const [s] = await tx
      .select({
        id: gymSession.id,
        status: gymSession.status,
        startedAt: gymSession.startedAt,
      })
      .from(gymSession)
      .where(
        and(
          eq(gymSession.id, input.sessionId),
          eq(gymSession.userId, userId),
          isNull(gymSession.deletedAt),
        ),
      )
      .for("update");
    if (!s) throw new CoachInputError(`No session ${input.sessionId}.`);
    if (s.status !== "draft" || s.startedAt)
      throw new CoachInputError(
        "That session has been started, so it can't be changed from here. Only drafts can.",
      );

    const { resolved, newExercises } = await preparePlan(
      tx,
      userId,
      input.items,
    );

    // A draft that was never started has no logged sets, so its plan can be replaced
    // outright (sets go with their items).
    await tx.delete(gymSessionItem).where(eq(gymSessionItem.sessionId, s.id));
    await writePlan(tx, s.id, resolved);
    await tx
      .update(gymSession)
      .set({
        updatedAt: new Date(),
        coachNote: input.note,
        ...(input.title !== undefined ? { title: input.title } : {}),
      })
      .where(eq(gymSession.id, s.id));
    return { ...(await summary(tx, userId, s.id)), newExercises };
  });
}
