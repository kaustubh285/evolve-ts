// Inputs and rules for the D-Terra coach's MCP tools (T3b). Claude sends a plan; Evolve
// checks every part of it before anything is written. Pure (no DB), so tests cover the
// rules directly. The tools are in src/server/mcp/.

import { z } from "zod";
import { nameKey } from "#/lib/gym/legacy";
import { MEASURES, type Measure } from "#/lib/gym/logger";
import { isoDate } from "#/lib/zod-schemas/common";
import {
  GYM_TRACKING_TYPES,
  type GymTrackingType,
} from "#/lib/zod-schemas/gym";

/** One set's target. Which fields are allowed depends on the exercise's tracking type. */
export const coachSetTarget = z
  .object({
    weightKg: z.number().min(0).max(500).optional(),
    reps: z.number().int().min(1).max(200).optional(),
    distanceM: z.number().int().min(1).max(100_000).optional(),
    durationSec: z
      .number()
      .int()
      .min(1)
      .max(4 * 60 * 60)
      .optional(),
  })
  .strict()
  .describe(
    "Today's target for this set. D-Terra shows it in the set's boxes, and one tap logs it as done, so it's the number to do, not a floor: if the note says to aim for 14 reps, reps is 14.",
  );
export type CoachSetTarget = z.infer<typeof coachSetTarget>;

/** An exercise that isn't in the library yet: created when the draft is saved. */
export const newExercise = z
  .object({
    name: z.string().trim().min(1).max(100),
    trackingType: z.enum(GYM_TRACKING_TYPES),
  })
  .strict()
  .describe(
    "An exercise that isn't in the library, instead of exerciseId. Check gym_list_exercises first: a name already there (case and spacing ignored) is that exercise, unchanged, with its own tracking type, and a different spelling ('Pushup' vs 'Push Up') makes a second one. Library style: 'Push Up', 'Goblet Squat (Kettlebell)'. Created only if the draft saves.",
  );
export type NewExercise = z.infer<typeof newExercise>;

export const coachItem = z
  .object({
    /** A library exercise (gym_list_exercises). */
    exerciseId: z
      .uuid()
      .optional()
      .describe(
        "An id from gym_list_exercises. Give exactly one of exerciseId or newExercise.",
      ),
    /** Or one that isn't in the library yet. Exactly one of the two. */
    newExercise: newExercise.optional(),
    /** Why this exercise and these numbers, shown under the exercise in D-Terra. */
    note: z
      .string()
      .trim()
      .max(500)
      .optional()
      .describe(
        "Why this exercise and these numbers, shown under it in D-Terra. Must agree with the set targets.",
      ),
    /** One entry per set, in order. */
    sets: z.array(coachSetTarget).min(1).max(10),
  })
  .strict()
  .refine(
    (i) => (i.exerciseId === undefined) !== (i.newExercise === undefined),
    {
      message: "Give exactly one of exerciseId or newExercise.",
    },
  );
export type CoachItem = z.infer<typeof coachItem>;
/** A plan item once every exercise has an id (new ones created or matched). */
export type ResolvedItem = Omit<CoachItem, "exerciseId" | "newExercise"> & {
  exerciseId: string;
};

/** At most this many new exercises in one call, so a bad call can't flood the library. */
export const MAX_NEW_EXERCISES = 10;

const items = z
  .array(coachItem)
  .min(1)
  .max(20)
  .refine((list) => newExerciseNames(list).length <= MAX_NEW_EXERCISES, {
    message: `At most ${MAX_NEW_EXERCISES} new exercises per call.`,
  })
  .superRefine((list, ctx) => {
    // One name, one tracking type: otherwise which one wins is a guess.
    const seen = new Map<string, NewExercise>();
    list.forEach((item, i) => {
      const ex = item.newExercise;
      if (!ex) return;
      const first = seen.get(nameKey(ex.name));
      if (!first) seen.set(nameKey(ex.name), ex);
      else if (first.trackingType !== ex.trackingType)
        ctx.addIssue({
          code: "custom",
          path: [i, "newExercise", "trackingType"],
          message: `"${ex.name}" is given as both ${first.trackingType} and ${ex.trackingType}. Use one tracking type per exercise.`,
        });
    });
  });
const title = z.string().trim().min(1).max(100);

/** The coach's reasoning for the whole workout, shown at the top of the draft. */
export const MIN_WORKOUT_NOTE = 20;
/**
 * The error when the workout note is missing. A chat that loaded the tools before the
 * note existed sends only the items' notes; "note: expected string" alone made Claude
 * think the server was broken (19 Dec 2026), so say which note and what goes in it.
 */
export const MISSING_WORKOUT_NOTE =
  "Missing the top-level note: the reasoning for the whole workout (what you looked at and why this plan), at least 20 characters. It's separate from the items' notes, which are per exercise. Add it next to date and items and send the call again.";

const workoutNote = z
  .string({
    error: (issue) =>
      issue.input === undefined ? MISSING_WORKOUT_NOTE : undefined,
  })
  .trim()
  .min(MIN_WORKOUT_NOTE, {
    error: `The top-level note (the reasoning for the whole workout) needs at least ${MIN_WORKOUT_NOTE} characters: a few sentences on what you looked at and why this plan.`,
  })
  .max(1500)
  .describe(
    "Why this workout, shown at the top of the draft and returned by gym_get_workout_history (coachNote), so the next plan can build on it: what you looked at (recent sessions, sleep, health events, skipped or carried-over exercises) and what you changed and why. A few sentences.",
  );

export const createWorkoutInput = z.object({
  date: isoDate,
  /** The same key twice returns the first call's session instead of a second one. */
  idempotencyKey: z.string().trim().min(8).max(100),
  title: title.optional(),
  note: workoutNote,
  items,
});
export type CreateWorkoutInput = z.infer<typeof createWorkoutInput>;

export const updateWorkoutInput = z.object({
  sessionId: z.uuid(),
  /** A new title, or null to remove it. Left out: unchanged. */
  title: title.nullable().optional(),
  /** The reasoning for the new plan: it replaces the old one, like the items. */
  note: workoutNote.describe(
    "The reasoning for the plan as it now stands, replacing the earlier note: say what changed and why (e.g. 'Swapped the leg press for goblet squats: the machine is busy on Tuesdays'), and keep the parts of the earlier reasoning that still hold. Shown at the top of the draft.",
  ),
  /** The whole new plan: it replaces the draft's exercises and sets. */
  items,
});
export type UpdateWorkoutInput = z.infer<typeof updateWorkoutInput>;

export const historyInput = z.object({
  from: isoDate,
  to: isoDate,
  exerciseIds: z.array(z.uuid()).min(1).max(50).optional(),
});

export const recentContextInput = z.object({
  includeHealthEvents: z.boolean().default(true),
  /** Free-text notes and medication names on health events: only when asked for. */
  includeHealthNotes: z.boolean().default(false),
});

/** How far apart history's from and to may be. */
export const MAX_HISTORY_DAYS = 90;
/** At most this many sessions per history answer (the newest), so it fits in a chat. */
export const MAX_HISTORY_SESSIONS = 60;
/** Drafts can be written for yesterday (a late entry) up to this many days ahead. */
export const MAX_DAYS_AHEAD = 30;

/**
 * Everything wrong with a plan, as sentences Claude can act on. Empty = fine.
 * `exercises` is the user's library: id → tracking type.
 */
export function checkPlan(
  plan: ResolvedItem[],
  exercises: Map<string, GymTrackingType>,
): string[] {
  const problems: string[] = [];
  plan.forEach((item, i) => {
    const where = `items[${i}]`;
    const type = exercises.get(item.exerciseId);
    if (!type) {
      problems.push(
        `${where}: exercise ${item.exerciseId} isn't in the library. Use an id from gym_list_exercises.`,
      );
      return;
    }
    const allowed = MEASURES[type];
    item.sets.forEach((set, s) => {
      const given = (Object.keys(set) as Measure[]).filter(
        (m) => set[m] !== undefined,
      );
      const extra = given.filter((m) => !allowed.includes(m));
      if (extra.length > 0) {
        problems.push(
          `${where}.sets[${s}]: ${extra.join(", ")} doesn't fit a ${type} exercise (allowed: ${allowed.join(", ")}).`,
        );
      }
      if (!given.some((m) => allowed.includes(m))) {
        problems.push(
          `${where}.sets[${s}]: needs a target (${allowed.join(" and/or ")}).`,
        );
      }
    });
  });
  return problems;
}

/**
 * The distinct new exercise names in a plan (case and spacing ignored, like the
 * library), each with the first tracking type given for it.
 */
export function newExerciseNames(plan: CoachItem[]): NewExercise[] {
  const byKey = new Map<string, NewExercise>();
  for (const item of plan) {
    const ex = item.newExercise;
    if (!ex) continue;
    const key = nameKey(ex.name);
    if (!byKey.has(key)) byKey.set(key, ex);
  }
  return [...byKey.values()];
}

/** Whether a draft may be written for `date`, given today's date in the app's zone. */
export function checkDraftDate(date: string, today: string): string | null {
  const day = Date.parse(`${date}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  const diff = Math.round((day - now) / 86_400_000);
  if (diff < -1)
    return `${date} is in the past. Drafts are for yesterday or later.`;
  if (diff > MAX_DAYS_AHEAD)
    return `${date} is more than ${MAX_DAYS_AHEAD} days ahead.`;
  return null;
}

/**
 * A fingerprint of what a create call asked for (not its key), so a reused key with a
 * different plan is caught instead of silently returning the old session. Inputs come
 * out of zod with their keys in schema order, so the same plan gives the same text.
 */
export function planFingerprint(input: CreateWorkoutInput): string {
  const { idempotencyKey: _key, ...plan } = input;
  return JSON.stringify(plan);
}

/** Whether a history range is valid. */
export function checkRange(from: string, to: string): string | null {
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (days < 0) return "`from` must be on or before `to`.";
  if (days > MAX_HISTORY_DAYS)
    return `At most ${MAX_HISTORY_DAYS} days at a time.`;
  return null;
}
