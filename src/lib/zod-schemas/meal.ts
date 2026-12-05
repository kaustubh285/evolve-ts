// Also used by the DB enum in db/schema/meal.ts and by quick entry — one list, no drift.
// Adding a value here needs `bun db:generate` (it becomes ALTER TYPE ... ADD VALUE).
export const MEAL_SLOTS = ["breakfast", "lunch", "dinner", "snack"] as const;

export type MealSlot = (typeof MEAL_SLOTS)[number];
