import { createServerFn } from "@tanstack/react-start";
import { db } from "#/db";
import { authMiddleware } from "./middleware";

/**
 * D-Terra's exercise library: every exercise of the user, A to Z, with its details.
 * Small (tens of rows), so the list carries everything the detail view needs.
 */
export const listExercises = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context: { userId } }) => {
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
