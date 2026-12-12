import { relations } from "drizzle-orm";
import {
  boolean,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { MEAL_SLOTS } from "../../lib/zod-schemas/meal";
import { base, day } from "../schema-helper";
import { user } from "./auth";

export const mealSlot = pgEnum("meal_slot", MEAL_SLOTS);

// One row per thing eaten or drunk. Linked to that day's check-in by date (no FK),
// like workouts. Replaces check_in.meal + the proteinAt* flags.
export const meal = pgTable(
  "meal",
  {
    ...base(),
    // The calendar day it was eaten (after midnight = the next day).
    date: day(),
    // Null when only the meal was mentioned ("poha for breakfast") — never invented.
    eatenAt: timestamp({ withTimezone: true }),
    // Stored, not derived from eatenAt: a 4pm late lunch is still lunch.
    slot: mealSlot().notNull(),
    description: text().notNull(), // "vadapav, sandwich"
    hasProtein: boolean(), // null = not said
  },
  (t) => [index("meal_user_date_idx").on(t.userId, t.date)],
);

export const mealRelations = relations(meal, ({ one }) => ({
  user: one(user, {
    fields: [meal.userId],
    references: [user.id],
  }),
}));
