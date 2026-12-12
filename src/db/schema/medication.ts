import { relations } from "drizzle-orm";
import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { base, day } from "../schema-helper";
import { user } from "./auth";

// One row per dose taken. Linked to that day's check-in by date (no FK).
// Deliberately NOT tied to health events: prevention doses have no event.
// Replaces health_event.medication.
export const medication = pgTable(
  "medication",
  {
    ...base(),
    date: day(),
    takenAt: timestamp({ withTimezone: true }), // null = time not known
    name: text().notNull(), // "Cetirizine"
    dose: text(), // "10mg" — free text, units vary
    notes: text(),
  },
  (t) => [index("medication_user_date_idx").on(t.userId, t.date)],
);

export const medicationRelations = relations(medication, ({ one }) => ({
  user: one(user, {
    fields: [medication.userId],
    references: [user.id],
  }),
}));
