import { z } from "zod";
import { isoDate, optionalText } from "./common";

export const MEDICATION_NAME_MAX = 100;

// No `id` → create. With `id` → update that dose.
export const medicationInput = z.object({
  id: z.uuid().optional(),
  date: isoDate, // used when there's no takenAt; otherwise the server derives it
  takenAt: z.date().nullable(),
  name: z.string().trim().min(1, "Which medication?").max(MEDICATION_NAME_MAX),
  dose: optionalText(50),
  // 600: room for a backfilled dose's full old text (up to 500) plus where it came from.
  notes: optionalText(600),
});

export type MedicationInput = z.input<typeof medicationInput>;
