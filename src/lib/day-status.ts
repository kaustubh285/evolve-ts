import type { checkIn } from "#/db/schema";
import { addDays } from "#/lib/dates";

// Pure functions: what a day "is" in D-Sol. No DB, no React — shared by server and UI.

type CheckInRow = typeof checkIn.$inferSelect;

/** One calendar day: its check-in row (if any) and everything else logged on that date. */
export type DayLike = {
  checkIn: CheckInRow | null;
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

/** Did the check-in row itself get any field filled in? */
function checkInHasData(c: CheckInRow): boolean {
  return (
    has(c.sleepStart) ||
    has(c.sleepEnd) ||
    has(c.sleepQuality) ||
    has(c.meal) ||
    // The form always sends false for these old protein flags, so only "yes" counts.
    c.proteinAtBreakfast === true ||
    c.proteinAtLunch === true ||
    c.proteinAtDinner === true ||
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

/** Every date from `from` to `to`, inclusive, oldest first. Empty when `from` is after `to`. */
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
