import { z } from "zod";
import { isoDate, optionalInt, optionalText } from "./common";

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

// planned: in a draft or in progress, not done yet. Appended last on purpose: ALTER TYPE
// ... ADD VALUE puts it at the end anyway. At submit, a planned item with a finished set
// becomes done, one with none becomes skipped.
// added: added mid-session (not in the plan), whether or not it got done.
// swapped: replaced by another item, which points back at it (replacesItemId).
export const GYM_ITEM_STATUSES = [
  "done",
  "skipped",
  "swapped",
  "added",
  "planned",
] as const;

// Why a skipped exercise was skipped (T5), asked after "Finish workout". Stored as plain
// text (gym_session_item.skip_reason), so adding one needs no migration.
// carry_over: not answered ("Skip review"). Never a failure: plan it again soon.
export const GYM_SKIP_REASONS = [
  "equipment_busy",
  "short_on_time",
  "pain",
  "unwell",
  "other",
  "carry_over",
] as const;

/** The chips on the review screen, in order. Carry over is what "Skip review" gives. */
export const GYM_SKIP_REASON_CHIPS = GYM_SKIP_REASONS.filter(
  (r) => r !== "carry_over",
);

export type GymTrackingType = (typeof GYM_TRACKING_TYPES)[number];
export type GymSkipReason = (typeof GYM_SKIP_REASONS)[number];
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

/** "equipment_busy" → "Equipment busy". Anything else (none today) shows as is. */
export const skipReasonLabel = (reason: string) =>
  (
    ({
      equipment_busy: "Equipment busy",
      short_on_time: "Short on time",
      pain: "Pain",
      unwell: "Unwell",
      other: "Other",
      carry_over: "Carry over",
    }) as Record<string, string>
  )[reason] ?? reason;

// ── Logger inputs (T2) ───────────────────────────────────────────────────────
// One small call per action. New rows carry an id made on the phone, so sending the
// same call twice does nothing new: the shape T4's offline queue needs.

const setValues = z.object({
  // Negative allowed: assisted machines log "-20 kg".
  weightKg: z.number().min(-500).max(1000).nullable(),
  reps: optionalInt(0, 1000),
  distanceM: optionalInt(0, 1_000_000),
  durationSec: optionalInt(1, 24 * 60 * 60),
  rpe: optionalInt(1, 10),
});

export const startSessionInput = z.object({
  id: z.uuid(),
  date: isoDate,
  /** empty: no exercises yet. repeat: the last submitted session's, last time's numbers as targets. */
  mode: z.enum(["empty", "repeat"]),
});

/** Add an exercise, or swap one: then replacesItemId is the busy one. */
export const addItemInput = z.object({
  id: z.uuid(),
  sessionId: z.uuid(),
  exerciseId: z.uuid(),
  replacesItemId: z.uuid().nullable().default(null),
});

export const skipItemInput = z.object({
  itemId: z.uuid(),
  skipped: z.boolean(),
});

/** The review screen's answers: one reason per skipped exercise (carry_over for the rest). */
export const saveSkipReasonsInput = z.object({
  sessionId: z.uuid(),
  reasons: z
    .array(z.object({ itemId: z.uuid(), reason: z.enum(GYM_SKIP_REASONS) }))
    .max(100),
});

/** A set as the phone has it: its values (target already filled in) and whether it's checked. */
export const saveSetInput = z.object({
  id: z.uuid(),
  itemId: z.uuid(),
  values: setValues,
  done: z.boolean(),
});

export const addSetInput = z.object({ id: z.uuid(), itemId: z.uuid() });

export const updateSessionInput = z.object({
  id: z.uuid(),
  date: isoDate.optional(),
  title: optionalText(100).optional(),
  notes: optionalText(2000).optional(),
  quality: optionalInt(1, 5).optional(),
});

/** Rename in the library; mergeInto confirms merging into the exercise with that id. */
export const renameExerciseInput = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1, "Name is required").max(100),
  mergeInto: z.uuid().optional(),
});

export const deleteExerciseInput = z.object({ id: z.uuid() });

export const createExerciseInput = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1, "Name is required").max(100),
  trackingType: z.enum(GYM_TRACKING_TYPES),
});
