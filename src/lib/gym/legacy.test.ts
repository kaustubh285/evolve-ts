import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { describe, it } from "node:test";
import { parseStrongExport, toWorkoutInput } from "#/lib/strong-import";
import { CATALOG_NAMES, catalogEntry } from "./catalog";
import { EXERCISE_MAPPING } from "./exercise-mapping";
import {
  exerciseName,
  groupSetsIntoItems,
  inferTrackingType,
  type LegacySet,
} from "./legacy";

const set = (s: Partial<LegacySet>): LegacySet => ({
  exercise: "Hammer Curl",
  equipment: "Dumbbell",
  weightKg: null,
  reps: null,
  rpe: null,
  distanceM: null,
  durationSec: null,
  ...s,
});

describe("exerciseName", () => {
  it("rebuilds the full Strong name", () => {
    assert.equal(exerciseName("Lat Pulldown", "Cable"), "Lat Pulldown (Cable)");
    assert.equal(
      exerciseName("Triceps Pushdown", "Cable - Straight Bar"),
      "Triceps Pushdown (Cable - Straight Bar)",
    );
    assert.equal(exerciseName("Chest Fly", null), "Chest Fly");
    assert.equal(exerciseName(" Chest Fly ", "  "), "Chest Fly");
  });

  it("round-trips every name through the Strong parser", () => {
    for (const name of Object.keys(EXERCISE_MAPPING)) {
      const text = `W\nMonday, 27 July 2026 at 07:33\n${name}\nSet 1: 10 kg × 10\n`;
      const [w] = parseStrongExport(text).workouts;
      const [e] = w.exercises;
      assert.equal(exerciseName(e.exercise, e.equipment), name);
    }
  });
});

describe("inferTrackingType", () => {
  it("picks the boxes from what was logged", () => {
    assert.equal(
      inferTrackingType([set({ weightKg: 12, reps: 10 })]),
      "weight_reps",
    );
    // Assisted (negative) and bodyweight sets mixed with weighted ones.
    assert.equal(
      inferTrackingType([set({ reps: 8 }), set({ weightKg: -20, reps: 8 })]),
      "weight_reps",
    );
    assert.equal(
      inferTrackingType([set({ distanceM: 800, durationSec: 600 })]),
      "distance_time",
    );
    assert.equal(inferTrackingType([set({ distanceM: 800 })]), "distance_time");
    assert.equal(inferTrackingType([set({ durationSec: 60 })]), "time");
    assert.equal(inferTrackingType([set({ reps: 12 })]), "reps");
    assert.equal(inferTrackingType([]), "reps");
  });
});

describe("groupSetsIntoItems", () => {
  it("groups consecutive sets of the same exercise, in order", () => {
    const items = groupSetsIntoItems([
      set({ exercise: "Running", equipment: "Treadmill", distanceM: 800 }),
      set({ weightKg: 10, reps: 12 }),
      set({ weightKg: 12, reps: 10 }),
      set({ exercise: "Chest Fly", equipment: null, weightKg: 30, reps: 10 }),
      set({ weightKg: 12, reps: 8 }), // same exercise again later → its own item
    ]);
    assert.deepEqual(
      items.map((i) => [i.name, i.sets.length]),
      [
        ["Running (Treadmill)", 1],
        ["Hammer Curl (Dumbbell)", 2],
        ["Chest Fly", 1],
        ["Hammer Curl (Dumbbell)", 1],
      ],
    );
    assert.equal(items[1].sets[1].weightKg, 12);
  });

  it("takes the sets toWorkoutInput produces from a Strong export", () => {
    const text = `Morning
Monday, 27 July 2026 at 07:33
Running (Treadmill)
Set 1: 0.8 km | 10:00
Lat Pulldown (Cable)
Set 1: 25 kg × 12
Set 2: 25 kg × 12
`;
    const [w] = parseStrongExport(text).workouts;
    const items = groupSetsIntoItems(
      toWorkoutInput(w, "UTC").sets as LegacySet[],
    );
    assert.deepEqual(
      items.map((i) => [i.name, inferTrackingType(i.sets), i.sets.length]),
      [
        ["Running (Treadmill)", "distance_time", 1],
        ["Lat Pulldown (Cable)", "weight_reps", 2],
      ],
    );
  });
});

describe("exercise catalog", () => {
  it("has an entry for every mapped name, and nothing else", () => {
    assert.deepEqual(
      [...CATALOG_NAMES].sort(),
      Object.keys(EXERCISE_MAPPING).sort(),
    );
  });

  it("gives every entry instructions and 0 or 2 images that exist", () => {
    for (const name of CATALOG_NAMES) {
      const e = catalogEntry(name);
      assert.ok(e, name);
      assert.ok(e.instructions.length > 0, `${name}: no instructions`);
      assert.ok([0, 2].includes(e.images.length), `${name}: ${e.images}`);
      assert.equal(e.source === "imported", e.externalId !== null, name);
      for (const img of e.images) {
        assert.ok(existsSync(`public${img}`), `missing image ${img}`);
      }
    }
  });

  it("returns null for unknown names (no prototype keys)", () => {
    assert.equal(catalogEntry("Not An Exercise"), null);
    assert.equal(catalogEntry("constructor"), null);
  });
});
