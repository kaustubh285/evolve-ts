import { createServerFn } from "@tanstack/react-start";
import { type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "#/db";
import { checkIn } from "#/db/schema";
import { resolvedQuickEntry } from "#/lib/quick-entry";
import { authMiddleware } from "./middleware";
import { parseQuickEntry } from "./quick-entry.ai";

/**
 * Quick entry, step 1: what would this sentence change? Saves nothing —
 * the user confirms each returned entry, which then goes to applyQuickEntry.
 */
export const previewQuickEntry = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ text: z.string().trim().min(1).max(1000) }))
  .handler(({ data }) => parseQuickEntry(data.text));

/**
 * Quick entry, step 2: save one confirmed entry into that day's check-in.
 * Only touches the fields the entry is about; meal lines and notes are appended,
 * so logging lunch never wipes breakfast.
 */
export const applyQuickEntry = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(resolvedQuickEntry)
  .handler(async ({ data, context: { userId } }) => {
    type Fields = Omit<typeof checkIn.$inferInsert, "userId" | "date">;
    const proteinField = {
      breakfast: "proteinAtBreakfast",
      lunch: "proteinAtLunch",
      dinner: "proteinAtDinner",
      snack: null, // no protein column for snacks
    } as const;
    // Existing text + newline + new line ("" counts as empty, so no leading newline).
    const append = (
      column: typeof checkIn.meal | typeof checkIn.notes,
      line: string,
    ): SQL =>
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
      case "meal": {
        const protein = proteinField[data.slot];
        const flag =
          protein && data.protein !== undefined
            ? { [protein]: data.protein }
            : {};
        insert = { meal: data.line, ...flag };
        update = { meal: append(checkIn.meal, data.line), ...flag };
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
    const [row] = await db
      .insert(checkIn)
      .values({ userId, date: data.date, ...insert })
      .onConflictDoUpdate({
        target: [checkIn.userId, checkIn.date],
        targetWhere: sql`${checkIn.deletedAt} is null`, // must match the partial unique index
        set: { ...update, updatedAt: new Date() }, // $onUpdate doesn't fire on upserts
      })
      .returning();
    return row;
  });
