// Shared by client and server — zod + date math only, no server imports.
//
// Quick entry = one typed (later: spoken) sentence → a list of day changes
// (check-in fields, or meal / medication rows).
// Haiku returns `QuickEntryAction`s with times as the user said them ("23:00");
// `resolveQuickEntry` turns those into real timestamps and check-in fields here in
// code, so date/timezone rules live in one testable place instead of the prompt.

import { z } from "zod";
import { addDays, dateInZone, zonedDateTime } from "./dates";
import { isoDate } from "./zod-schemas/common";
import { MEAL_SLOTS } from "./zod-schemas/meal";
import { medicationNameField } from "./zod-schemas/medication";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:mm, 24-hour");

// What the model returns. `date` = which day; omitted = the day being logged (usually today).
export const quickEntryAction = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("sleep"),
    date: isoDate.optional(), // the day they WOKE UP on
    bedTime: hhmm.optional(),
    wakeTime: hhmm.optional(),
    quality: z.number().int().min(1).max(5).optional(),
  }),
  z.object({
    kind: z.literal("meal"),
    date: isoDate.optional(),
    slot: z.enum(MEAL_SLOTS),
    time: hhmm.optional(), // only when said ("chips at 3pm" → "15:00")
    text: z.string().trim().min(1).max(500), // in the user's own words
    protein: z.boolean().optional(), // only when they said / it's obvious
  }),
  z.object({
    kind: z.literal("steps"),
    date: isoDate.optional(),
    steps: z.number().int().min(0).max(200_000),
  }),
  z.object({
    kind: z.literal("medication"),
    date: isoDate.optional(),
    time: hhmm.optional(), // only when said
    name: z.string().trim().min(1).max(100), // "Cetirizine"
    dose: z.string().trim().min(1).max(50).optional(), // "10mg"
  }),
  z.object({
    kind: z.literal("weight"),
    date: isoDate.optional(),
    kg: z.number().min(20).max(400), // the model converts lb / stone to kg
  }),
  z.object({
    kind: z.literal("note"),
    date: isoDate.optional(),
    text: z.string().trim().min(1).max(1000),
  }),
]);
export type QuickEntryAction = z.infer<typeof quickEntryAction>;

// What the app applies: everything resolved to a concrete day and real values.
// A schema (not just a type) because the browser sends a confirmed one back to
// applyQuickEntry, and the server must not trust it blindly.
export const resolvedQuickEntry = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("sleep"),
      date: isoDate,
      sleepStart: z.date().optional(),
      sleepEnd: z.date().optional(),
      sleepQuality: z.number().int().min(1).max(5).optional(),
    })
    .refine((v) => v.sleepStart || v.sleepEnd || v.sleepQuality, {
      message: "Nothing to save",
    }),
  // Becomes one row in the meal table.
  z.object({
    kind: z.literal("meal"),
    date: isoDate,
    slot: z.enum(MEAL_SLOTS),
    eatenAt: z.date().optional(), // only when a time was said
    description: z.string().trim().min(1).max(500), // "vadapav, sandwich"
    hasProtein: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal("steps"),
    date: isoDate,
    steps: z.number().int().min(0).max(200_000),
  }),
  // Becomes one row in the medication table.
  z.object({
    kind: z.literal("medication"),
    date: isoDate,
    takenAt: z.date().optional(), // only when a time was said
    name: medicationNameField(), // stored lowercase: "cetirizine"
    dose: z.string().trim().min(1).max(50).optional(),
  }),
  z.object({
    kind: z.literal("weight"),
    date: isoDate,
    bodyWeightKg: z.number().min(20).max(400),
  }),
  z.object({
    kind: z.literal("note"),
    date: isoDate,
    text: z.string().trim().min(1).max(1000),
  }),
]);
export type ResolvedQuickEntry = z.infer<typeof resolvedQuickEntry>;

// Bedtimes from noon onwards are the evening BEFORE the wake-up day;
// earlier ones ("00:30", "01:15") are after midnight, so the wake-up day itself.
// Matches the check-in rule: day D = bedtime on the night of D-1, wake-up on D.
const LATEST_AFTER_MIDNIGHT_BEDTIME = "12:00";

export function resolveQuickEntry(
  actions: QuickEntryAction[],
  {
    now,
    timeZone,
    defaultDate,
  }: {
    now: Date;
    timeZone: string;
    /** The day being logged when it isn't today (spotlight opened from a past day's page). */
    defaultDate?: string;
  },
): ResolvedQuickEntry[] {
  const fallback = defaultDate ?? dateInZone(now, timeZone);
  return actions.map((a): ResolvedQuickEntry => {
    const date = a.date ?? fallback;
    switch (a.kind) {
      case "sleep": {
        const bedDay =
          a.bedTime && a.bedTime >= LATEST_AFTER_MIDNIGHT_BEDTIME
            ? addDays(date, -1)
            : date;
        return {
          kind: "sleep",
          date,
          sleepStart: a.bedTime
            ? zonedDateTime(bedDay, a.bedTime, timeZone)
            : undefined,
          sleepEnd: a.wakeTime
            ? zonedDateTime(date, a.wakeTime, timeZone)
            : undefined,
          sleepQuality: a.quality,
        };
      }
      case "meal":
        return {
          kind: "meal",
          date,
          slot: a.slot,
          eatenAt: a.time ? zonedDateTime(date, a.time, timeZone) : undefined,
          description: a.text,
          hasProtein: a.protein,
        };
      case "medication":
        return {
          kind: "medication",
          date,
          takenAt: a.time ? zonedDateTime(date, a.time, timeZone) : undefined,
          name: a.name,
          dose: a.dose,
        };
      case "steps":
        return { kind: "steps", date, steps: a.steps };
      case "weight":
        return { kind: "weight", date, bodyWeightKg: a.kg };
      default: // "note" — the only kind left
        return { kind: "note", date, text: a.text };
    }
  });
}
