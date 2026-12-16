import type { checkIn } from "#/db/schema";
import { addDays } from "#/lib/dates";

// Pure functions: what a day "is" in D-Sol. No DB, no React — shared by server and UI.

type CheckInRow = typeof checkIn.$inferSelect;

/** One calendar day: its check-in row (if any) and everything else logged on that date. */
export type DayLike = {
  checkIn: CheckInRow | null;
  /**
   * The old food text, set only while it's still shown in the UI (before backfill 0001
   * has copied it into meal rows; see legacy.db.ts). After that the meal rows count.
   */
  legacyMeal?: string | null;
  workouts: unknown[];
  healthEvents: unknown[];
  meals: unknown[];
  medications: unknown[];
};

/**
 * filled  = at least one thing logged (one field is enough for a complete day)
 * skipped = marked skipped, nothing logged
 * empty   = nothing logged, not skipped (looks neutral, never "missed")
 */
export type DayStatus = "filled" | "skipped" | "empty";

const has = (v: unknown) => v != null && v !== "";

/**
 * The check-in fields that count as "something logged". Partial: a save input fits too.
 * Not the old `meal` text or `proteinAt*` ticks: backfill 0001 copied them into meal rows
 * and kept the columns, which the UI no longer shows (old meal text: see DayLike).
 */
type CheckInFields = Partial<
  Pick<
    CheckInRow,
    | "sleepStart"
    | "sleepEnd"
    | "sleepQuality"
    | "waterIntake"
    | "steps"
    | "bodyWeightKg"
    | "notes"
  >
>;

/** Did the check-in itself (a row, or what's being saved) get any field filled in? */
export function checkInHasData(c: CheckInFields): boolean {
  return (
    has(c.sleepStart) ||
    has(c.sleepEnd) ||
    has(c.sleepQuality) ||
    has(c.waterIntake) ||
    has(c.steps) ||
    has(c.bodyWeightKg) ||
    has(c.notes)
  );
}

/** One field filled, or anything logged that day, counts as a complete day. */
export function isDayFilled(day: DayLike): boolean {
  return (
    (day.checkIn != null && checkInHasData(day.checkIn)) ||
    has(day.legacyMeal?.trim()) ||
    day.workouts.length > 0 ||
    day.healthEvents.length > 0 ||
    day.meals.length > 0 ||
    day.medications.length > 0
  );
}

/** Data wins over the skipped marker: logging something on a skipped day makes it filled. */
export function dayStatus(day: DayLike): DayStatus {
  if (isDayFilled(day)) return "filled";
  return day.checkIn?.skippedAt ? "skipped" : "empty";
}

/**
 * How many days `from` → `to` spans, inclusive ("2026-12-01".."2026-12-03" → 3).
 * 0 when `from` is after `to` or either date is invalid. Counted from timestamps, not by
 * comparing strings: past year 9999 ISO strings stop sorting like dates.
 */
export function dayCount(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return ms >= 0 ? Math.round(ms / 86_400_000) + 1 : 0; // NaN >= 0 is false
}

/** Every date from `from` to `to`, inclusive, oldest first. Empty when `from` is after `to`. */
export function datesBetween(from: string, to: string): string[] {
  return Array.from({ length: dayCount(from, to) }, (_, i) => addDays(from, i));
}
