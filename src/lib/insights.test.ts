import assert from "node:assert/strict";
import { it } from "node:test";
import { proteinBySlot, proteinScore } from "./insights";

it("protein score: one per breakfast / lunch / dinner with a protein meal", () => {
  const meals = [
    { slot: "breakfast" as const, hasProtein: true },
    { slot: "lunch" as const, hasProtein: false },
    { slot: "lunch" as const, hasProtein: true }, // one is enough for the slot
    { slot: "snack" as const, hasProtein: true }, // snacks don't count
    { slot: "dinner" as const, hasProtein: null }, // not said ≠ protein
  ];
  assert.deepEqual(proteinBySlot(meals), {
    breakfast: true,
    lunch: true,
    dinner: false,
  });
  assert.equal(proteinScore(meals), 2);
  assert.equal(proteinScore([]), 0);
});
