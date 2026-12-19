import { z } from "zod";
import { isoDate, optionalText } from "./common";

export const MEDICATION_NAME_MAX = 100;

/**
 * How a medication name is stored: trimmed, inner spaces collapsed, all lowercase. So
 * "Ibuprofen", "ibuprofen" and " IBUPROFEN " are one medication. Typos are out of scope.
 * The report groups older entries (saved as typed) by the same rule.
 */
export const medicationName = (s: string) =>
  s.trim().replace(/\s+/g, " ").toLowerCase();

/** A medication name field: required, then normalized (medicationName). */
export const medicationNameField = (message?: string) =>
  z
    .string()
    .trim()
    .min(1, message)
    .max(MEDICATION_NAME_MAX)
    .transform(medicationName);

// No `id` → create. With `id` → update that dose.
export const medicationInput = z.object({
  id: z.uuid().optional(),
  date: isoDate, // used when there's no takenAt; otherwise the server derives it
  takenAt: z.date().nullable(),
  name: medicationNameField("Which medication?"),
  dose: optionalText(50),
  // 600: room for a backfilled dose's full old text (up to 500) plus where it came from.
  notes: optionalText(600),
});

export type MedicationInput = z.input<typeof medicationInput>;
