// Pure rules for D-Terra's logger (T2): which boxes a set has, what "accept the target"
// means, and how items end up when a session is submitted. No DB, no React, so the
// browser, the server and the tests all use the same rules.

import type {
  GymItemStatus,
  GymSkipReason,
  GymTrackingType,
} from "#/lib/zod-schemas/gym";

/** A set's values. Weight in kg, distance in metres, time in seconds. */
export type SetValues = {
  weightKg: number | null;
  reps: number | null;
  distanceM: number | null;
  durationSec: number | null;
  rpe: number | null;
};

/** The measured fields (everything but RPE, which has no target). */
export type Measure = "weightKg" | "reps" | "distanceM" | "durationSec";
export type Target = Pick<SetValues, Measure>;

/** An exercise's finished sets from the last session that had any (the "last time" line). */
export type LastTime = { date: string; sets: SetValues[] };

export const NO_VALUES: SetValues = {
  weightKg: null,
  reps: null,
  distanceM: null,
  durationSec: null,
  rpe: null,
};
export const NO_TARGET: Target = {
  weightKg: null,
  reps: null,
  distanceM: null,
  durationSec: null,
};

/** The input boxes of each tracking type, in screen order. RPE is always there too. */
export const MEASURES: Record<GymTrackingType, Measure[]> = {
  weight_reps: ["weightKg", "reps"],
  distance_time: ["distanceM", "durationSec"],
  time: ["durationSec"],
  reps: ["reps"],
};

/**
 * True when no value sits in a box this tracking type doesn't have (e.g. a weight on a
 * treadmill set). The server rejects those instead of silently dropping them.
 */
export function fitsTrackingType(
  type: GymTrackingType,
  values: Partial<Target>,
): boolean {
  const allowed = MEASURES[type];
  return (Object.keys(NO_TARGET) as Measure[]).every(
    (m) => allowed.includes(m) || values[m] == null,
  );
}

/**
 * What the check button saves: each box as typed, or today's target where it was left
 * empty. So a set that went to plan is one tap. RPE has no target: only what was typed.
 */
export function acceptTarget(
  type: GymTrackingType,
  typed: Partial<SetValues>,
  target: Partial<Target>,
): SetValues {
  const out: SetValues = { ...NO_VALUES, rpe: typed.rpe ?? null };
  for (const m of MEASURES[type]) out[m] = typed[m] ?? target[m] ?? null;
  return out;
}

/**
 * Whether a set can be checked off: after filling in the target, it needs its main
 * number. Reps for weight + reps (weight can be empty: bodyweight) and for reps; time
 * for time; distance or time for distance + time.
 */
export function canComplete(
  type: GymTrackingType,
  typed: Partial<SetValues>,
  target: Partial<Target>,
): boolean {
  const v = acceptTarget(type, typed, target);
  switch (type) {
    case "weight_reps":
    case "reps":
      return v.reps != null;
    case "time":
      return v.durationSec != null;
    case "distance_time":
      return v.distanceM != null || v.durationSec != null;
  }
}

/** Last time's finished sets → today's targets, one per set, in order. */
export const targetsFrom = (sets: Partial<Target>[]): Target[] =>
  sets.map((s) => ({
    weightKg: s.weightKg ?? null,
    reps: s.reps ?? null,
    distanceM: s.distanceM ?? null,
    durationSec: s.durationSec ?? null,
  }));

/**
 * An item's status once the session is submitted. Planned with at least one finished set
 * → done. Added with one → stays added (done, and not in the plan: the coach can see what
 * got added). Planned or added with none → skipped, with no reason (the review after
 * finishing asks: needsSkipReason).
 * Skipped and swapped stay as they are.
 */
export function resolveItemStatus(
  status: GymItemStatus,
  finishedSets: number,
): GymItemStatus {
  if (status !== "planned" && status !== "added") return status;
  if (finishedSets === 0) return "skipped";
  return status === "planned" ? "done" : "added";
}

/** An item still open for logging (not skipped or swapped out). */
export const isActive = (status: GymItemStatus) =>
  status !== "skipped" && status !== "swapped";

/**
 * Whether the review after "Finish workout" asks about this item (T5): skipped, by a tap
 * or by finishing with no checked sets, and no reason yet.
 */
export const needsSkipReason = (item: {
  status: GymItemStatus;
  skipReason: string | null;
}) => item.status === "skipped" && item.skipReason == null;

/**
 * The review's answers: what was picked for each item, carry over for the rest. "Done"
 * sends this; "Skip review" sends it with nothing picked. So every skipped exercise ends
 * up with a reason or an explicit carry over.
 */
export function reviewAnswers(
  itemIds: string[],
  picked: Partial<Record<string, GymSkipReason>>,
): { itemId: string; reason: GymSkipReason }[] {
  return itemIds.map((itemId) => ({
    itemId,
    reason: picked[itemId] ?? "carry_over",
  }));
}

/** Minutes from start to submit, at least 1. Null without a start. */
export function durationMinutes(startedAt: Date | null, submittedAt: Date) {
  if (!startedAt) return null;
  return Math.max(
    1,
    Math.round((submittedAt.getTime() - startedAt.getTime()) / 60_000),
  );
}

// ── Display ────────────────────────────────────────────────────────────────

/** 585 → "9:45", 3750 → "1:02:30". */
export function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const ss = String(sec % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** 720 → "0.72 km" (two decimals at most, no trailing zeros). */
export const formatKm = (m: number) => `${Math.round(m / 10) / 100} km`;

/** "20 kg × 12", "0.72 km · 9:45", "12 reps", plus " · RPE 8" when there is one. */
export function formatSet(
  type: GymTrackingType,
  v: Partial<SetValues>,
): string {
  const parts: string[] = [];
  if (type === "weight_reps") {
    if (v.weightKg != null && v.reps != null)
      parts.push(`${v.weightKg} kg × ${v.reps}`);
    else if (v.reps != null) parts.push(`${v.reps} reps`);
    else if (v.weightKg != null) parts.push(`${v.weightKg} kg`);
  } else if (type === "reps") {
    if (v.reps != null) parts.push(`${v.reps} reps`);
  } else {
    if (type === "distance_time" && v.distanceM != null)
      parts.push(formatKm(v.distanceM));
    if (v.durationSec != null) parts.push(formatDuration(v.durationSec));
  }
  if (v.rpe != null) parts.push(`RPE ${v.rpe}`);
  return parts.join(" · ");
}

/**
 * One line for an item's finished sets: "3 sets · top 25 kg" for lifting,
 * "0.72 km · 9:45" (totals) for cardio and time, "3 sets · 36 reps" for reps.
 */
export function summarizeSets(
  type: GymTrackingType,
  sets: Partial<SetValues>[],
): string {
  if (type === "distance_time" || type === "time") {
    const distanceM = sets.reduce((t, s) => t + (s.distanceM ?? 0), 0);
    const durationSec = sets.reduce((t, s) => t + (s.durationSec ?? 0), 0);
    const parts = [];
    if (distanceM) parts.push(formatKm(distanceM));
    if (durationSec) parts.push(formatDuration(durationSec));
    if (parts.length) return parts.join(" · ");
  }
  const count = `${sets.length} ${sets.length === 1 ? "set" : "sets"}`;
  const weights = sets.flatMap((s) => (s.weightKg != null ? [s.weightKg] : []));
  if (weights.length) return `${count} · top ${Math.max(...weights)} kg`;
  const reps = sets.reduce((t, s) => t + (s.reps ?? 0), 0);
  return reps ? `${count} · ${reps} reps` : count;
}

// ── Input boxes ↔ values ─────────────────────────────────────────────────────
// What the boxes hold: kilometres, and time split into minutes + seconds. Undefined =
// empty box (so acceptTarget falls back to the target).

export type SetInputs = Partial<{
  weightKg: number;
  reps: number;
  km: number;
  min: number;
  sec: number;
  rpe: number;
}>;

/** Typed boxes → values (only the boxes that were filled in). */
export function inputsToValues(i: SetInputs): Partial<SetValues> {
  const out: Partial<SetValues> = {};
  if (i.weightKg != null) out.weightKg = i.weightKg;
  if (i.reps != null) out.reps = i.reps;
  if (i.rpe != null) out.rpe = i.rpe;
  if (i.km != null) out.distanceM = Math.round(i.km * 1000);
  if (i.min != null || i.sec != null) {
    const total = (i.min ?? 0) * 60 + (i.sec ?? 0);
    if (total > 0) out.durationSec = total;
  }
  return out;
}

/** Values → what each box shows (as its value, or as a target placeholder). */
export function valuesToInputs(v: Partial<SetValues>): SetInputs {
  const out: SetInputs = {};
  if (v.weightKg != null) out.weightKg = v.weightKg;
  if (v.reps != null) out.reps = v.reps;
  if (v.rpe != null) out.rpe = v.rpe;
  if (v.distanceM != null) out.km = v.distanceM / 1000;
  if (v.durationSec != null) {
    out.min = Math.floor(v.durationSec / 60);
    out.sec = v.durationSec % 60;
  }
  return out;
}
