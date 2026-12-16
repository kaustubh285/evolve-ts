import assert from "node:assert/strict";
import { it } from "node:test";
import type { checkIn } from "#/db/schema";
import {
  checkInHasData,
  type DayLike,
  datesBetween,
  dayCount,
  dayStatus,
  isDayFilled,
} from "./day-status";

type CheckInRow = typeof checkIn.$inferSelect;

/** A check-in row with every field empty, as an empty save or ensureCheckIn leaves it. */
function emptyRow(overrides: Partial<CheckInRow> = {}): CheckInRow {
  const at = new Date("2026-12-01T08:00:00Z");
  return {
    id: "00000000-0000-0000-0000-000000000001",
    userId: "u1",
    createdAt: at,
    updatedAt: at,
    deletedAt: null,
    date: "2026-12-01",
    sleepStart: null,
    sleepEnd: null,
    sleepQuality: null,
    meal: null,
    proteinAtBreakfast: null,
    proteinAtLunch: null,
    proteinAtDinner: null,
    waterIntake: null,
    steps: null,
    bodyWeightKg: null,
    notes: null,
    skippedAt: null,
    ...overrides,
  };
}

const day = (overrides: Partial<DayLike> = {}): DayLike => ({
  checkIn: null,
  workouts: [],
  healthEvents: [],
  meals: [],
  medications: [],
  ...overrides,
});

it("a day with nothing at all is empty", () => {
  assert.equal(dayStatus(day()), "empty");
});

it("an empty check-in row doesn't make the day filled", () => {
  // Protein flags saved as false by the form, empty strings: still nothing logged.
  const row = emptyRow({
    proteinAtBreakfast: false,
    proteinAtLunch: false,
    proteinAtDinner: false,
    notes: "",
  });
  assert.equal(isDayFilled(day({ checkIn: row })), false);
  assert.equal(dayStatus(day({ checkIn: row })), "empty");
});

it("one check-in field is enough for a complete day", () => {
  assert.equal(isDayFilled(day({ checkIn: emptyRow({ steps: 0 }) })), true);
  assert.equal(isDayFilled(day({ checkIn: emptyRow({ notes: "x" }) })), true);
});

it("old meal text and protein ticks only count while the UI shows them", () => {
  // After backfill 0001 the old columns stay but are hidden: they don't count.
  const leftover = emptyRow({ meal: "Poha", proteinAtLunch: true });
  assert.equal(isDayFilled(day({ checkIn: leftover })), false);
  // Before it, the server passes the visible text as legacyMeal: that counts.
  assert.equal(
    isDayFilled(day({ checkIn: leftover, legacyMeal: "Poha" })),
    true,
  );
  assert.equal(isDayFilled(day({ legacyMeal: "   " })), false);
});

it("anything logged that day counts, even without a check-in row", () => {
  assert.equal(isDayFilled(day({ workouts: [{}] })), true);
  assert.equal(isDayFilled(day({ healthEvents: [{}] })), true);
  assert.equal(isDayFilled(day({ meals: [{}] })), true);
  assert.equal(isDayFilled(day({ medications: [{}] })), true);
});

it("skipped only when nothing is logged; data wins over the marker", () => {
  const skipped = emptyRow({ skippedAt: new Date() });
  assert.equal(dayStatus(day({ checkIn: skipped })), "skipped");
  assert.equal(dayStatus(day({ checkIn: skipped, meals: [{}] })), "filled");
  assert.equal(
    dayStatus(day({ checkIn: { ...skipped, sleepQuality: 3 } })),
    "filled",
  );
});

it("datesBetween is inclusive and crosses month ends", () => {
  assert.deepEqual(datesBetween("2026-11-29", "2026-12-02"), [
    "2026-11-29",
    "2026-11-30",
    "2026-12-01",
    "2026-12-02",
  ]);
  assert.deepEqual(datesBetween("2026-12-05", "2026-12-05"), ["2026-12-05"]);
  assert.deepEqual(datesBetween("2026-12-06", "2026-12-05"), []);
});

it("checkInHasData reads a save input (decides whether saving un-skips a day)", () => {
  // What saveCheckIn gets from an untouched form: nulls and false protein flags.
  const emptySave = {
    sleepStart: null,
    sleepEnd: null,
    sleepQuality: null,
    meal: null,
    proteinAtBreakfast: false,
    proteinAtLunch: false,
    proteinAtDinner: false,
    steps: null,
    bodyWeightKg: null,
    notes: null,
  };
  assert.equal(checkInHasData(emptySave), false);
  // The form carries the old meal text and ticks along; that isn't new data.
  const carriedOver = { ...emptySave, meal: "Poha", proteinAtLunch: true };
  assert.equal(checkInHasData(carriedOver), false);
  assert.equal(checkInHasData({ ...emptySave, steps: 4200 }), true);
  assert.equal(checkInHasData({ ...emptySave, sleepEnd: new Date() }), true);
});

it("dayCount and datesBetween don't loop forever near year 9999", () => {
  // addDays("9999-12-31", 1) is "+010000-01", which sorts before "9999-…" as a string.
  assert.equal(dayCount("9999-10-31", "9999-12-31"), 62);
  assert.equal(datesBetween("9999-12-30", "9999-12-31").length, 2);
  assert.equal(dayCount("2026-12-01", "2026-12-03"), 3);
  assert.equal(dayCount("2026-12-03", "2026-12-01"), 0);
  assert.equal(dayCount("not-a-date", "2026-12-01"), 0);
});
