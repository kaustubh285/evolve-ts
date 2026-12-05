import { z } from "zod";
import { isoDate, optionalText } from "./common";

// No `id` → create. With `id` → update that dose.
export const medicationInput = z.object({
  id: z.uuid().optional(),
  date: isoDate, // used when there's no takenAt; otherwise the server derives it
  takenAt: z.date().nullable(),
  name: z.string().trim().min(1, "Which medication?").max(100),
  dose: optionalText(50),
  notes: optionalText(500),
});

export type MedicationInput = z.input<typeof medicationInput>;
