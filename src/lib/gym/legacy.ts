// Pure helpers for turning old `workout_set` rows (one flat list per workout, the
// exercise name on every set) into D-Terra's shape (exercise → item → sets).
// No DB here, so it's easy to test. Used by the mirror in server/gym.db.ts.

import type { GymTrackingType } from "#/lib/zod-schemas/gym";

/** The fields of a `workout_set` row that matter here. */
export type LegacySet = {
  exercise: string;
  equipment: string | null;
  weightKg: number | null;
  reps: number | null;
  rpe: number | null;
  distanceM: number | null;
  durationSec: number | null;
};

export type LegacyItem = { name: string; sets: LegacySet[] };

/**
 * Rebuilds the Strong name the import parser split up:
 * ("Lat Pulldown", "Cable") → "Lat Pulldown (Cable)". Each full name is its own exercise.
 */
export function exerciseName(exercise: string, equipment: string | null) {
  const name = exercise.trim();
  const eq = equipment?.trim();
  return eq ? `${name} (${eq})` : name;
}

/**
 * Which input boxes an exercise needs, judged from its logged sets.
 * Any weight → weight_reps (so an assisted "-20 kg × 8" counts). Any distance →
 * distance_time. Time alone → time. Otherwise reps.
 */
export function inferTrackingType(
  sets: Pick<LegacySet, "weightKg" | "distanceM" | "durationSec">[],
): GymTrackingType {
  if (sets.some((s) => s.weightKg !== null)) return "weight_reps";
  if (sets.some((s) => s.distanceM !== null)) return "distance_time";
  if (sets.some((s) => s.durationSec !== null)) return "time";
  return "reps";
}

/**
 * Consecutive sets of the same exercise become one item, in order (how Strong groups
 * them). The same exercise again later in the workout is a second item.
 */
export function groupSetsIntoItems(sets: LegacySet[]): LegacyItem[] {
  const items: LegacyItem[] = [];
  for (const set of sets) {
    const name = exerciseName(set.exercise, set.equipment);
    const last = items.at(-1);
    if (last && last.name === name) last.sets.push(set);
    else items.push({ name, sets: [set] });
  }
  return items;
}
