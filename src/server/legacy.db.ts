// Server-only. Until patch 0001 has copied check_in.meal and health_event.medication into
// the meal / medication tables, the UI still shows that old text (read-only), so nothing
// looks lost while the patch waits to run and nobody re-enters it by hand (which would
// duplicate it once the patch runs). Once the patch is recorded, the old text is hidden.

import { eq } from "drizzle-orm";
import { db } from "#/db";
import { patches } from "#/db/schema";

const BACKFILL_PATCH = "0001-backfill-meals-medications";

// Only ever flips to true: a patch that has run is never un-run.
let backfillDone = false;

/** True while the old food / medication text hasn't been copied over yet. */
export async function legacyPending() {
  if (backfillDone) return false;
  const [row] = await db
    .select({ name: patches.name })
    .from(patches)
    .where(eq(patches.name, BACKFILL_PATCH))
    .limit(1);
  backfillDone = !!row;
  return !backfillDone;
}

/** The old food text to show for a check-in, or null. */
export const legacyMeal = (
  pending: boolean,
  row: { meal: string | null } | null,
) => (pending && row?.meal?.trim() ? row.meal : null);

/** Adds `legacyMedication` (the old text while it's not copied yet, else null) to each event. */
export function withLegacyMedication<T extends { medication: string | null }>(
  pending: boolean,
  events: T[],
) {
  return events.map((e) => ({
    ...e,
    legacyMedication: pending && e.medication?.trim() ? e.medication : null,
  }));
}
