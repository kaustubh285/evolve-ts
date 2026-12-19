import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  GYM_SKIP_REASON_CHIPS,
  saveSkipReasonsInput,
  skipReasonLabel,
} from "#/lib/zod-schemas/gym";
import {
  acceptTarget,
  canComplete,
  durationMinutes,
  fitsTrackingType,
  formatSet,
  inputsToValues,
  NO_TARGET,
  needsSkipReason,
  resolveItemStatus,
  reviewAnswers,
  summarizeSets,
  targetsFrom,
  valuesToInputs,
} from "./logger";

describe("acceptTarget", () => {
  it("fills empty boxes from the target", () => {
    assert.deepEqual(
      acceptTarget("weight_reps", {}, { weightKg: 20, reps: 12 }),
      { weightKg: 20, reps: 12, distanceM: null, durationSec: null, rpe: null },
    );
  });

  it("keeps what was typed over the target, RPE included", () => {
    assert.deepEqual(
      acceptTarget(
        "weight_reps",
        { reps: 10, rpe: 9 },
        { weightKg: 20, reps: 12 },
      ),
      { weightKg: 20, reps: 10, distanceM: null, durationSec: null, rpe: 9 },
    );
  });

  it("drops values the tracking type has no box for", () => {
    assert.deepEqual(
      acceptTarget("time", { weightKg: 5 }, { durationSec: 60, reps: 3 }),
      {
        weightKg: null,
        reps: null,
        distanceM: null,
        durationSec: 60,
        rpe: null,
      },
    );
  });
});

describe("canComplete", () => {
  it("needs reps for weight + reps, but not a weight", () => {
    assert.equal(canComplete("weight_reps", {}, NO_TARGET), false);
    assert.equal(
      canComplete("weight_reps", { weightKg: 20 }, NO_TARGET),
      false,
    );
    assert.equal(canComplete("weight_reps", { reps: 8 }, NO_TARGET), true);
    assert.equal(canComplete("weight_reps", {}, { reps: 8 }), true);
  });

  it("takes distance or time for distance + time", () => {
    assert.equal(canComplete("distance_time", {}, NO_TARGET), false);
    assert.equal(
      canComplete("distance_time", { distanceM: 500 }, NO_TARGET),
      true,
    );
    assert.equal(canComplete("distance_time", {}, { durationSec: 600 }), true);
  });

  it("needs time for time and reps for reps", () => {
    assert.equal(canComplete("time", { reps: 5 }, NO_TARGET), false);
    assert.equal(canComplete("time", { durationSec: 30 }, NO_TARGET), true);
    assert.equal(canComplete("reps", { rpe: 7 }, NO_TARGET), false);
    assert.equal(canComplete("reps", {}, { reps: 15 }), true);
  });
});

describe("fitsTrackingType", () => {
  it("accepts only the type's own boxes", () => {
    assert.equal(
      fitsTrackingType("weight_reps", { weightKg: 1, reps: 2 }),
      true,
    );
    assert.equal(fitsTrackingType("weight_reps", { distanceM: 100 }), false);
    assert.equal(fitsTrackingType("distance_time", { reps: 3 }), false);
    assert.equal(fitsTrackingType("reps", { reps: 3, weightKg: null }), true);
    assert.equal(fitsTrackingType("time", {}), true);
  });
});

describe("targetsFrom", () => {
  it("turns last time's sets into targets, without RPE", () => {
    assert.deepEqual(
      targetsFrom([{ weightKg: 20, reps: 12, rpe: 8 } as never]),
      [{ weightKg: 20, reps: 12, distanceM: null, durationSec: null }],
    );
  });
});

describe("resolveItemStatus", () => {
  it("planned: done with a finished set, skipped without", () => {
    assert.equal(resolveItemStatus("planned", 2), "done");
    assert.equal(resolveItemStatus("planned", 0), "skipped");
  });

  it("added: stays added with a finished set, skipped without", () => {
    assert.equal(resolveItemStatus("added", 1), "added");
    assert.equal(resolveItemStatus("added", 0), "skipped");
  });

  it("leaves skipped, swapped and done alone", () => {
    assert.equal(resolveItemStatus("skipped", 3), "skipped");
    assert.equal(resolveItemStatus("swapped", 1), "swapped");
    assert.equal(resolveItemStatus("done", 0), "done");
  });
});

describe("needsSkipReason", () => {
  it("asks about skipped items with no reason", () => {
    assert.equal(
      needsSkipReason({ status: "skipped", skipReason: null }),
      true,
    );
  });

  it("not once there's a reason, carry over included", () => {
    assert.equal(
      needsSkipReason({ status: "skipped", skipReason: "pain" }),
      false,
    );
    assert.equal(
      needsSkipReason({ status: "skipped", skipReason: "carry_over" }),
      false,
    );
  });

  it("never for done, added, swapped or planned items", () => {
    for (const status of ["done", "added", "swapped", "planned"] as const)
      assert.equal(needsSkipReason({ status, skipReason: null }), false);
  });

  it("finishing with no checked sets makes an item need one", () => {
    const status = resolveItemStatus("planned", 0);
    assert.equal(needsSkipReason({ status, skipReason: null }), true);
  });
});

describe("reviewAnswers", () => {
  it("keeps picks and carries over the rest", () => {
    assert.deepEqual(reviewAnswers(["a", "b", "c"], { b: "equipment_busy" }), [
      { itemId: "a", reason: "carry_over" },
      { itemId: "b", reason: "equipment_busy" },
      { itemId: "c", reason: "carry_over" },
    ]);
  });

  it("nothing picked (Skip review): all carry over", () => {
    assert.deepEqual(reviewAnswers(["a"], {}), [
      { itemId: "a", reason: "carry_over" },
    ]);
  });
});

describe("skip reasons", () => {
  const id = "0b9c2a4e-5d3f-4a1b-8c7d-6e5f4a3b2c1d";

  it("chips are the five reasons, not carry over", () => {
    assert.deepEqual(
      [...GYM_SKIP_REASON_CHIPS],
      ["equipment_busy", "short_on_time", "pain", "unwell", "other"],
    );
  });

  it("accepts every value, carry over included", () => {
    const ok = saveSkipReasonsInput.safeParse({
      sessionId: id,
      reasons: [
        { itemId: id, reason: "carry_over" },
        { itemId: id, reason: "short_on_time" },
      ],
    });
    assert.equal(ok.success, true);
  });

  it("rejects an unknown reason", () => {
    const bad = saveSkipReasonsInput.safeParse({
      sessionId: id,
      reasons: [{ itemId: id, reason: "lazy" }],
    });
    assert.equal(bad.success, false);
  });

  it("labels", () => {
    assert.equal(skipReasonLabel("equipment_busy"), "Equipment busy");
    assert.equal(skipReasonLabel("carry_over"), "Carry over");
    assert.equal(skipReasonLabel("written by hand"), "written by hand");
  });
});

describe("durationMinutes", () => {
  it("rounds to minutes, at least 1, null without a start", () => {
    const start = new Date("2026-12-16T07:00:00Z");
    assert.equal(durationMinutes(start, new Date("2026-12-16T07:52:40Z")), 53);
    assert.equal(durationMinutes(start, start), 1);
    assert.equal(durationMinutes(null, start), null);
  });
});

describe("formatSet / summarizeSets", () => {
  it("formats each tracking type", () => {
    assert.equal(
      formatSet("weight_reps", { weightKg: 20, reps: 12 }),
      "20 kg × 12",
    );
    assert.equal(
      formatSet("weight_reps", { reps: 8, rpe: 7 }),
      "8 reps · RPE 7",
    );
    assert.equal(
      formatSet("distance_time", { distanceM: 720, durationSec: 585 }),
      "0.72 km · 9:45",
    );
    assert.equal(formatSet("time", { durationSec: 3750 }), "1:02:30");
    assert.equal(formatSet("reps", { reps: 15 }), "15 reps");
  });

  it("summarizes an item's sets", () => {
    assert.equal(
      summarizeSets("weight_reps", [
        { weightKg: 20, reps: 12 },
        { weightKg: 25, reps: 8 },
      ]),
      "2 sets · top 25 kg",
    );
    assert.equal(
      summarizeSets("distance_time", [{ distanceM: 1000, durationSec: 360 }]),
      "1 km · 6:00",
    );
    assert.equal(
      summarizeSets("reps", [{ reps: 10 }, { reps: 12 }]),
      "2 sets · 22 reps",
    );
  });
});

describe("inputsToValues / valuesToInputs", () => {
  it("converts km and min + sec both ways", () => {
    assert.deepEqual(inputsToValues({ km: 0.72, min: 9, sec: 45 }), {
      distanceM: 720,
      durationSec: 585,
    });
    assert.deepEqual(valuesToInputs({ distanceM: 720, durationSec: 585 }), {
      km: 0.72,
      min: 9,
      sec: 45,
    });
  });

  it("leaves empty boxes out, so the target fills them", () => {
    assert.deepEqual(inputsToValues({ reps: 10 }), { reps: 10 });
    assert.deepEqual(inputsToValues({ min: 0, sec: 0 }), {});
    assert.deepEqual(
      acceptTarget("time", inputsToValues({ sec: 30 }), { durationSec: 60 })
        .durationSec,
      30,
    );
  });
});
