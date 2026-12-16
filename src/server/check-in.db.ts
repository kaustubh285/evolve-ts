// Server-only DB helpers for check-ins. Only import from inside handlers —
// top-level code in a *.functions.ts file ships #/db to the browser (see workout.db.ts).
//
// How a check-in links to workouts and health events: by DATE, no foreign keys.
//  - workout.date      = the day it happened (Strong import: the day it started)
//  - healthEvent.date  = the day it STARTED (saveHealthEvent derives it from startedAt)
//  - meal.date / medication.date = the calendar day eaten / taken (after midnight = next day)
// So a check-in and these entries "belong together" when user + date match,
// and any of them can exist without the others.

import { and, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { db, type Tx } from "#/db";
import { checkIn } from "#/db/schema";
import { datesBetween, dayStatus } from "#/lib/day-status";
import { legacyMeal, legacyPending, withLegacyMedication } from "./legacy.db";

type CheckInRow = typeof checkIn.$inferSelect;

/**
 * Makes sure the day has a check-in (an empty one if not), so a day where only food or
 * medication was logged still shows in the check-in list and counts in the week's stats:
 * those list check-in rows, and attach meals / medications to them by date.
 *
 * Callers are logging something on `date`, so this also clears a skipped marker: the day
 * stays un-skipped even if that entry is deleted later. (Workouts and health events don't
 * come through here, so deleting the only workout on a once-skipped day shows "Skipped" again.)
 */
export async function ensureCheckIn(
  exec: typeof db | Tx,
  userId: string,
  date: string,
) {
  await exec
    .insert(checkIn)
    .values({ userId, date })
    .onConflictDoUpdate({
      target: [checkIn.userId, checkIn.date],
      targetWhere: sql`${checkIn.deletedAt} is null`, // must match the partial unique index
      set: { skippedAt: null },
      setWhere: sql`${checkIn.skippedAt} is not null`, // only write when there's a marker to clear
    });
}

/** Pick dates by a range or an explicit list. */
type DateFilter = { from: string; to: string } | { dates: string[] };

/** Rows grouped by their `date`. */
function byDate<T extends { date: string }>(rows: T[]) {
  const map = new Map<string, T[]>();
  for (const row of rows)
    map.set(row.date, [...(map.get(row.date) ?? []), row]);
  return map;
}

/** Workouts (with sets), health events, meals and medications on the given dates, for one user. */
async function entriesOn(userId: string, filter: DateFilter) {
  if ("dates" in filter && filter.dates.length === 0) {
    return { workouts: [], healthEvents: [], meals: [], medications: [] };
  }

  const [workouts, healthEvents, meals, medications] = await Promise.all([
    db.query.workout.findMany({
      where: (w, { and, eq, gte, lte, inArray, isNull }) =>
        and(
          eq(w.userId, userId),
          "dates" in filter
            ? inArray(w.date, filter.dates)
            : and(gte(w.date, filter.from), lte(w.date, filter.to)),
          isNull(w.deletedAt),
        ),
      orderBy: (w, { asc }) => [asc(w.startedAt), asc(w.createdAt)],
      with: {
        sets: {
          where: (s, { isNull }) => isNull(s.deletedAt),
          orderBy: (s, { asc }) => [asc(s.position)],
        },
      },
    }),
    db.query.healthEvent.findMany({
      where: (h, { and, eq, gte, lte, inArray, isNull }) =>
        and(
          eq(h.userId, userId),
          "dates" in filter
            ? inArray(h.date, filter.dates)
            : and(gte(h.date, filter.from), lte(h.date, filter.to)),
          isNull(h.deletedAt),
        ),
      orderBy: (h, { asc }) => [asc(h.startedAt), asc(h.createdAt)],
    }),
    // Untimed ones sort last (Postgres puts NULLs last in ascending order).
    db.query.meal.findMany({
      where: (m, { and, eq, gte, lte, inArray, isNull }) =>
        and(
          eq(m.userId, userId),
          "dates" in filter
            ? inArray(m.date, filter.dates)
            : and(gte(m.date, filter.from), lte(m.date, filter.to)),
          isNull(m.deletedAt),
        ),
      orderBy: (m, { asc }) => [asc(m.eatenAt), asc(m.createdAt)],
    }),
    db.query.medication.findMany({
      where: (m, { and, eq, gte, lte, inArray, isNull }) =>
        and(
          eq(m.userId, userId),
          "dates" in filter
            ? inArray(m.date, filter.dates)
            : and(gte(m.date, filter.from), lte(m.date, filter.to)),
          isNull(m.deletedAt),
        ),
      orderBy: (m, { asc }) => [asc(m.takenAt), asc(m.createdAt)],
    }),
  ]);
  return { workouts, healthEvents, meals, medications };
}

/**
 * Attach each check-in's same-day workouts, health events, meals and medications.
 * Two queries for the whole list (not one per check-in), then grouped by date.
 */
export async function withDayEntries(
  userId: string,
  checkIns: CheckInRow[],
  filter: DateFilter,
) {
  const [{ workouts, healthEvents, meals, medications }, pending] =
    await Promise.all([entriesOn(userId, filter), legacyPending()]);

  const workoutsByDate = byDate(workouts);
  const healthByDate = byDate(withLegacyMedication(pending, healthEvents));
  const mealsByDate = byDate(meals);
  const medicationsByDate = byDate(medications);

  return checkIns.map((c) => ({
    ...c,
    legacyMeal: legacyMeal(pending, c),
    workouts: workoutsByDate.get(c.date) ?? [],
    healthEvents: healthByDate.get(c.date) ?? [],
    meals: mealsByDate.get(c.date) ?? [],
    medications: medicationsByDate.get(c.date) ?? [],
  }));
}

/**
 * One entry per calendar day from `from` to `to` (newest first), whether or not the day
 * has a check-in row: the row (or null), that day's other entries, and its D-Sol status.
 * Days with nothing logged are still listed, so the UI can show them neutrally.
 */
export async function daysInRange(userId: string, from: string, to: string) {
  const [checkIns, { workouts, healthEvents, meals, medications }, pending] =
    await Promise.all([
      db
        .select()
        .from(checkIn)
        .where(
          and(
            eq(checkIn.userId, userId),
            gte(checkIn.date, from),
            lte(checkIn.date, to),
            isNull(checkIn.deletedAt),
          ),
        ),
      entriesOn(userId, { from, to }),
      legacyPending(),
    ]);

  const checkInByDate = new Map(checkIns.map((c) => [c.date, c]));
  const workoutsByDate = byDate(workouts);
  const healthByDate = byDate(withLegacyMedication(pending, healthEvents));
  const mealsByDate = byDate(meals);
  const medicationsByDate = byDate(medications);

  return datesBetween(from, to)
    .reverse()
    .map((date) => {
      const row = checkInByDate.get(date) ?? null;
      const day = {
        date,
        checkIn: row,
        legacyMeal: row ? legacyMeal(pending, row) : null,
        workouts: workoutsByDate.get(date) ?? [],
        healthEvents: healthByDate.get(date) ?? [],
        meals: mealsByDate.get(date) ?? [],
        medications: medicationsByDate.get(date) ?? [],
      };
      return { ...day, status: dayStatus(day) };
    });
}

export type Day = Awaited<ReturnType<typeof daysInRange>>[number];
