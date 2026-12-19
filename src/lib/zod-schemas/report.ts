import { z } from "zod";
import { dayCount } from "#/lib/day-status";
import { isoDate } from "./common";

// Evolve's report export (R1): a date range, and the two opt-in sections.

/** The longest range one report covers (a year, leap years included). */
export const REPORT_MAX_DAYS = 366;
/** What the export page starts with: the last 30 days, today included. */
export const REPORT_DEFAULT_DAYS = 30;

export const reportInput = z
  .object({
    from: isoDate,
    to: isoDate,
    /** Health events and medication. Off unless ticked. */
    includeHealth: z.boolean().default(false),
    /** What I ate (meal descriptions), not just counts. Off unless ticked. */
    includeMeals: z.boolean().default(false),
  })
  .refine((r) => r.from <= r.to, {
    message: "The start date must be on or before the end date",
    path: ["to"],
  })
  .refine((r) => dayCount(r.from, r.to) <= REPORT_MAX_DAYS, {
    message: `A report covers at most ${REPORT_MAX_DAYS} days`,
    path: ["from"],
  });

export type ReportInput = z.input<typeof reportInput>;
