import { createServerFn } from "@tanstack/react-start";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { db } from "#/db";
import { medication } from "#/db/schema";
import env from "#/env";
import { dateInZone } from "#/lib/dates";
import { idInput } from "#/lib/zod-schemas/common";
import { medicationInput } from "#/lib/zod-schemas/medication";
import { ensureCheckIn } from "./check-in.db";
import { authMiddleware } from "./middleware";

/** Create (no id) or update (with id) one dose. */
export const saveMedication = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(medicationInput)
  .handler(async ({ data, context: { userId } }) => {
    const { id, ...rest } = data;
    // Belongs to the calendar day it was taken; no time → the picked date.
    const fields = {
      ...rest,
      date: rest.takenAt
        ? dateInZone(rest.takenAt, env.APP_TIMEZONE)
        : rest.date,
    };

    // With the day's check-in (see ensureCheckIn), also when an edit moves it to another day.
    return db.transaction(async (tx) => {
      if (!id) {
        const [created] = await tx
          .insert(medication)
          .values({ ...fields, userId })
          .returning();
        await ensureCheckIn(tx, userId, fields.date);
        return created;
      }

      const [updated] = await tx
        .update(medication)
        .set(fields) // updatedAt is bumped by $onUpdate here (plain update)
        .where(
          and(
            eq(medication.id, id),
            eq(medication.userId, userId),
            isNull(medication.deletedAt),
          ),
        )
        .returning();
      if (!updated) throw new Error("Medication not found");
      await ensureCheckIn(tx, userId, fields.date);
      return updated;
    });
  });

/** Soft delete: sets deletedAt, so every read (which filters deletedAt IS NULL) stops seeing it. */
export const deleteMedication = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(idInput)
  .handler(async ({ data: { id }, context: { userId } }) => {
    const [deleted] = await db
      .update(medication)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(medication.id, id),
          eq(medication.userId, userId),
          isNull(medication.deletedAt),
        ),
      )
      .returning({ id: medication.id });
    if (!deleted) throw new Error("Medication not found");
    return deleted;
  });

/** Undo a delete (the "Undo" in the toast after deleting a dose). */
export const restoreMedication = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(idInput)
  .handler(async ({ data: { id }, context: { userId } }) => {
    const [restored] = await db
      .update(medication)
      .set({ deletedAt: null })
      .where(
        and(
          eq(medication.id, id),
          eq(medication.userId, userId),
          isNotNull(medication.deletedAt),
        ),
      )
      .returning();
    if (!restored) throw new Error("Medication not found");
    return restored;
  });
