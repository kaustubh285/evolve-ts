import { createServerFn } from "@tanstack/react-start";
import { and, asc, desc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "#/db";
import {
  checkIn,
  healthEvent,
  meal,
  medication,
  transaction,
} from "#/db/schema";
import env from "#/env";
import { todayIso } from "#/lib/dates";
import { checkInHasData, dayCount } from "#/lib/day-status";
import { checkInInput } from "#/lib/zod-schemas/check-in";
import { dayInput, isoDate } from "#/lib/zod-schemas/common";
import { daysInRange, withDayEntries } from "./check-in.db";
import { legacyMeal, legacyPending, withLegacyMedication } from "./legacy.db";
import { authMiddleware } from "./middleware";

/**
 * Everything recorded for one day: the check-in (or null) plus the
 * workouts / transactions / health events / meals / medications that share its date.
 */
export const getCheckIn = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(dayInput)
  .handler(async ({ data: { date }, context: { userId } }) => {
    // The reads don't depend on each other → run them in parallel.
    const [
      checkInRows,
      workouts,
      transactions,
      healthEvents,
      meals,
      medications,
      pending,
    ] = await Promise.all([
      db
        .select()
        .from(checkIn)
        .where(
          and(
            eq(checkIn.userId, userId),
            eq(checkIn.date, date),
            isNull(checkIn.deletedAt),
          ),
        )
        .limit(1),

      // Relational query API (db.query.*): uses the `relations()` from the
      // schema to fetch each workout WITH its sets in one call.
      db.query.workout.findMany({
        where: (w, { and, eq, isNull }) =>
          and(eq(w.userId, userId), eq(w.date, date), isNull(w.deletedAt)),
        orderBy: (w, { asc }) => [asc(w.startedAt), asc(w.createdAt)],
        with: {
          sets: {
            where: (s, { isNull }) => isNull(s.deletedAt),
            orderBy: (s, { asc }) => [asc(s.position)],
          },
        },
      }),

      db
        .select()
        .from(transaction)
        .where(
          and(
            eq(transaction.userId, userId),
            eq(transaction.date, date),
            isNull(transaction.deletedAt),
          ),
        )
        .orderBy(asc(transaction.createdAt)),

      db
        .select()
        .from(healthEvent)
        .where(
          and(
            eq(healthEvent.userId, userId),
            eq(healthEvent.date, date),
            isNull(healthEvent.deletedAt),
          ),
        )
        .orderBy(asc(healthEvent.startedAt), asc(healthEvent.createdAt)),

      // Untimed ones sort last (Postgres puts NULLs last in ascending order).
      db
        .select()
        .from(meal)
        .where(
          and(
            eq(meal.userId, userId),
            eq(meal.date, date),
            isNull(meal.deletedAt),
          ),
        )
        .orderBy(asc(meal.eatenAt), asc(meal.createdAt)),

      db
        .select()
        .from(medication)
        .where(
          and(
            eq(medication.userId, userId),
            eq(medication.date, date),
            isNull(medication.deletedAt),
          ),
        )
        .orderBy(asc(medication.takenAt), asc(medication.createdAt)),

      legacyPending(),
    ]);

    return {
      date,
      // The form shows/enters sleep times in this zone (same on server + browser).
      timeZone: env.APP_TIMEZONE,
      checkIn: checkInRows[0] ?? null,
      // The old food text, shown read-only until the backfill has copied it (legacy.db.ts).
      legacyMeal: legacyMeal(pending, checkInRows[0] ?? null),
      workouts,
      transactions,
      healthEvents: withLegacyMedication(pending, healthEvents),
      meals,
      medications,
    };
  });

export const saveCheckIn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(checkInInput)
  .handler(async ({ data, context }) => {
    const { date, ...fields } = data;
    // Logging something on a skipped day un-skips it for good, so clearing the data
    // later leaves a neutral day, not "Skipped". Saving an empty form keeps the marker.
    const unskip = checkInHasData(fields) ? { skippedAt: null } : {};
    const [row] = await db
      .insert(checkIn)
      .values({ userId: context.userId, date, ...fields })
      .onConflictDoUpdate({
        target: [checkIn.userId, checkIn.date],
        targetWhere: sql`${checkIn.deletedAt} is null`, // must match the partial unique index
        set: { ...fields, ...unskip, updatedAt: new Date() }, // $onUpdate doesn't fire on upserts
      })
      .returning();
    return row;
  });

export const getMultipleCheckIn = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(z.object({ count: z.number().int().min(1).max(366) }))
  .handler(async ({ data: { count }, context: { userId } }) => {
    // Most recent first.
    const checkInRows = await db
      .select()
      .from(checkIn)
      .where(and(eq(checkIn.userId, userId), isNull(checkIn.deletedAt)))
      .limit(count)
      .orderBy(desc(checkIn.date));

    // Plus each day's workouts and health events (linked by date).
    return {
      checkIns: await withDayEntries(userId, checkInRows, {
        dates: checkInRows.map((c) => c.date),
      }),
    };
  });

/**
 * Check-ins between two dates, inclusive. Newest first. Days without one are simply absent.
 * Each comes with that day's workouts and health events (linked by date).
 */
export const getCheckInRange = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(
    z
      .object({ from: isoDate, to: isoDate })
      // ISO strings compare like dates.
      .refine((v) => v.from <= v.to, {
        message: "`from` must be on or before `to`",
      }),
  )
  .handler(async ({ data: { from, to }, context: { userId } }) => {
    const checkIns = await db
      .select()
      .from(checkIn)
      .where(
        and(
          eq(checkIn.userId, userId),
          gte(checkIn.date, from),
          lte(checkIn.date, to),
          isNull(checkIn.deletedAt),
        ),
      )
      .orderBy(desc(checkIn.date));

    return { checkIns: await withDayEntries(userId, checkIns, { from, to }) };
  });

/** Longest range getDays / skipDays accept, in days. */
const MAX_RANGE_DAYS = 62;

const dayRange = z
  .object({ from: isoDate, to: isoDate })
  .refine((v) => v.from <= v.to, {
    message: "`from` must be on or before `to`",
  })
  .refine((v) => dayCount(v.from, v.to) <= MAX_RANGE_DAYS, {
    message: `At most ${MAX_RANGE_DAYS} days at a time`,
  });

/**
 * Every day between two dates, inclusive, newest first, including days with nothing
 * logged (unlike getCheckInRange). Each has its check-in (or null), entries and status.
 */
export const getDays = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(dayRange)
  .handler(async ({ data: { from, to }, context: { userId } }) => ({
    days: await daysInRange(userId, from, to),
  }));

/**
 * Marks past days as skipped in one action. Only days with nothing logged are marked;
 * days that already have data are left alone. Today and future days can't be skipped.
 */
export const skipDays = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(dayRange)
  .handler(async ({ data: { from, to }, context: { userId } }) => {
    if (to >= todayIso(env.APP_TIMEZONE)) {
      throw new Error("Only past days can be skipped");
    }
    const days = await daysInRange(userId, from, to);
    const toSkip = days.filter((d) => d.status !== "filled").map((d) => d.date);
    if (toSkip.length > 0) {
      const now = new Date();
      await db
        .insert(checkIn)
        .values(toSkip.map((date) => ({ userId, date, skippedAt: now })))
        .onConflictDoUpdate({
          target: [checkIn.userId, checkIn.date],
          targetWhere: sql`${checkIn.deletedAt} is null`, // must match the partial unique index
          set: { skippedAt: now, updatedAt: now }, // $onUpdate doesn't fire on upserts
          // The statuses above were read a moment ago. If a save filled the row since,
          // leave it alone. (Same rule as checkInHasData, checked at write time.)
          // Known gap: a meal, medication, workout or health event saved in that same
          // moment isn't checked here, so such a day could still get the marker.
          setWhere: sql`${checkIn.sleepStart} is null
            and ${checkIn.sleepEnd} is null
            and ${checkIn.sleepQuality} is null
            and ${checkIn.waterIntake} is null
            and ${checkIn.steps} is null
            and ${checkIn.bodyWeightKg} is null
            and coalesce(${checkIn.notes}, '') = ''`,
        });
    }
    return { skipped: toSkip.length, kept: days.length - toSkip.length };
  });

/** Clears the skipped marker from one day. */
export const unskipDay = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(dayInput)
  .handler(async ({ data: { date }, context: { userId } }) => {
    await db
      .update(checkIn)
      .set({ skippedAt: null })
      .where(
        and(
          eq(checkIn.userId, userId),
          eq(checkIn.date, date),
          isNull(checkIn.deletedAt),
        ),
      );
    return { ok: true };
  });
