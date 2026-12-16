// Server-only DB helpers for D-Terra (code name "gym").
// Only import this from inside handlers or patches (see workout.db.ts for why).
//
// The mirror: until T2 moves the UI over, the old `workout` / `workout_set` tables stay
// the ones D-Sol, Home and the Workouts page read. Every write to them (Strong import,
// the old form, delete) also calls mirrorWorkout / deleteMirroredSession in the same
// transaction, so gym_* always holds the same history. Patch 0002 ran it once for
// everything logged before. Remove the mirror in T2.
//
// The library: every catalog exercise (lib/gym/exercise-mapping.ts) is a gym_exercise
// row for each user, logged or not, so the coach and the logger can pick it by id.
// ensureCatalogExercises adds any that are missing (patch 0002, and each library load).

import { and, eq, isNull, sql } from "drizzle-orm";
import type { Tx } from "#/db";
import {
  gymExercise,
  gymSession,
  gymSessionItem,
  gymSet,
  type workout,
} from "#/db/schema";
import { CATALOG_NAMES, catalogEntry } from "#/lib/gym/catalog";
import {
  cleanName,
  exerciseName,
  groupSetsIntoItems,
  inferTrackingType,
  type LegacySet,
  legacyCardioSet,
  nameKey,
} from "#/lib/gym/legacy";

type WorkoutRow = typeof workout.$inferSelect;
type ExerciseRow = typeof gymExercise.$inferSelect;

/**
 * Exercise names in one fixed order (by nameKey, like the unique index). Every path that
 * creates or fills in exercises (a workout save, a library load) touches them in this
 * order, so two transactions running at once queue up instead of deadlocking.
 */
const byName = (names: Iterable<string>) =>
  [...names].sort((a, b) => {
    const [x, y] = [nameKey(a), nameKey(b)];
    return x < y ? -1 : x > y ? 1 : 0;
  });

/** Same user, same name ignoring case (matches the lower(name) unique index). */
const sameName = (userId: string, name: string) =>
  and(
    eq(gymExercise.userId, userId),
    sql`lower(${gymExercise.name}) = lower(${name})`,
    isNull(gymExercise.deletedAt),
  );

/**
 * The user's exercise with this full name, creating it if it's new. A new exercise gets
 * its tracking type and library details from the catalog when the name is in it.
 * Otherwise the tracking type is judged from `sets` and `source` stays null (details get
 * filled in later).
 * An existing exercise with no details yet gets them once its name is in the catalog, so
 * adding a name to exercise-mapping.ts takes effect the next time it's saved.
 * Case and spacing don't matter: "hammer curl (dumbbell)" is Hammer Curl (Dumbbell),
 * and a catalog name is stored in the catalog's spelling.
 */
export async function findOrCreateExercise(
  tx: Tx,
  userId: string,
  name: string,
  sets: LegacySet[],
): Promise<ExerciseRow> {
  const entry = catalogEntry(name);
  const spelled = entry?.name ?? cleanName(name);
  // ON CONFLICT DO NOTHING hits the (user, lower(name)) unique index: atomic, so two
  // saves at once can't create the same exercise twice. No target: Drizzle can't name
  // an expression index, and the only other unique key is the random id.
  const [created] = await tx
    .insert(gymExercise)
    .values({
      userId,
      name: spelled,
      trackingType: entry?.trackingType ?? inferTrackingType(sets),
      source: entry?.source ?? null,
      externalId: entry?.externalId ?? null,
      instructions: entry?.instructions ?? [],
      images: entry?.images ?? [],
    })
    .onConflictDoNothing()
    .returning();
  if (created) return created;

  const where = sameName(userId, spelled);
  if (entry) {
    // Only fills empty details: never overwrites a source that's already set.
    const [enriched] = await tx
      .update(gymExercise)
      .set({
        name: entry.name, // the catalog's spelling, e.g. after "hammer curl" was typed
        trackingType: entry.trackingType, // hand-set beats a guess from old sets
        source: entry.source,
        externalId: entry.externalId,
        instructions: entry.instructions,
        images: entry.images,
      })
      .where(and(where, isNull(gymExercise.source)))
      .returning();
    if (enriched) return enriched;
  }
  const [existing] = await tx.select().from(gymExercise).where(where);
  // Only if the insert hit some other unique key (there's none today besides the id).
  if (!existing)
    throw new Error(`Couldn't create or find exercise "${spelled}"`);
  return existing;
}

/**
 * Makes sure every catalog exercise is in the user's library. Safe to run any number of
 * times: one insert that skips names already there, then fills in details on any of
 * them that were created before their name was in the catalog.
 */
export async function ensureCatalogExercises(tx: Tx, userId: string) {
  if (CATALOG_NAMES.length === 0) return;
  await tx
    .insert(gymExercise)
    .values(
      byName(CATALOG_NAMES).map((name) => {
        const entry = catalogEntry(name) as NonNullable<
          ReturnType<typeof catalogEntry>
        >;
        return { userId, ...entry };
      }),
    )
    .onConflictDoNothing(); // the lower(name) index: see findOrCreateExercise

  // Rows with no details whose name is in the catalog. Matched in JS with catalogEntry,
  // so the rule is exactly nameKey's (case and spacing), not Postgres's lower().
  const bare = await tx
    .select({ name: gymExercise.name })
    .from(gymExercise)
    .where(
      and(
        eq(gymExercise.userId, userId),
        isNull(gymExercise.source),
        isNull(gymExercise.deletedAt),
      ),
    );
  const inCatalog = bare.map((b) => b.name).filter((n) => catalogEntry(n));
  for (const name of byName(inCatalog)) {
    await findOrCreateExercise(tx, userId, name, []); // fills in the details
  }
}

/**
 * Writes one old workout (and its sets) into gym_* as a submitted session.
 * Safe to run again: the session is found by `legacyWorkoutId` and its items and sets
 * are replaced, the same "replace the children" approach as saveWorkout.
 */
export async function mirrorWorkout(
  tx: Tx,
  row: WorkoutRow,
  sets: (LegacySet & { position: number })[],
) {
  const fields = {
    userId: row.userId,
    date: row.date,
    title: row.title,
    startedAt: row.startedAt,
    // When it was recorded in Evolve (history has no separate "finished" time).
    submittedAt: row.createdAt,
    durationMin: row.durationMin,
    quality: row.quality,
    notes: row.notes,
    status: "submitted" as const,
    source: "manual" as const,
    deletedAt: null,
  };

  const [session] = await tx
    .insert(gymSession)
    .values({ ...fields, legacyWorkoutId: row.id })
    .onConflictDoUpdate({
      target: gymSession.legacyWorkoutId,
      targetWhere: sql`${gymSession.legacyWorkoutId} is not null`,
      set: fields,
    })
    .returning({ id: gymSession.id });

  // Items cascade to their sets.
  await tx
    .delete(gymSessionItem)
    .where(eq(gymSessionItem.sessionId, session.id));

  // By position, not array order: callers pass INSERT ... RETURNING rows, whose order
  // Postgres doesn't promise.
  const items = groupSetsIntoItems(
    [...sets].sort((a, b) => a.position - b.position),
  );
  // The deprecated cardio columns become one more item at the end, unless the sets
  // already log that exercise (then it would count twice).
  const cardio = legacyCardioSet(row);
  if (cardio) {
    const name = exerciseName(cardio.exercise, cardio.equipment);
    if (!items.some((i) => nameKey(i.name) === nameKey(name)))
      items.push({ name, sets: [cardio] });
  }
  if (items.length === 0) return { sessionId: session.id, items: 0, sets: 0 };

  // One exercise per distinct name (by nameKey, so "Chest Fly" and "chest fly" are one),
  // its tracking type judged from all its sets here. First spelling seen wins.
  const names = new Map<string, string>();
  for (const i of items)
    if (!names.has(nameKey(i.name))) names.set(nameKey(i.name), i.name);
  const exerciseIds = new Map<string, string>();
  for (const name of byName(names.values())) {
    const key = nameKey(name);
    const allSets = items
      .filter((i) => nameKey(i.name) === key)
      .flatMap((i) => i.sets);
    const ex = await findOrCreateExercise(tx, row.userId, name, allSets);
    exerciseIds.set(key, ex.id);
  }

  // Ids made here (not by the DB) so sets can point at their item without relying on
  // the order of RETURNING rows.
  const itemRows = items.map((item, position) => ({
    id: crypto.randomUUID(),
    sessionId: session.id,
    exerciseId: exerciseIds.get(nameKey(item.name)) as string,
    position,
    status: "done" as const,
  }));
  await tx.insert(gymSessionItem).values(itemRows);

  const setRows = items.flatMap((item, i) =>
    item.sets.map((s, position) => ({
      itemId: itemRows[i].id,
      position,
      weightKg: s.weightKg,
      reps: s.reps,
      distanceM: s.distanceM,
      durationSec: s.durationSec,
      rpe: s.rpe,
      completedAt: row.startedAt, // history has no per-set time
    })),
  );
  await tx.insert(gymSet).values(setRows);

  return {
    sessionId: session.id,
    items: itemRows.length,
    sets: setRows.length,
  };
}

/** Soft-deletes the session mirroring this old workout (if any). */
export async function deleteMirroredSession(tx: Tx, workoutId: string) {
  await tx
    .update(gymSession)
    .set({ deletedAt: new Date() })
    .where(
      and(
        eq(gymSession.legacyWorkoutId, workoutId),
        isNull(gymSession.deletedAt),
      ),
    );
}
