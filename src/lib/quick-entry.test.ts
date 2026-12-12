import assert from "node:assert/strict";
import { it } from "node:test";
import { resolveQuickEntry } from "./quick-entry";

const london = {
  now: new Date("2026-12-01T07:00:00Z"),
  timeZone: "Europe/London",
};

it("sleep: 23:00 bedtime is the night before, wake-up is today", () => {
  const [s] = resolveQuickEntry(
    [{ kind: "sleep", bedTime: "23:00", wakeTime: "06:15" }],
    london,
  );
  assert.equal(s.kind, "sleep");
  if (s.kind !== "sleep") return;
  assert.equal(s.date, "2026-12-01");
  assert.equal(s.sleepStart?.toISOString(), "2026-11-30T23:00:00.000Z");
  assert.equal(s.sleepEnd?.toISOString(), "2026-12-01T06:15:00.000Z");
});

it("sleep: 00:30 bedtime is after midnight, so the wake-up day", () => {
  const [s] = resolveQuickEntry([{ kind: "sleep", bedTime: "00:30" }], london);
  if (s.kind !== "sleep") assert.fail();
  assert.equal(s.sleepStart?.toISOString(), "2026-12-01T00:30:00.000Z");
  assert.equal(s.sleepEnd, undefined);
});

it("sleep: wall-clock times use the app timezone (BST in summer)", () => {
  const [s] = resolveQuickEntry(
    [{ kind: "sleep", date: "2026-07-01", bedTime: "23:00" }],
    london,
  );
  if (s.kind !== "sleep") assert.fail();
  assert.equal(s.sleepStart?.toISOString(), "2026-06-30T22:00:00.000Z");
});

it("today comes from `now` in the app timezone, not UTC", () => {
  // 23:30 UTC on 30 Nov is already 1 Dec in India.
  const [n] = resolveQuickEntry([{ kind: "note", text: "hi" }], {
    now: new Date("2026-11-30T23:30:00Z"),
    timeZone: "Asia/Kolkata",
  });
  assert.equal(n.date, "2026-12-01");
});

it("meal: no time said → no eatenAt (never invented)", () => {
  const [m] = resolveQuickEntry(
    [
      {
        kind: "meal",
        slot: "lunch",
        text: "vadapav, sandwich",
        protein: false,
      },
    ],
    london,
  );
  assert.deepEqual(m, {
    kind: "meal",
    date: "2026-12-01",
    slot: "lunch",
    eatenAt: undefined,
    description: "vadapav, sandwich",
    hasProtein: false,
  });
});

it("meal: a said time becomes eatenAt on that day, in the app timezone", () => {
  const [m] = resolveQuickEntry(
    [{ kind: "meal", slot: "snack", time: "15:00", text: "chips" }],
    { ...london, now: new Date("2026-07-01T18:00:00Z") }, // BST
  );
  if (m.kind !== "meal") assert.fail();
  assert.equal(m.date, "2026-07-01");
  assert.equal(m.eatenAt?.toISOString(), "2026-07-01T14:00:00.000Z");
});

it("defaultDate: logging from a past day's page lands on that day", () => {
  const [m] = resolveQuickEntry(
    [{ kind: "meal", slot: "dinner", text: "dal chawal" }],
    { ...london, defaultDate: "2026-11-28" },
  );
  assert.equal(m.date, "2026-11-28");
  // …but a day the user named still wins.
  const [n] = resolveQuickEntry(
    [{ kind: "note", date: "2026-11-27", text: "x" }],
    { ...london, defaultDate: "2026-11-28" },
  );
  assert.equal(n.date, "2026-11-27");
});

it("weight: kg goes to bodyWeightKg on that day", () => {
  const [w] = resolveQuickEntry([{ kind: "weight", kg: 72.4 }], london);
  assert.deepEqual(w, {
    kind: "weight",
    date: "2026-12-01",
    bodyWeightKg: 72.4,
  });
});

it("medication: name, dose and a said time", () => {
  const [m] = resolveQuickEntry(
    [{ kind: "medication", name: "Cetirizine", dose: "10mg", time: "21:00" }],
    london,
  );
  if (m.kind !== "medication") assert.fail();
  assert.equal(m.date, "2026-12-01");
  assert.equal(m.name, "Cetirizine");
  assert.equal(m.dose, "10mg");
  assert.equal(m.takenAt?.toISOString(), "2026-12-01T21:00:00.000Z");
});
