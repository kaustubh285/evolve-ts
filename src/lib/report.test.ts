import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  averageClock,
  buildReport,
  describeSets,
  type ReportDay,
  type ReportOptions,
  type ReportWorkout,
  reportFileName,
  weekStart,
} from "./report";
import { REPORT_MAX_DAYS, reportInput } from "./zod-schemas/report";

const TZ = "Europe/London"; // December: same as UTC

const opts = (over: Partial<ReportOptions> = {}): ReportOptions => ({
  from: "2026-12-14",
  to: "2026-12-20",
  timeZone: TZ,
  includeHealth: false,
  includeMeals: false,
  generatedAt: new Date("2026-12-20T12:00:00Z"),
  ...over,
});

const day = (date: string, over: Partial<ReportDay> = {}): ReportDay => ({
  date,
  status: "empty",
  checkIn: null,
  meals: [],
  medications: [],
  healthEvents: [],
  workouts: [],
  ...over,
});

const checkIn = (over: Partial<NonNullable<ReportDay["checkIn"]>> = {}) => ({
  sleepStart: null,
  sleepEnd: null,
  sleepQuality: null,
  steps: null,
  bodyWeightKg: null,
  ...over,
});

const at = (iso: string) => new Date(iso);
const done = (
  weightKg: number | null,
  reps: number,
  rpe: number | null = null,
) => ({
  weightKg,
  reps,
  distanceM: null,
  durationSec: null,
  rpe,
  completedAt: at("2026-12-15T08:00:00Z"),
});

const workout = (over: Partial<ReportWorkout> = {}): ReportWorkout => ({
  status: "submitted",
  title: "Pull",
  durationMin: 50,
  quality: 4,
  items: [],
  ...over,
});

describe("weekStart", () => {
  it("is the Monday of the week", () => {
    assert.equal(weekStart("2026-12-14"), "2026-12-14"); // Monday
    assert.equal(weekStart("2026-12-19"), "2026-12-14"); // Saturday
    assert.equal(weekStart("2026-12-20"), "2026-12-14"); // Sunday
    assert.equal(weekStart("2026-12-21"), "2026-12-21");
  });
});

describe("describeSets", () => {
  it("lifts: sets×reps @ weight, identical runs grouped", () => {
    assert.equal(
      describeSets("weight_reps", [done(25, 12), done(25, 12), done(25, 12)]),
      "3×12 @ 25 kg",
    );
    assert.equal(
      describeSets("weight_reps", [done(25, 12), done(25, 12), done(27.5, 8)]),
      "2×12 @ 25 kg, 1×8 @ 27.5 kg",
    );
  });

  it("tells 5 reps from 12 at the same weight", () => {
    assert.notEqual(
      describeSets("weight_reps", [done(25, 5)]),
      describeSets("weight_reps", [done(25, 12)]),
    );
  });

  it("bodyweight and reps-only exercises have no weight", () => {
    assert.equal(
      describeSets("weight_reps", [done(null, 10), done(null, 10)]),
      "2×10",
    );
    assert.equal(
      describeSets("reps", [done(null, 15), done(null, 12)]),
      "1×15, 1×12",
    );
  });

  it("RPE: the average over sets that have one", () => {
    assert.equal(
      describeSets("weight_reps", [
        done(20, 10, 7),
        done(20, 10),
        done(20, 10, 8),
      ]),
      "3×10 @ 20 kg · RPE 7.5",
    );
  });

  it("cardio: the totals, plus RPE", () => {
    const row = {
      weightKg: null,
      reps: null,
      distanceM: 720,
      durationSec: 585,
      rpe: 6,
    };
    assert.equal(
      describeSets("distance_time", [row]),
      "0.72 km · 9:45 · RPE 6",
    );
  });
});

describe("averageClock", () => {
  it("averages bedtimes across midnight", () => {
    assert.equal(averageClock(["23:30", "00:30"], 12), "00:00");
    assert.equal(averageClock(["22:00", "23:00"], 12), "22:30");
  });

  it("wake-ups without a shift", () => {
    assert.equal(averageClock(["07:00", "08:00"], 0), "07:30");
  });

  it("null with nothing logged", () => {
    assert.equal(averageClock([], 12), null);
  });
});

describe("buildReport", () => {
  it("an empty range: zeros and nulls, not errors", () => {
    const r = buildReport([], opts());
    assert.equal(r.coverage.days, 7);
    assert.equal(r.sleep.nightsLogged, 0);
    assert.equal(r.sleep.avgHours, null);
    assert.equal(r.food.avgProteinScore0to3, null);
    assert.equal(r.workouts.sessions, 0);
    assert.equal(r.workouts.avgMinutes, null);
    assert.deepEqual(r.weeks, []);
  });

  it("coverage counts filled, skipped and empty days", () => {
    const r = buildReport(
      [
        day("2026-12-14", { status: "filled" }),
        day("2026-12-15", { status: "skipped" }),
        day("2026-12-16"),
      ],
      opts(),
    );
    assert.deepEqual(r.coverage, {
      days: 7,
      filled: 1,
      markedSkipped: 1,
      nothingLogged: 1,
    });
  });

  it("sleep: only nights with both times count, bedtime across midnight", () => {
    const r = buildReport(
      [
        day("2026-12-15", {
          checkIn: checkIn({
            sleepStart: at("2026-12-14T23:30:00Z"),
            sleepEnd: at("2026-12-15T07:30:00Z"),
            sleepQuality: 4,
          }),
        }),
        day("2026-12-16", {
          checkIn: checkIn({
            sleepStart: at("2026-12-16T00:30:00Z"),
            sleepEnd: at("2026-12-16T06:30:00Z"),
            sleepQuality: 2,
          }),
        }),
        // No wake-up: not a night, but its quality still counts.
        day("2026-12-17", {
          checkIn: checkIn({
            sleepStart: at("2026-12-16T23:00:00Z"),
            sleepQuality: 3,
          }),
        }),
      ],
      opts(),
    );
    assert.equal(r.sleep.nightsLogged, 2);
    assert.equal(r.sleep.avgHours, 7);
    assert.equal(r.sleep.minHours, 6);
    assert.equal(r.sleep.maxHours, 8);
    assert.equal(r.sleep.avgQuality1to5, 3);
    assert.equal(r.sleep.avgBedtime, "00:00");
    assert.equal(r.sleep.avgWakeTime, "07:00");
  });

  it("food: protein averaged over days with meals; descriptions only when asked", () => {
    const days = [
      day("2026-12-14", {
        meals: [
          { slot: "breakfast", description: "eggs", hasProtein: true },
          { slot: "lunch", description: "salad", hasProtein: false },
          { slot: "snack", description: "nuts", hasProtein: true },
        ],
      }),
      day("2026-12-15", {
        meals: [
          { slot: "lunch", description: "dal", hasProtein: true },
          { slot: "dinner", description: "paneer", hasProtein: true },
        ],
      }),
      day("2026-12-16"), // nothing logged: not a zero
    ];
    const r = buildReport(days, opts());
    assert.equal(r.food.daysWithMeals, 2);
    assert.equal(r.food.mealsLogged, 5);
    assert.deepEqual(r.food.mealsBySlot, {
      breakfast: 1,
      lunch: 2,
      dinner: 1,
      snack: 1,
    });
    assert.equal(r.food.avgProteinScore0to3, 1.5); // 1 (snacks don't count) and 2
    assert.deepEqual(r.food.daysWithProteinAt, {
      breakfast: 1,
      lunch: 1,
      dinner: 1,
    });
    assert.equal(r.food.whatIAte, null);

    const withMeals = buildReport(days, opts({ includeMeals: true }));
    assert.deepEqual(withMeals.food.whatIAte?.[1], {
      date: "2026-12-15",
      meals: [
        { slot: "lunch", description: "dal", hasProtein: true },
        { slot: "dinner", description: "paneer", hasProtein: true },
      ],
    });
  });

  it("body: steps and weight over days logged, first and last in date order", () => {
    const r = buildReport(
      [
        day("2026-12-16", {
          checkIn: checkIn({ bodyWeightKg: 72.4, steps: 9000 }),
        }),
        day("2026-12-14", {
          checkIn: checkIn({ bodyWeightKg: 73, steps: 4001 }),
        }),
        day("2026-12-15", { checkIn: checkIn() }),
      ],
      opts(),
    );
    assert.deepEqual(r.body.steps, {
      daysLogged: 2,
      avg: 6501,
      min: 4001,
      max: 9000,
    });
    assert.deepEqual(r.body.weightKg.first, { date: "2026-12-14", kg: 73 });
    assert.deepEqual(r.body.weightKg.last, { date: "2026-12-16", kg: 72.4 });
  });

  it("workouts: finished only, skips by reason, per exercise first and last", () => {
    const curl = {
      name: "Bicep Curl (Dumbbell)",
      trackingType: "weight_reps" as const,
    };
    const press = {
      name: "Leg Press (Machine)",
      trackingType: "weight_reps" as const,
    };
    const r = buildReport(
      [
        day("2026-12-14", {
          workouts: [
            workout({
              items: [
                {
                  status: "done",
                  skipReason: null,
                  exercise: curl,
                  sets: [done(10, 12, 7), done(12, 10, 8)],
                },
                {
                  status: "skipped",
                  skipReason: "equipment_busy",
                  exercise: press,
                  sets: [],
                },
              ],
            }),
          ],
        }),
        day("2026-12-16", {
          workouts: [
            workout({
              durationMin: 40,
              items: [
                {
                  status: "done",
                  skipReason: null,
                  exercise: curl,
                  sets: [done(14, 8, 9)],
                },
                {
                  status: "skipped",
                  skipReason: null,
                  exercise: press,
                  sets: [],
                },
              ],
            }),
            // Not finished: left out.
            workout({ status: "in_progress", items: [] }),
          ],
        }),
      ],
      opts(),
    );
    assert.equal(r.workouts.sessions, 2);
    assert.equal(r.workouts.totalMinutes, 90);
    assert.equal(r.workouts.avgMinutes, 45);
    assert.deepEqual(r.workouts.skippedExercises, {
      count: 2,
      byReason: { equipment_busy: 1, none: 1 },
    });
    assert.deepEqual(r.workouts.exercises, [
      {
        exercise: "Bicep Curl (Dumbbell)",
        sessions: 2,
        avgRpe: 8,
        firstTime: {
          date: "2026-12-14",
          sets: "1×12 @ 10 kg, 1×10 @ 12 kg · RPE 7.5",
        },
        lastTime: { date: "2026-12-16", sets: "1×8 @ 14 kg · RPE 9" },
      },
    ]);
    assert.deepEqual(r.workouts.list[0].skipped, [
      { exercise: "Leg Press (Machine)", reason: "equipment_busy" },
    ]);
    assert.equal(r.weeks[0].workouts, 2);
  });

  it("health: null unless asked; never notes", () => {
    const days = [
      day("2026-12-15", {
        healthEvents: [
          {
            type: "migraine",
            severity: 6,
            startedAt: at("2026-12-15T10:00:00Z"),
            endedAt: at("2026-12-15T13:30:00Z"),
          },
        ],
        medications: [
          // Older entries, saved as typed: one medication.
          { name: "Cetirizine", dose: "10mg" },
          { name: " CETIRIZINE ", dose: "10mg" },
        ],
      }),
    ];
    assert.equal(buildReport(days, opts()).health, null);

    const h = buildReport(days, opts({ includeHealth: true })).health;
    assert.deepEqual(h, {
      eventsByType: { migraine: 1 },
      events: [
        { date: "2026-12-15", type: "migraine", severity1to10: 6, hours: 3.5 },
      ],
      medication: [
        { name: "cetirizine", doses: 2, days: 1, amounts: ["10mg"] },
      ],
    });
    assert.ok(!JSON.stringify(h).includes("notes"));
  });

  it("weeks: Monday to Sunday, partial weeks at the edges", () => {
    const r = buildReport(
      [
        day("2026-12-13", { checkIn: checkIn({ steps: 1000 }) }), // a Sunday
        day("2026-12-14", { checkIn: checkIn({ steps: 3000 }) }),
        day("2026-12-15", { checkIn: checkIn({ steps: 5000 }) }),
      ],
      opts({ from: "2026-12-13" }),
    );
    assert.deepEqual(
      r.weeks.map((w) => [w.weekStart, w.days, w.avgSteps]),
      [
        ["2026-12-07", 1, 1000],
        ["2026-12-14", 2, 4000],
      ],
    );
  });

  it("the header says what's in it", () => {
    const r = buildReport([], opts({ includeMeals: true }));
    assert.equal(r.evolveReport, 1);
    assert.equal(r.generatedAt, "2026-12-20T12:00:00.000Z");
    assert.deepEqual(r.included, { whatIAte: true, health: false });
  });
});

describe("reportInput", () => {
  it("defaults the opt-in parts to off", () => {
    const r = reportInput.parse({ from: "2026-12-01", to: "2026-12-19" });
    assert.equal(r.includeHealth, false);
    assert.equal(r.includeMeals, false);
  });

  it("rejects a start after the end", () => {
    assert.equal(
      reportInput.safeParse({ from: "2026-12-20", to: "2026-12-19" }).success,
      false,
    );
  });

  it(`allows ${REPORT_MAX_DAYS} days, not one more`, () => {
    assert.equal(
      reportInput.safeParse({ from: "2025-12-19", to: "2026-12-19" }).success,
      true, // 366 days
    );
    assert.equal(
      reportInput.safeParse({ from: "2025-12-18", to: "2026-12-19" }).success,
      false,
    );
  });
});

describe("reportFileName", () => {
  it("names the range", () => {
    assert.equal(
      reportFileName("2026-11-20", "2026-12-19"),
      "evolve-report-2026-11-20-to-2026-12-19.json",
    );
  });
});
