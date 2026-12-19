import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { GymTrackingType } from "#/lib/zod-schemas/gym";
import {
  checkDraftDate,
  checkPlan,
  checkRange,
  createWorkoutInput,
  MISSING_WORKOUT_NOTE,
  newExerciseNames,
  planFingerprint,
  updateWorkoutInput,
} from "./coach-plan";

const CURL = "11111111-1111-4111-8111-111111111111";
const ROW = "22222222-2222-4222-8222-222222222222";
const PLANK = "33333333-3333-4333-8333-333333333333";
const PUSHUP = "44444444-4444-4444-8444-444444444444";
const UNKNOWN = "55555555-5555-4555-8555-555555555555";

const library = new Map<string, GymTrackingType>([
  [CURL, "weight_reps"],
  [ROW, "distance_time"],
  [PLANK, "time"],
  [PUSHUP, "reps"],
]);

describe("checkPlan", () => {
  it("accepts targets that fit each tracking type", () => {
    assert.deepEqual(
      checkPlan(
        [
          { exerciseId: CURL, sets: [{ weightKg: 12.5, reps: 10 }] },
          { exerciseId: CURL, sets: [{ reps: 12 }] }, // bodyweight-ish: reps only
          { exerciseId: ROW, sets: [{ distanceM: 2000, durationSec: 480 }] },
          { exerciseId: ROW, sets: [{ durationSec: 600 }] },
          { exerciseId: PLANK, sets: [{ durationSec: 60 }] },
          { exerciseId: PUSHUP, sets: [{ reps: 20 }] },
        ],
        library,
      ),
      [],
    );
  });

  it("rejects exercises that aren't in the library", () => {
    const problems = checkPlan(
      [{ exerciseId: UNKNOWN, sets: [{ reps: 5 }] }],
      library,
    );
    assert.equal(problems.length, 1);
    assert.match(problems[0], /isn't in the library/);
  });

  it("rejects targets the tracking type doesn't have", () => {
    const problems = checkPlan(
      [
        { exerciseId: ROW, sets: [{ weightKg: 20, distanceM: 1000 }] },
        { exerciseId: PLANK, sets: [{ durationSec: 60, reps: 3 }] },
      ],
      library,
    );
    assert.equal(problems.length, 2);
    assert.match(problems[0], /items\[0\]\.sets\[0\]: weightKg doesn't fit/);
    assert.match(problems[1], /items\[1\]\.sets\[0\]: reps doesn't fit/);
  });

  it("rejects sets with no target", () => {
    const problems = checkPlan([{ exerciseId: CURL, sets: [{}] }], library);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /needs a target/);
  });

  it("reports every problem at once", () => {
    const problems = checkPlan(
      [
        { exerciseId: UNKNOWN, sets: [{ reps: 5 }] },
        { exerciseId: PUSHUP, sets: [{ reps: 10 }, { weightKg: 5 }] },
      ],
      library,
    );
    // unknown exercise; weightKg on reps; and that set has no reps
    assert.equal(problems.length, 3);
  });
});

const NOTE = "Slept well and two rest days, so +2.5 kg on curls.";

describe("createWorkoutInput", () => {
  const valid = {
    date: "2026-12-20",
    idempotencyKey: "a1b2c3d4-retry-key",
    note: NOTE,
    items: [{ exerciseId: CURL, note: "+2.5 kg", sets: [{ reps: 10 }] }],
  };

  it("accepts a valid plan", () => {
    assert.ok(createWorkoutInput.safeParse(valid).success);
  });

  it("rejects unknown fields, bad numbers and empty plans", () => {
    const bad = [
      { ...valid, items: [] },
      { ...valid, note: undefined }, // the workout's reasoning is required
      { ...valid, note: "fine" }, // and more than a word or two
      { ...valid, note: "x".repeat(1501) },
      { ...valid, idempotencyKey: "short" },
      { ...valid, date: "20-12-2026" },
      {
        ...valid,
        items: [{ exerciseId: CURL, sets: [{ reps: 10, rpe: 8 }] }],
      },
      { ...valid, items: [{ exerciseId: CURL, sets: [{ reps: -1 }] }] },
      { ...valid, items: [{ exerciseId: CURL, sets: [{ reps: 2.5 }] }] },
      { ...valid, items: [{ exerciseId: "not-a-uuid", sets: [{ reps: 1 }] }] },
      {
        ...valid,
        items: [{ exerciseId: CURL, sets: Array(11).fill({ reps: 5 }) }],
      },
    ];
    for (const input of bad)
      assert.equal(
        createWorkoutInput.safeParse(input).success,
        false,
        JSON.stringify(input),
      );
  });
});

describe("new exercises in a plan", () => {
  const base = {
    date: "2026-12-20",
    idempotencyKey: "a1b2c3d4-retry-key",
    note: NOTE,
  };
  const plank = { name: "Plank", trackingType: "time" } as const;

  it("accepts an item with newExercise instead of exerciseId", () => {
    const parsed = createWorkoutInput.safeParse({
      ...base,
      items: [
        { newExercise: plank, sets: [{ durationSec: 30 }] },
        { exerciseId: CURL, sets: [{ reps: 10 }] },
      ],
    });
    assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
  });

  it("needs exactly one of exerciseId and newExercise", () => {
    for (const item of [
      { sets: [{ reps: 10 }] },
      { exerciseId: CURL, newExercise: plank, sets: [{ reps: 10 }] },
      { newExercise: { name: " ", trackingType: "reps" }, sets: [{ reps: 1 }] },
      {
        newExercise: { name: "Plank", trackingType: "cardio" },
        sets: [{ reps: 1 }],
      },
      { newExercise: { ...plank, extra: 1 }, sets: [{ reps: 1 }] },
    ])
      assert.equal(
        createWorkoutInput.safeParse({ ...base, items: [item] }).success,
        false,
        JSON.stringify(item),
      );
  });

  it("says clearly when an item has both or neither", () => {
    for (const item of [
      { sets: [{ reps: 10 }] },
      { exerciseId: CURL, newExercise: plank, sets: [{ reps: 10 }] },
    ]) {
      const parsed = createWorkoutInput.safeParse({ ...base, items: [item] });
      assert.equal(
        parsed.error?.issues[0]?.message,
        "Give exactly one of exerciseId or newExercise.",
      );
    }
  });

  it("refuses one new name with two tracking types", () => {
    const parsed = createWorkoutInput.safeParse({
      ...base,
      items: [
        { newExercise: plank, sets: [{ durationSec: 30 }] },
        {
          newExercise: { name: "plank", trackingType: "reps" },
          sets: [{ reps: 5 }],
        },
      ],
    });
    assert.equal(parsed.success, false);
    assert.match(
      parsed.error?.issues[0]?.message ?? "",
      /both time and reps\. Use one tracking type/,
    );
    // The same type twice is fine.
    assert.ok(
      createWorkoutInput.safeParse({
        ...base,
        items: [
          { newExercise: plank, sets: [{ durationSec: 30 }] },
          {
            newExercise: { name: "plank", trackingType: "time" },
            sets: [{ durationSec: 20 }],
          },
        ],
      }).success,
    );
  });

  it("allows at most 10 different new exercises per call", () => {
    const item = (name: string) => ({
      newExercise: { name, trackingType: "reps" },
      sets: [{ reps: 10 }],
    });
    const names = (n: number) =>
      Array.from({ length: n }, (_, i) => `Move ${i}`);
    assert.ok(
      createWorkoutInput.safeParse({ ...base, items: names(10).map(item) })
        .success,
    );
    assert.equal(
      createWorkoutInput.safeParse({ ...base, items: names(11).map(item) })
        .success,
      false,
    );
    // The same name twice (any case or spacing) is one new exercise.
    assert.ok(
      createWorkoutInput.safeParse({
        ...base,
        items: [...names(10), "move  0", "MOVE 1"].map(item),
      }).success,
    );
  });

  it("lists each new name once, ignoring case and spacing", () => {
    assert.deepEqual(
      newExerciseNames([
        { newExercise: plank, sets: [{ durationSec: 30 }] },
        {
          newExercise: { name: "plank ", trackingType: "reps" },
          sets: [{ reps: 1 }],
        },
        { exerciseId: CURL, sets: [{ reps: 10 }] },
        {
          newExercise: { name: "Push Up", trackingType: "reps" },
          sets: [{ reps: 8 }],
        },
      ]),
      [plank, { name: "Push Up", trackingType: "reps" }],
    );
  });
});

describe("checkDraftDate", () => {
  const today = "2026-12-19";
  it("allows yesterday to 30 days ahead", () => {
    assert.equal(checkDraftDate("2026-12-18", today), null);
    assert.equal(checkDraftDate(today, today), null);
    assert.equal(checkDraftDate("2027-01-18", today), null);
  });
  it("refuses older dates and dates too far ahead", () => {
    assert.match(
      checkDraftDate("2026-12-17", today) ?? "",
      /yesterday or later/,
    );
    assert.match(checkDraftDate("2027-01-19", today) ?? "", /30 days/);
  });
});

describe("checkRange", () => {
  it("needs from before to, at most 90 days apart", () => {
    assert.match(checkRange("2026-12-31", "2026-01-01") ?? "", /before/);
    assert.equal(checkRange("2026-10-01", "2026-12-30"), null); // 90 days
    assert.match(checkRange("2026-10-01", "2026-12-31") ?? "", /90/);
  });
});

describe("planFingerprint", () => {
  const plan = (reps: number, key = "key-aaaaaaaa") =>
    createWorkoutInput.parse({
      // Keys deliberately out of schema order: parsing puts them in order.
      items: [{ sets: [{ reps }], exerciseId: CURL }],
      idempotencyKey: key,
      date: "2026-12-20",
      note: NOTE,
    });
  it("is the same for the same plan, whatever the key or key order", () => {
    assert.equal(
      planFingerprint(plan(10)),
      planFingerprint(plan(10, "key-bbbbbbbb")),
    );
  });
  it("differs when the plan differs", () => {
    assert.notEqual(planFingerprint(plan(10)), planFingerprint(plan(12)));
    assert.notEqual(
      planFingerprint(plan(10)),
      planFingerprint({ ...plan(10), note: `${NOTE} Changed.` }),
    );
  });
});

describe("updateWorkoutInput", () => {
  const base = {
    sessionId: CURL,
    note: NOTE,
    items: [{ exerciseId: CURL, sets: [{ reps: 5 }] }],
  };
  it("takes null to remove the title, and no title to keep it", () => {
    assert.equal(
      updateWorkoutInput.parse({ ...base, title: null }).title,
      null,
    );
    assert.equal(updateWorkoutInput.parse(base).title, undefined);
  });
  it("needs the workout note again, for the new plan", () => {
    const { note: _note, ...noNote } = base;
    assert.equal(updateWorkoutInput.safeParse(noNote).success, false);
  });
  it("says which note is missing, so a chat with old tool definitions can fix its call", () => {
    const { note: _note, ...noNote } = base;
    const result = updateWorkoutInput.safeParse(noNote);
    assert.deepEqual(
      result.error?.issues.map((i) => [i.path.join("."), i.message]),
      [["note", MISSING_WORKOUT_NOTE]],
    );
    const short = updateWorkoutInput.safeParse({ ...base, note: "fine" });
    assert.match(short.error?.issues[0]?.message ?? "", /whole workout/);
  });
});
