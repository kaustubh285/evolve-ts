import { createServerFn } from "@tanstack/react-start";
import { db } from "#/db";
import { ensureCatalogExercises } from "./gym.db";
import { authMiddleware } from "./middleware";

/**
 * D-Terra's exercise library: every exercise of the user, A to Z, with its details.
 * Small (tens of rows), so the list carries everything the detail view needs.
 *
 * Adds any catalog exercise still missing first, so the library always shows all of
 * them, logged or not (e.g. a fresh local DB, or a name just added to the mapping).
 * Idempotent, so it's harmless in a GET even when the router preloads it.
 */
export const listExercises = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context: { userId } }) => {
    await db.transaction((tx) => ensureCatalogExercises(tx, userId));
    const exercises = await db.query.gymExercise.findMany({
      where: (e, { and, eq, isNull }) =>
        and(eq(e.userId, userId), isNull(e.deletedAt)),
      orderBy: (e, { asc }) => [asc(e.name)],
      columns: {
        id: true,
        name: true,
        trackingType: true,
        source: true,
        instructions: true,
        images: true,
      },
    });
    return { exercises };
  });
