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

/** Trims and collapses runs of spaces: "  Hammer   Curl " → "Hammer Curl". */
export const cleanName = (s: string) => s.trim().replace(/\s+/g, " ");

/**
 * What makes two names the same exercise: case and spacing don't count, so "hammer curl
 * (dumbbell)" typed in the old form is Hammer Curl (Dumbbell). The DB's unique index
 * on gym_exercise is on lower(name) to match.
 */
export const nameKey = (s: string) => cleanName(s).toLowerCase();

/**
 * Rebuilds the Strong name the import parser split up:
 * ("Lat Pulldown", "Cable") → "Lat Pulldown (Cable)". Each full name is its own exercise.
 */
export function exerciseName(exercise: string, equipment: string | null) {
  const name = cleanName(exercise);
  const eq = equipment ? cleanName(equipment) : "";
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
 * The deprecated per-workout cardio columns (from before cardio moved into sets) as one
 * set, or null when they're empty. The name follows Strong's style so it can match the
 * catalog: "cycling_indoor" → Cycling (Indoor), "Rowing machine" → Rowing (Machine),
 * "walking" → Walking. No type but some numbers → "Cardio".
 */
export function legacyCardioSet(w: {
  cardioType: string | null;
  cardioDurationMin: number | null;
  cardioDistanceM: number | null;
}): LegacySet | null {
  const tokens = (w.cardioType ?? "")
    .trim()
    .split(/[_\s]+/)
    .filter(Boolean);
  if (
    tokens.length === 0 &&
    w.cardioDurationMin === null &&
    w.cardioDistanceM === null
  ) {
    return null;
  }
  const cap = (t: string) => t[0].toUpperCase() + t.slice(1).toLowerCase();
  return {
    exercise: tokens.length > 0 ? cap(tokens[0]) : "Cardio",
    equipment: tokens.length > 1 ? tokens.slice(1).map(cap).join(" ") : null,
    weightKg: null,
    reps: null,
    rpe: null,
    distanceM: w.cardioDistanceM,
    // gym_set needs a positive duration; a 0 (never valid in the old form) means none.
    durationSec:
      w.cardioDurationMin && w.cardioDurationMin > 0
        ? w.cardioDurationMin * 60
        : null,
  };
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
    if (last && nameKey(last.name) === nameKey(name)) last.sets.push(set);
    else items.push({ name, sets: [set] });
  }
  return items;
}
