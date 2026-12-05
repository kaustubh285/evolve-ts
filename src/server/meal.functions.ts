import { createServerFn } from "@tanstack/react-start";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { db } from "#/db";
import { meal } from "#/db/schema";
import env from "#/env";
import { dateInZone } from "#/lib/dates";
import { idInput } from "#/lib/zod-schemas/common";
import { mealInput } from "#/lib/zod-schemas/meal";
import { authMiddleware } from "./middleware";

/** Create (no id) or update (with id) one meal. */
export const saveMeal = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(mealInput)
  .handler(async ({ data, context: { userId } }) => {
    const { id, ...rest } = data;
    // A meal belongs to the calendar day it was eaten (after midnight = the next day).
    // Derived from eatenAt here so the client can't get it wrong; no time → the picked date.
    const fields = {
      ...rest,
      date: rest.eatenAt
        ? dateInZone(rest.eatenAt, env.APP_TIMEZONE)
        : rest.date,
    };

    if (!id) {
      const [created] = await db
        .insert(meal)
        .values({ ...fields, userId })
        .returning();
      return created;
    }

    const [updated] = await db
      .update(meal)
      .set(fields) // updatedAt is bumped by $onUpdate here (plain update)
      .where(
        and(eq(meal.id, id), eq(meal.userId, userId), isNull(meal.deletedAt)),
      )
      .returning();
    if (!updated) throw new Error("Meal not found");
    return updated;
  });

/** Soft delete: sets deletedAt, so every read (which filters deletedAt IS NULL) stops seeing it. */
export const deleteMeal = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(idInput)
  .handler(async ({ data: { id }, context: { userId } }) => {
    const [deleted] = await db
      .update(meal)
      .set({ deletedAt: new Date() })
      .where(
        and(eq(meal.id, id), eq(meal.userId, userId), isNull(meal.deletedAt)),
      )
      .returning({ id: meal.id });
    if (!deleted) throw new Error("Meal not found");
    return deleted;
  });

/** Undo a delete (the "Undo" in the toast after deleting a meal). */
export const restoreMeal = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(idInput)
  .handler(async ({ data: { id }, context: { userId } }) => {
    const [restored] = await db
      .update(meal)
      .set({ deletedAt: null })
      .where(
        and(
          eq(meal.id, id),
          eq(meal.userId, userId),
          isNotNull(meal.deletedAt),
        ),
      )
      .returning();
    if (!restored) throw new Error("Meal not found");
    return restored;
  });
