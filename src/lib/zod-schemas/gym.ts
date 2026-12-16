// D-Terra (UI name). Code and tables say "gym".
// Also used by the DB enums in db/schema/gym.ts: one list, no drift.
// Adding a value here needs `bun db:generate` (it becomes ALTER TYPE ... ADD VALUE).

/** Decides which input boxes a set shows. */
export const GYM_TRACKING_TYPES = [
  "weight_reps", // weight, reps, RPE (Hammer Curl)
  "distance_time", // distance, minutes + seconds, RPE (Treadmill, Rowing)
  "time", // minutes + seconds, RPE
  "reps", // reps, RPE
] as const;

/** Where an exercise's instructions and images came from. Null = not filled in yet. */
export const GYM_EXERCISE_SOURCES = [
  "imported", // free-exercise-db (public domain)
  "hand_written", // no match there, written by hand
] as const;

export const GYM_SESSION_STATUSES = [
  "draft",
  "in_progress",
  "submitted",
] as const;

export const GYM_SESSION_SOURCES = ["coach", "repeat", "manual"] as const;

export const GYM_ITEM_STATUSES = [
  "done",
  "skipped",
  "swapped",
  "added",
] as const;

export type GymTrackingType = (typeof GYM_TRACKING_TYPES)[number];
export type GymExerciseSource = (typeof GYM_EXERCISE_SOURCES)[number];
export type GymSessionStatus = (typeof GYM_SESSION_STATUSES)[number];
export type GymSessionSource = (typeof GYM_SESSION_SOURCES)[number];
export type GymItemStatus = (typeof GYM_ITEM_STATUSES)[number];

/** "distance_time" → "Distance + time" */
export const trackingTypeLabel = (type: GymTrackingType) =>
  ({
    weight_reps: "Weight + reps",
    distance_time: "Distance + time",
    time: "Time",
    reps: "Reps",
  })[type];
