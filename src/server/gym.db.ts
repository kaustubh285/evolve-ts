// Server-only DB helpers for D-Terra (code name "gym").
// Only import this from inside handlers or patches (see workout.db.ts for why).
//
// The mirror: until T2 moves the UI over, the old `workout` / `workout_set` tables stay
// the ones D-Sol, Home and the Workouts page read. Every write to them (Strong import,
// the old form, delete) also calls mirrorWorkout / deleteMirroredSession in the same
// transaction, so gym_* always holds the same history. Patch 0002 ran it once for
// everything logged before. Remove the mirror in T2.

import { and, eq, isNull, sql } from "drizzle-orm";
import type { Tx } from "#/db";
import {
  gymExercise,
  gymSession,
  gymSessionItem,
  gymSet,
  type workout,
} from "#/db/schema";
import { catalogEntry } from "#/lib/gym/catalog";
import {
  groupSetsIntoItems,
  inferTrackingType,
  type LegacySet,
} from "#/lib/gym/legacy";

type WorkoutRow = typeof workout.$inferSelect;
type ExerciseRow = typeof gymExercise.$inferSelect;

/**
 * The user's exercise with this full name, creating it if it's new. A new exercise gets
 * its tracking type from `sets` and its library details from the catalog, when the name
 * is in it (otherwise `source` stays null: details get filled in later).
 * An existing exercise with no details yet gets them once its name is in the catalog, so
 * adding a name to exercise-mapping.ts takes effect the next time it's saved.
 */
export async function findOrCreateExercise(
  tx: Tx,
  userId: string,
  name: string,
  sets: LegacySet[],
): Promise<ExerciseRow> {
  const entry = catalogEntry(name);
  // ON CONFLICT DO NOTHING on the (user, name) partial unique index: atomic, so two
  // saves at once can't create the same exercise twice.
  const [created] = await tx
    .insert(gymExercise)
    .values({
      userId,
      name,
      trackingType: inferTrackingType(sets),
      source: entry?.source ?? null,
      externalId: entry?.externalId ?? null,
      instructions: entry?.instructions ?? [],
      images: entry?.images ?? [],
    })
    .onConflictDoNothing({
      target: [gymExercise.userId, gymExercise.name],
      // Must match the index's WHERE, or Postgres can't use it.
      where: sql`${gymExercise.deletedAt} is null`,
    })
    .returning();
  if (created) return created;

  const where = and(
    eq(gymExercise.userId, userId),
    eq(gymExercise.name, name),
    isNull(gymExercise.deletedAt),
  );
  if (entry) {
    // Only fills empty details: never overwrites a source that's already set.
    const [enriched] = await tx
      .update(gymExercise)
      .set({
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
  return existing;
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
  if (items.length === 0) return { sessionId: session.id, items: 0, sets: 0 };

  // One exercise per distinct name, its tracking type judged from all its sets here.
  const exerciseIds = new Map<string, string>();
  for (const name of new Set(items.map((i) => i.name))) {
    const allSets = items.filter((i) => i.name === name).flatMap((i) => i.sets);
    const ex = await findOrCreateExercise(tx, row.userId, name, allSets);
    exerciseIds.set(name, ex.id);
  }

  // Ids made here (not by the DB) so sets can point at their item without relying on
  // the order of RETURNING rows.
  const itemRows = items.map((item, position) => ({
    id: crypto.randomUUID(),
    sessionId: session.id,
    exerciseId: exerciseIds.get(item.name) as string,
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
