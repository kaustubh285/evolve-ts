// Renaming, merging and deleting exercises in D-Terra's library: the rules, without the
// DB (src/server/gym-library.db.ts does the writes), so tests cover them directly.
//
// - Catalog names (src/lib/gym/exercise-mapping.ts) can't be renamed or deleted here:
//   every library load adds any missing catalog name back, so the old one would return.
// - Renaming to a catalog name that isn't in the library yet needs the catalog's
//   tracking type: the library's catalog fill-in would set it anyway, under logged sets.
// - Renaming to a name already in the library (case and spacing ignored) is a merge:
//   the exercise's history moves to the other one and it goes away. Same tracking type
//   only, since the sets' numbers have to fit.
// - Deleting is only for exercises no workout uses; used ones are renamed or merged.

import { cleanName, nameKey } from "#/lib/gym/legacy";
import { type GymTrackingType, trackingTypeLabel } from "#/lib/zod-schemas/gym";

export type LibraryExercise = {
  id: string;
  name: string;
  trackingType: GymTrackingType;
};

export type RenamePlan =
  | { kind: "rename"; name: string }
  | { kind: "merge"; into: LibraryExercise }
  | { kind: "refused"; message: string };

export const MAX_EXERCISE_NAME = 100;

/** A name's tracking type in the catalog, or null if it isn't a catalog name. */
export type CatalogType = (name: string) => GymTrackingType | null;

const fromCatalog = (name: string) =>
  `"${name}" comes from the exercise catalog, so the library would add it back. Change it in src/lib/gym/exercise-mapping.ts instead.`;

/** What renaming exercise `id` to `newName` would do. */
export function planRename(
  library: LibraryExercise[],
  id: string,
  newName: string,
  catalogType: CatalogType,
): RenamePlan {
  const ex = library.find((e) => e.id === id);
  if (!ex) return { kind: "refused", message: "That exercise isn't there." };
  const name = cleanName(newName);
  if (!name) return { kind: "refused", message: "The name can't be empty." };
  if (name.length > MAX_EXERCISE_NAME)
    return {
      kind: "refused",
      message: `At most ${MAX_EXERCISE_NAME} characters.`,
    };
  if (name === ex.name)
    return { kind: "refused", message: "That's already its name." };
  if (catalogType(ex.name))
    return { kind: "refused", message: fromCatalog(ex.name) };

  const other = library.find(
    (e) => e.id !== id && nameKey(e.name) === nameKey(name),
  );
  if (!other) {
    const type = catalogType(name);
    if (type && type !== ex.trackingType)
      return {
        kind: "refused",
        message: `"${name}" is in the exercise catalog, tracked as ${trackingTypeLabel(type)}, and "${ex.name}" is tracked as ${trackingTypeLabel(ex.trackingType)}. Pick another name.`,
      };
    return { kind: "rename", name };
  }
  if (other.trackingType !== ex.trackingType)
    return {
      kind: "refused",
      message: `"${other.name}" is already in the library, tracked as ${trackingTypeLabel(other.trackingType)}, and "${ex.name}" is tracked as ${trackingTypeLabel(ex.trackingType)}. Only exercises tracked the same way can be merged.`,
    };
  return { kind: "merge", into: other };
}

/** Why exercise `name` can't be deleted, or null if it can. */
export function deleteRefusal(
  name: string,
  workouts: number,
  catalogType: CatalogType,
): string | null {
  if (catalogType(name)) return fromCatalog(name);
  if (workouts > 0)
    return `"${name}" is in ${workouts} workout${workouts === 1 ? "" : "s"}, so deleting it would break ${workouts === 1 ? "it" : "them"}. Rename it instead, or rename it to another exercise's name to merge the two.`;
  return null;
}
