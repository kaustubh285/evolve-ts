// Evolve's report (R1): a date range's sleep, food, body, workouts and (opt-in) health,
// as plain JSON that I share with a Claude chat by hand. Not an MCP tool, on purpose
// (see the plan's R1 section).
//
// Pure: a list of days in, the report out. No DB, no React, so the tests and, later,
// Nova use it as is. Totals and summaries, not raw rows, so the file stays small. The
// opt-in parts (what I ate, health) are null unless asked for. Free-text notes (check-in,
// health event, medication) are never included.

import { addDays, timeInZone } from "#/lib/dates";
import { type DayStatus, dayCount } from "#/lib/day-status";
import { type SetValues, summarizeSets } from "#/lib/gym/logger";
import { PROTEIN_SLOTS, proteinBySlot, proteinScore } from "#/lib/insights";
import type {
  GymItemStatus,
  GymSessionStatus,
  GymTrackingType,
} from "#/lib/zod-schemas/gym";
import type { HealthEventType } from "#/lib/zod-schemas/health-event";
import { MEAL_SLOTS, type MealSlot } from "#/lib/zod-schemas/meal";
import { medicationName } from "#/lib/zod-schemas/medication";

/** Bumped when a field changes meaning, so an old file can be told apart. */
export const REPORT_VERSION = 1;

// ── Input: one entry per day (what server/check-in.db.ts daysInRange returns) ──

type ReportSet = Partial<SetValues> & { completedAt: Date | null };

export type ReportWorkout = {
  status: GymSessionStatus;
  title: string | null;
  durationMin: number | null;
  quality: number | null;
  items: {
    status: GymItemStatus;
    skipReason: string | null;
    exercise: { name: string; trackingType: GymTrackingType };
    sets: ReportSet[];
  }[];
};

export type ReportDay = {
  date: string;
  status: DayStatus;
  checkIn: {
    sleepStart: Date | null;
    sleepEnd: Date | null;
    sleepQuality: number | null;
    steps: number | null;
    bodyWeightKg: number | null;
  } | null;
  meals: { slot: MealSlot; description: string; hasProtein: boolean | null }[];
  medications: { name: string; dose: string | null }[];
  healthEvents: {
    type: HealthEventType;
    severity: number | null;
    startedAt: Date | null;
    endedAt: Date | null;
  }[];
  workouts: ReportWorkout[];
};

export type ReportOptions = {
  from: string;
  to: string;
  /** Clock times (bedtime, wake-up) are shown in this zone. */
  timeZone: string;
  includeHealth: boolean;
  includeMeals: boolean;
  generatedAt: Date;
};

// ── Small helpers ────────────────────────────────────────────────────────────

const round1 = (n: number) => Math.round(n * 10) / 10;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : null);
const mean1 = (xs: number[]) => {
  const m = mean(xs);
  return m == null ? null : round1(m);
};
const min = (xs: number[]) => (xs.length ? Math.min(...xs) : null);
const max = (xs: number[]) => (xs.length ? Math.max(...xs) : null);
const pad = (n: number) => String(n).padStart(2, "0");

/** Hours between two timestamps, one decimal. */
const hoursBetween = (start: Date, end: Date) =>
  round1((end.getTime() - start.getTime()) / 3_600_000);

/** Counts of each value, keys in first-seen order. */
function countBy<T extends string>(xs: T[]): Partial<Record<T, number>> {
  const out: Partial<Record<T, number>> = {};
  for (const x of xs) out[x] = (out[x] ?? 0) + 1;
  return out;
}

/** The Monday of the week `date` falls in (weeks start on Monday). */
export function weekStart(date: string): string {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(date, -((day + 6) % 7));
}

/**
 * The average of clock times ("HH:MM"), across midnight. Times before `dayStartsAt`
 * (an hour) count as the next day, so bedtimes of 23:30 and 00:30 average to 00:00,
 * not 12:00. Bedtimes use 12 (noon); wake-ups use 0 (no shift).
 */
export function averageClock(times: string[], dayStartsAt: number) {
  if (!times.length) return null;
  const minutes = times.map((t) => {
    const [h, m] = t.split(":").map(Number);
    const mins = h * 60 + m;
    return mins < dayStartsAt * 60 ? mins + 24 * 60 : mins;
  });
  const avg = Math.round(sum(minutes) / minutes.length) % (24 * 60);
  return `${pad(Math.floor(avg / 60))}:${pad(avg % 60)}`;
}

/** Sleep hours for a day's check-in, or null without both bedtime and wake-up. */
function nightHours(day: ReportDay) {
  const c = day.checkIn;
  return c?.sleepStart && c.sleepEnd
    ? hoursBetween(c.sleepStart, c.sleepEnd)
    : null;
}

/** Only finished workouts count: not drafts (a plan) or ones still in progress. */
const finishedWorkouts = (day: ReportDay) =>
  day.workouts.filter((w) => w.status === "submitted");

const finishedSets = (sets: ReportSet[]) => sets.filter((s) => s.completedAt);

/** The average RPE over sets where it was logged, one decimal; null if none. */
const avgRpe = (sets: Partial<SetValues>[]) =>
  mean1(sets.flatMap((s) => (s.rpe != null ? [s.rpe] : [])));

/**
 * One exercise's finished sets, for the report: reps and effort included, unlike
 * D-Terra's own card line (lib/gym/logger.ts summarizeSets: "3 sets · top 25 kg"), which
 * stays as it is.
 *
 * Lifting and reps: runs of the same set are grouped, "sets×reps @ weight":
 * "3×12 @ 25 kg", "2×12 @ 25 kg, 1×8 @ 27.5 kg", "3×15" (bodyweight). Cardio and time:
 * the totals ("0.72 km · 9:45"). Then " · RPE 7.5" when any set has one (the average).
 */
export function describeSets(
  type: GymTrackingType,
  sets: Partial<SetValues>[],
): string {
  let line: string;
  if (type === "weight_reps" || type === "reps") {
    const groups: { n: number; reps: number | null; kg: number | null }[] = [];
    for (const set of sets) {
      const reps = set.reps ?? null;
      const kg = type === "weight_reps" ? (set.weightKg ?? null) : null;
      const last = groups.at(-1);
      if (last && last.reps === reps && last.kg === kg) last.n++;
      else groups.push({ n: 1, reps, kg });
    }
    line = groups
      .map((g) => {
        const count =
          g.reps != null
            ? `${g.n}×${g.reps}`
            : `${g.n} ${g.n === 1 ? "set" : "sets"}`;
        return g.kg != null ? `${count} @ ${g.kg} kg` : count;
      })
      .join(", ");
  } else line = summarizeSets(type, sets);
  const rpe = avgRpe(sets);
  return rpe == null ? line : `${line} · RPE ${rpe}`;
}

// ── Sections ─────────────────────────────────────────────────────────────────

function sleepSection(days: ReportDay[], timeZone: string) {
  const nights = days.flatMap((d) => {
    const c = d.checkIn;
    return c?.sleepStart && c.sleepEnd
      ? [{ start: c.sleepStart, end: c.sleepEnd }]
      : [];
  });
  const hours = nights.map((n) => hoursBetween(n.start, n.end));
  const quality = days.flatMap((d) =>
    d.checkIn?.sleepQuality != null ? [d.checkIn.sleepQuality] : [],
  );
  return {
    nightsLogged: nights.length,
    avgHours: mean1(hours),
    minHours: min(hours),
    maxHours: max(hours),
    avgQuality1to5: mean1(quality),
    avgBedtime: averageClock(
      nights.map((n) => timeInZone(n.start, timeZone)),
      12,
    ),
    avgWakeTime: averageClock(
      nights.map((n) => timeInZone(n.end, timeZone)),
      0,
    ),
  };
}

function foodSection(days: ReportDay[], includeMeals: boolean) {
  const mealDays = days.filter((d) => d.meals.length > 0);
  const meals = mealDays.flatMap((d) => d.meals);
  const bySlot = Object.fromEntries(
    MEAL_SLOTS.map((slot) => [
      slot,
      meals.filter((m) => m.slot === slot).length,
    ]),
  ) as Record<MealSlot, number>;
  const proteinDays = Object.fromEntries(
    PROTEIN_SLOTS.map((slot) => [
      slot,
      mealDays.filter((d) => proteinBySlot(d.meals)[slot]).length,
    ]),
  ) as Record<(typeof PROTEIN_SLOTS)[number], number>;
  return {
    daysWithMeals: mealDays.length,
    mealsLogged: meals.length,
    mealsBySlot: bySlot,
    // Over days with meals logged: a day with nothing logged isn't a day without protein.
    avgProteinScore0to3: mean1(mealDays.map((d) => proteinScore(d.meals))),
    daysWithProteinAt: proteinDays,
    whatIAte: includeMeals
      ? mealDays.map((d) => ({
          date: d.date,
          meals: d.meals.map((m) => ({
            slot: m.slot,
            description: m.description,
            hasProtein: m.hasProtein,
          })),
        }))
      : null,
  };
}

function bodySection(days: ReportDay[]) {
  const steps = days.flatMap((d) =>
    d.checkIn?.steps != null ? [d.checkIn.steps] : [],
  );
  const weights = days.flatMap((d) =>
    d.checkIn?.bodyWeightKg != null
      ? [{ date: d.date, kg: d.checkIn.bodyWeightKg }]
      : [],
  );
  const kgs = weights.map((w) => w.kg);
  const avgSteps = mean(steps);
  return {
    steps: {
      daysLogged: steps.length,
      avg: avgSteps == null ? null : Math.round(avgSteps),
      min: min(steps),
      max: max(steps),
    },
    weightKg: {
      daysLogged: weights.length,
      first: weights[0] ?? null,
      last: weights.at(-1) ?? null,
      min: min(kgs),
      max: max(kgs),
    },
  };
}

function workoutsSection(days: ReportDay[]) {
  const sessions = days.flatMap((d) =>
    finishedWorkouts(d).map((w) => ({ date: d.date, ...w })),
  );
  const minutes = sessions.flatMap((s) =>
    s.durationMin != null ? [s.durationMin] : [],
  );
  const items = sessions.flatMap((s) => s.items);
  const skipped = items.filter((i) => i.status === "skipped");

  // Per exercise: how often it got done, and the first and last time's sets.
  const byExercise = new Map<
    string,
    {
      sessions: number;
      first: { date: string; sets: string };
      last: { date: string; sets: string };
      sets: ReportSet[];
    }
  >();
  for (const s of sessions)
    for (const i of s.items) {
      const sets = finishedSets(i.sets);
      if (!sets.length) continue;
      const line = {
        date: s.date,
        sets: describeSets(i.exercise.trackingType, sets),
      };
      const seen = byExercise.get(i.exercise.name);
      if (seen) {
        seen.sessions++;
        seen.last = line;
        seen.sets.push(...sets);
      } else
        byExercise.set(i.exercise.name, {
          sessions: 1,
          first: line,
          last: line,
          sets: [...sets],
        });
    }

  return {
    sessions: sessions.length,
    totalMinutes: sum(minutes),
    avgMinutes: minutes.length
      ? Math.round(sum(minutes) / minutes.length)
      : null,
    skippedExercises: {
      count: skipped.length,
      // "none": skipped before reasons were asked (T5).
      byReason: countBy(skipped.map((i) => i.skipReason ?? "none")),
    },
    // Most done first.
    exercises: [...byExercise.entries()]
      .map(([exercise, e]) => ({
        exercise,
        sessions: e.sessions,
        // Over every finished set in the range.
        avgRpe: avgRpe(e.sets),
        firstTime: e.first,
        lastTime: e.last,
      }))
      .sort((a, b) => b.sessions - a.sessions),
    list: sessions.map((s) => ({
      date: s.date,
      title: s.title,
      minutes: s.durationMin,
      quality1to5: s.quality,
      done: s.items.flatMap((i) => {
        const sets = finishedSets(i.sets);
        return sets.length
          ? [
              {
                exercise: i.exercise.name,
                sets: describeSets(i.exercise.trackingType, sets),
              },
            ]
          : [];
      }),
      skipped: s.items
        .filter((i) => i.status === "skipped")
        .map((i) => ({ exercise: i.exercise.name, reason: i.skipReason })),
      swappedOut: s.items
        .filter((i) => i.status === "swapped")
        .map((i) => i.exercise.name),
    })),
  };
}

function healthSection(days: ReportDay[]) {
  const events = days.flatMap((d) =>
    d.healthEvents.map((e) => ({
      date: d.date,
      type: e.type,
      severity1to10: e.severity,
      hours:
        e.startedAt && e.endedAt ? hoursBetween(e.startedAt, e.endedAt) : null,
    })),
  );
  const doses = new Map<
    string,
    { doses: number; days: Set<string>; amounts: Set<string> }
  >();
  for (const d of days)
    for (const m of d.medications) {
      // Same rule new entries are saved with, so older "Ibuprofen" and "ibuprofen" are one.
      const name = medicationName(m.name);
      const seen = doses.get(name) ?? {
        doses: 0,
        days: new Set<string>(),
        amounts: new Set<string>(),
      };
      seen.doses++;
      seen.days.add(d.date);
      if (m.dose?.trim()) seen.amounts.add(m.dose.trim());
      doses.set(name, seen);
    }
  return {
    eventsByType: countBy(events.map((e) => e.type)),
    events,
    medication: [...doses.entries()].map(([name, m]) => ({
      name,
      doses: m.doses,
      days: m.days.size,
      amounts: [...m.amounts],
    })),
  };
}

/** One row per week (Monday start; the first and last can be partial). */
function weeksSection(days: ReportDay[]) {
  const weeks = new Map<string, ReportDay[]>();
  for (const d of days) {
    const w = weekStart(d.date);
    weeks.set(w, [...(weeks.get(w) ?? []), d]);
  }
  return [...weeks.entries()].map(([start, ds]) => {
    const hours = ds.flatMap((d) => {
      const h = nightHours(d);
      return h == null ? [] : [h];
    });
    const steps = ds.flatMap((d) =>
      d.checkIn?.steps != null ? [d.checkIn.steps] : [],
    );
    const mealDays = ds.filter((d) => d.meals.length > 0);
    const avgSteps = mean(steps);
    return {
      weekStart: start,
      days: ds.length,
      sleepNights: hours.length,
      avgSleepHours: mean1(hours),
      avgSteps: avgSteps == null ? null : Math.round(avgSteps),
      workouts: sum(ds.map((d) => finishedWorkouts(d).length)),
      mealsLogged: sum(ds.map((d) => d.meals.length)),
      avgProteinScore0to3: mean1(mealDays.map((d) => proteinScore(d.meals))),
    };
  });
}

// ── The report ───────────────────────────────────────────────────────────────

/** The report for `days` (any order; each date once), as plain JSON-ready data. */
export function buildReport(input: ReportDay[], opts: ReportOptions) {
  const days = [...input].sort((a, b) => a.date.localeCompare(b.date));
  const status = countBy(days.map((d) => d.status));
  return {
    evolveReport: REPORT_VERSION,
    from: opts.from,
    to: opts.to,
    generatedAt: opts.generatedAt.toISOString(),
    timeZone: opts.timeZone,
    included: { whatIAte: opts.includeMeals, health: opts.includeHealth },
    // For whoever reads this file (Claude, usually): what the numbers mean.
    readme: [
      "Dates are calendar days in timeZone. Sleep on a date is the night that ended that morning.",
      "Averages only count days where that thing was logged. A day with nothing logged is missing data, not a zero (see coverage).",
      "Protein score: how many of breakfast, lunch and dinner had protein (0 to 3), over days with meals logged.",
      "Workouts: finished ones only. Lifting sets read sets×reps @ weight (3×12 @ 25 kg means 3 sets of 12 reps at 25 kg); runs of identical sets are grouped. Cardio shows totals. RPE (effort, 1 to 10) is the average over sets where it was logged. Weights in kg, distances in km, times as m:ss. workouts.list has every workout, so progress per exercise can be read across it. Skip reason carry_over means not answered: plan it again soon, not a failure. none means skipped before reasons were asked.",
      "whatIAte and health are null when they were left out of this export.",
    ],
    coverage: {
      days: dayCount(opts.from, opts.to),
      filled: status.filled ?? 0,
      markedSkipped: status.skipped ?? 0,
      nothingLogged: status.empty ?? 0,
    },
    sleep: sleepSection(days, opts.timeZone),
    food: foodSection(days, opts.includeMeals),
    body: bodySection(days),
    workouts: workoutsSection(days),
    health: opts.includeHealth ? healthSection(days) : null,
    weeks: weeksSection(days),
  };
}

export type Report = ReturnType<typeof buildReport>;

/** "evolve-report-2026-11-20-to-2026-12-19.json" */
export const reportFileName = (from: string, to: string) =>
  `evolve-report-${from}-to-${to}.json`;
