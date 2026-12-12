import { z } from "zod";
import { isoDate } from "./common";

// Also used by the DB enum in db/schema/meal.ts and by quick entry — one list, no drift.
// Adding a value here needs `bun db:generate` (it becomes ALTER TYPE ... ADD VALUE).
export const MEAL_SLOTS = ["breakfast", "lunch", "dinner", "snack"] as const;

export type MealSlot = (typeof MEAL_SLOTS)[number];

/** "breakfast" → "Breakfast", "snack" → "Snack" */
export const mealSlotLabel = (slot: MealSlot) =>
  slot[0].toUpperCase() + slot.slice(1);

export const MEAL_DESCRIPTION_MAX = 500;

// No `id` → create. With `id` → update that meal (the inline editor sends the whole meal).
export const mealInput = z.object({
  id: z.uuid().optional(),
  date: isoDate, // used when there's no eatenAt; otherwise the server derives it
  eatenAt: z.date().nullable(),
  slot: z.enum(MEAL_SLOTS, "Pick a meal"),
  description: z
    .string()
    .trim()
    .min(1, "What did you have?")
    .max(MEAL_DESCRIPTION_MAX),
  hasProtein: z.boolean().nullable(),
});

export type MealInput = z.input<typeof mealInput>;
