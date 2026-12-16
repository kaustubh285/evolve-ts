// Fills D-Terra's library with every catalog exercise for each user (logged or not), then
// copies all workout history (Strong imports and hand-logged workouts) into D-Terra's
// gym_* tables: one submitted session per workout, one item per run of the same
// exercise, sets with what was done (no targets). Exercises are created as they're met,
// with library details from the catalog (lib/gym/exercise-catalog.json).
//
// Insert-only for the old tables: workout / workout_set stay as they are and keep being
// mirrored on every save (server/gym.db.ts) until T2. Uses the same mirrorWorkout as the
// live saves, so running it twice changes nothing. No network, so no prepare().
//
// Logs counts, and every exercise without library details (not in the catalog), so the
// deploy log shows whether "every exercise has a library entry" holds.

import { and, asc, eq, isNull } from "drizzle-orm";
import type { Tx } from "#/db";
import { gymExercise, user, workout, workoutSet } from "#/db/schema";
import { ensureCatalogExercises, mirrorWorkout } from "#/server/gym.db";

const log = (msg: string) => console.log(`[patch 0002] ${msg}`);

export default async function (tx: Tx) {
  const users = await tx.select({ id: user.id }).from(user);
  for (const u of users) await ensureCatalogExercises(tx, u.id);

  const workouts = await tx
    .select()
    .from(workout)
    .where(isNull(workout.deletedAt))
    .orderBy(asc(workout.date), asc(workout.createdAt));

  let items = 0;
  let sets = 0;
  for (const row of workouts) {
    const rows = await tx
      .select()
      .from(workoutSet)
      .where(
        and(eq(workoutSet.workoutId, row.id), isNull(workoutSet.deletedAt)),
      )
      .orderBy(asc(workoutSet.position));
    const result = await mirrorWorkout(tx, row, rows);
    items += result.items;
    sets += result.sets;
  }

  const exercises = await tx
    .select({
      name: gymExercise.name,
      trackingType: gymExercise.trackingType,
      source: gymExercise.source,
    })
    .from(gymExercise)
    .where(isNull(gymExercise.deletedAt))
    .orderBy(asc(gymExercise.name));

  log(
    `${workouts.length} workouts → ${workouts.length} sessions, ${items} items, ${sets} sets`,
  );
  log(`${exercises.length} exercises:`);
  for (const e of exercises) {
    log(`  ${e.name} [${e.trackingType}] ${e.source ?? "NO LIBRARY DETAILS"}`);
  }
  const missing = exercises.filter((e) => e.source === null);
  if (missing.length > 0) {
    log(
      `${missing.length} exercise(s) not in the catalog: add them to lib/gym/exercise-mapping.ts`,
    );
  }
}
