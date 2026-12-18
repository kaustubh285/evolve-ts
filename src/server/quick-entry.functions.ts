import { createServerFn } from "@tanstack/react-start";
import { type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "#/db";
import { checkIn, meal, medication } from "#/db/schema";
import env from "#/env";
import { dateInZone } from "#/lib/dates";
import { resolvedQuickEntry } from "#/lib/quick-entry";
import { isoDate } from "#/lib/zod-schemas/common";
import { takeAiCall } from "./ai-limit";
import { ensureCheckIn } from "./check-in.db";
import { authMiddleware } from "./middleware";
import { parseQuickEntry } from "./quick-entry.ai";

/**
 * Quick entry, step 1: what would this sentence change? Saves nothing —
 * the user confirms each returned entry, which then goes to applyQuickEntry.
 */
export const previewQuickEntry = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      text: z.string().trim().min(1).max(1000),
      // The day being logged, when the spotlight was opened from a past day's page.
      date: isoDate.optional(),
    }),
  )
  .handler(({ data, context: { userId } }) => {
    takeAiCall(userId);
    return parseQuickEntry(data.text, {
      defaultDate: data.date,
      observability: { feature: "quick-entry-parse", distinctId: userId },
    });
  });

/**
 * Quick entry, step 2: save one confirmed entry.
 * A meal / medication becomes a new row in its table. Everything else goes into that day's check-in,
 * touching only the fields the entry is about (notes are appended, not replaced).
 */
export const applyQuickEntry = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(resolvedQuickEntry)
  .handler(async ({ data, context: { userId } }) => {
    if (data.kind === "meal") {
      const { kind, eatenAt, ...rest } = data;
      // Same rule as saveMeal: the calendar day it was eaten, when there's a time.
      const date = eatenAt ? dateInZone(eatenAt, env.APP_TIMEZONE) : data.date;
      return db.transaction(async (tx) => {
        const [row] = await tx
          .insert(meal)
          .values({ ...rest, userId, eatenAt, date })
          .returning();
        await ensureCheckIn(tx, userId, date);
        return row;
      });
    }

    if (data.kind === "medication") {
      const { kind, takenAt, ...rest } = data;
      // Same rule as saveMedication: the calendar day it was taken, when there's a time.
      const date = takenAt ? dateInZone(takenAt, env.APP_TIMEZONE) : data.date;
      return db.transaction(async (tx) => {
        const [row] = await tx
          .insert(medication)
          .values({ ...rest, userId, takenAt, date })
          .returning();
        await ensureCheckIn(tx, userId, date);
        return row;
      });
    }

    type Fields = Omit<typeof checkIn.$inferInsert, "userId" | "date">;
    // Existing text + newline + new line ("" counts as empty, so no leading newline).
    const append = (column: typeof checkIn.notes, line: string): SQL =>
      sql`concat_ws(${"\n"}::text, nullif(${column}, ''), ${line}::text)`;

    // `insert` = the values when the day has no check-in yet.
    // `update` = the same change applied to an existing one.
    let insert: Fields;
    let update: { [K in keyof Fields]?: Fields[K] | SQL };
    switch (data.kind) {
      case "sleep": {
        const { sleepStart, sleepEnd, sleepQuality } = data;
        insert = { sleepStart, sleepEnd, sleepQuality };
        update = insert;
        break;
      }
      case "steps":
        insert = { steps: data.steps };
        update = insert;
        break;
      case "weight":
        insert = { bodyWeightKg: data.bodyWeightKg };
        update = insert;
        break;
      default: // "note"
        insert = { notes: data.text };
        update = { notes: append(checkIn.notes, data.text) };
    }

    // Undefined keys are skipped by Drizzle, so untouched fields keep their values.
    // Every branch logs something, so it also clears a skipped marker (like saveCheckIn).
    const [row] = await db
      .insert(checkIn)
      .values({ userId, date: data.date, ...insert })
      .onConflictDoUpdate({
        target: [checkIn.userId, checkIn.date],
        targetWhere: sql`${checkIn.deletedAt} is null`, // must match the partial unique index
        set: { ...update, skippedAt: null, updatedAt: new Date() }, // $onUpdate doesn't fire on upserts
      })
      .returning();
    return row;
  });
