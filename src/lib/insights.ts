import type { checkIn } from "#/db/schema";
import type { MealSlot } from "#/lib/zod-schemas/meal";

type CheckInRow = typeof checkIn.$inferSelect;
/** Just what the protein maths needs from a meal row. */
type MealLike = { slot: MealSlot; hasProtein: boolean | null };

// Pure functions: check-in rows in → numbers out. No DB, no React — easy to test.

/** The three meals the protein score counts (snacks don't). */
export const PROTEIN_SLOTS = ["breakfast", "lunch", "dinner"] as const;
type ProteinSlot = (typeof PROTEIN_SLOTS)[number];

/** For each of breakfast / lunch / dinner: did at least one meal in it have protein? */
export function proteinBySlot(meals: MealLike[]): Record<ProteinSlot, boolean> {
  const had = (slot: ProteinSlot) =>
    meals.some((m) => m.slot === slot && m.hasProtein === true);
  return {
    breakfast: had("breakfast"),
    lunch: had("lunch"),
    dinner: had("dinner"),
  };
}

/** A day's protein score, 0–3: how many of breakfast / lunch / dinner had protein. */
export function proteinScore(meals: MealLike[]): number {
  return Object.values(proteinBySlot(meals)).filter(Boolean).length;
}

export type WeekStats = {
  /** Average minutes slept, over nights with both bedtime and wake-up. */
  avgSleepMin: number | null;
  /** Average steps, over days with steps filled in. */
  avgSteps: number | null;
  /** Breakfast / lunch / dinner slots with protein, summed over the days (3 a day). */
  proteinMeals: number;
  /** Days with a check-in at all. */
  daysCheckedIn: number;
};

const average = (xs: number[]) =>
  xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;

export function weekStats(
  rows: (CheckInRow & { meals: MealLike[] })[],
): WeekStats {
  const sleep = rows.flatMap((r) =>
    r.sleepStart && r.sleepEnd
      ? [(r.sleepEnd.getTime() - r.sleepStart.getTime()) / 60_000]
      : [],
  );
  const steps = rows.flatMap((r) => (r.steps != null ? [r.steps] : []));
  const proteinMeals = rows.reduce((n, r) => n + proteinScore(r.meals), 0);

  return {
    avgSleepMin: average(sleep),
    avgSteps: average(steps),
    proteinMeals,
    daysCheckedIn: rows.length,
  };
}

/** Change from `prev` to `curr`; null when either side has no data. */
export function delta(curr: number | null, prev: number | null) {
  return curr == null || prev == null ? null : curr - prev;
}
