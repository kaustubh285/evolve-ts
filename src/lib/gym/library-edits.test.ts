import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { GymTrackingType } from "#/lib/zod-schemas/gym";
import {
  deleteRefusal,
  type LibraryExercise,
  planRename,
} from "./library-edits";

const library: LibraryExercise[] = [
  { id: "typo", name: "Chin up ((Assisted))", trackingType: "weight_reps" },
  { id: "fixed", name: "Chin Up (Assisted)", trackingType: "weight_reps" },
  { id: "pushup", name: "Pushup", trackingType: "reps" },
  { id: "plank", name: "Plank", trackingType: "time" },
  { id: "bench", name: "Bench Press (Barbell)", trackingType: "weight_reps" },
];
const catalog = new Map<string, GymTrackingType>([
  ["chin up (assisted)", "weight_reps"],
  ["bench press (barbell)", "weight_reps"],
  ["push up", "reps"],
  ["plank (weighted)", "weight_reps"],
]);
const inCatalog = (name: string) => catalog.get(name.toLowerCase()) ?? null;
const rename = (id: string, name: string) =>
  planRename(library, id, name, inCatalog);

describe("planRename", () => {
  it("renames to a free name, tidying spaces", () => {
    assert.deepEqual(rename("pushup", "  Push   Up "), {
      kind: "rename",
      name: "Push Up",
    });
  });

  it("only changes the case when that's all that differs", () => {
    assert.deepEqual(rename("pushup", "pushup"), {
      kind: "rename",
      name: "pushup",
    });
  });

  it("merges into an exercise that already has the name (case and spacing ignored)", () => {
    const plan = rename("typo", "chin up  (assisted)");
    assert.equal(plan.kind, "merge");
    assert.equal(plan.kind === "merge" && plan.into.id, "fixed");
  });

  it("renames to a catalog name not in the library only with its tracking type", () => {
    // The library's catalog fill-in would set the catalog's type under logged sets.
    assert.deepEqual(rename("pushup", "Push Up"), {
      kind: "rename",
      name: "Push Up",
    });
    const plan = rename("plank", "Plank (Weighted)");
    assert.equal(plan.kind, "refused");
    assert.match(plan.kind === "refused" ? plan.message : "", /catalog/);
  });

  it("refuses a merge across tracking types", () => {
    const plan = rename("pushup", "Plank");
    assert.equal(plan.kind, "refused");
    assert.match(
      plan.kind === "refused" ? plan.message : "",
      /tracked the same way/,
    );
  });

  it("refuses catalog exercises, which the library would add back", () => {
    const plan = rename("bench", "Bench Press");
    assert.equal(plan.kind, "refused");
    assert.match(
      plan.kind === "refused" ? plan.message : "",
      /exercise-mapping/,
    );
  });

  it("refuses empty, too long, unchanged and unknown", () => {
    for (const [id, name] of [
      ["pushup", "   "],
      ["pushup", "x".repeat(101)],
      ["pushup", "Pushup"],
      ["nope", "Anything"],
    ])
      assert.equal(rename(id, name).kind, "refused", `${id} → ${name}`);
  });
});

describe("deleteRefusal", () => {
  it("allows an exercise no workout uses", () => {
    assert.equal(deleteRefusal("Pushup", 0, inCatalog), null);
  });
  it("refuses one that workouts use, and says what to do instead", () => {
    assert.match(deleteRefusal("Pushup", 1, inCatalog) ?? "", /1 workout,/);
    assert.match(
      deleteRefusal("Pushup", 3, inCatalog) ?? "",
      /3 workouts.*merge/,
    );
  });
  it("refuses catalog exercises", () => {
    assert.match(
      deleteRefusal("Bench Press (Barbell)", 0, inCatalog) ?? "",
      /exercise-mapping/,
    );
  });
});
