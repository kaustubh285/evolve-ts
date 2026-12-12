// Server-only DB helpers for check-ins. Only import from inside handlers —
// top-level code in a *.functions.ts file ships #/db to the browser (see workout.db.ts).
//
// How a check-in links to workouts and health events: by DATE, no foreign keys.
//  - workout.date      = the day it happened (Strong import: the day it started)
//  - healthEvent.date  = the day it STARTED (saveHealthEvent derives it from startedAt)
//  - meal.date / medication.date = the calendar day eaten / taken (after midnight = next day)
// So a check-in and these entries "belong together" when user + date match,
// and any of them can exist without the others.

import { sql } from "drizzle-orm";
import { db, type Tx } from "#/db";
import { checkIn } from "#/db/schema";
import { legacyMeal, legacyPending, withLegacyMedication } from "./legacy.db";

type CheckInRow = typeof checkIn.$inferSelect;

/**
 * Makes sure the day has a check-in (an empty one if not), so a day where only food or
 * medication was logged still shows in the check-in list and counts in the week's stats:
 * those list check-in rows, and attach meals / medications to them by date.
 */
export async function ensureCheckIn(
  exec: typeof db | Tx,
  userId: string,
  date: string,
) {
  await exec
    .insert(checkIn)
    .values({ userId, date })
    .onConflictDoNothing({
      target: [checkIn.userId, checkIn.date],
      where: sql`${checkIn.deletedAt} is null`, // must match the partial unique index
    });
}

/** Pick dates by a range or an explicit list. */
type DateFilter = { from: string; to: string } | { dates: string[] };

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

  const byDate = <T extends { date: string }>(rows: T[]) => {
    const map = new Map<string, T[]>();
    for (const row of rows)
      map.set(row.date, [...(map.get(row.date) ?? []), row]);
    return map;
  };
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
