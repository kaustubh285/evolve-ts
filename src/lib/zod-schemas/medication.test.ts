import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolvedQuickEntry } from "#/lib/quick-entry";
import { medicationInput, medicationName } from "./medication";

describe("medicationName", () => {
  it("lowercases, trims and collapses spaces", () => {
    assert.equal(medicationName("Ibuprofen"), "ibuprofen");
    assert.equal(medicationName("  IBUPROFEN  "), "ibuprofen");
    assert.equal(medicationName("Vitamin   D3"), "vitamin d3");
  });

  it("leaves typos alone (out of scope)", () => {
    assert.equal(medicationName("Ibuprofin"), "ibuprofin");
  });
});

describe("saving a medication normalizes the name", () => {
  it("from the form", () => {
    const m = medicationInput.parse({
      date: "2026-12-19",
      takenAt: null,
      name: " Ibuprofen ",
      dose: "400 MG",
      notes: null,
    });
    assert.equal(m.name, "ibuprofen");
    assert.equal(m.dose, "400 MG"); // dose stays as typed
  });

  it("from quick entry", () => {
    const m = resolvedQuickEntry.parse({
      kind: "medication",
      date: "2026-12-19",
      name: "Cetirizine",
      dose: "10mg",
    });
    assert.equal(m.kind === "medication" && m.name, "cetirizine");
  });

  it("still requires a name", () => {
    assert.equal(
      medicationInput.safeParse({
        date: "2026-12-19",
        takenAt: null,
        name: "   ",
        dose: null,
        notes: null,
      }).success,
      false,
    );
  });
});
