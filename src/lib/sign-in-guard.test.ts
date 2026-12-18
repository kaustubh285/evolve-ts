import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  ALERT_AT,
  ALERT_EVERY_MS,
  LOCK_MS,
  lockedUntil,
  MAX_FAILURES,
  recordFailure,
  recordSuccess,
  resetSignInGuard,
  WINDOW_MS,
} from "./sign-in-guard";

const T = 1_000_000_000;

describe("sign-in guard", () => {
  beforeEach(resetSignInGuard);

  it("warns once at ALERT_AT failures, locks at MAX_FAILURES", () => {
    const results = Array.from({ length: MAX_FAILURES }, (_, i) =>
      recordFailure("Me@Example.test", T + i),
    );
    assert.equal(results[ALERT_AT - 1], "warn");
    assert.equal(results.filter((r) => r === "warn").length, 1);
    assert.equal(results.at(-1), "locked");
    // Same email, any case or spacing.
    assert.equal(
      lockedUntil(" me@example.test", T + MAX_FAILURES),
      T + MAX_FAILURES - 1 + LOCK_MS,
    );
    assert.equal(lockedUntil("other@example.test", T), null);
  });

  it("the lock ends after LOCK_MS", () => {
    for (let i = 0; i < MAX_FAILURES; i++) recordFailure("me@example.test", T);
    assert.notEqual(lockedUntil("me@example.test", T + LOCK_MS - 1), null);
    assert.equal(lockedUntil("me@example.test", T + LOCK_MS), null);
  });

  it("failures older than the window don't count", () => {
    for (let i = 0; i < MAX_FAILURES - 1; i++)
      recordFailure("me@example.test", T);
    assert.equal(recordFailure("me@example.test", T + WINDOW_MS), null);
    assert.equal(lockedUntil("me@example.test", T + WINDOW_MS), null);
  });

  it("alerts at most once per ALERT_EVERY_MS while someone keeps guessing", () => {
    const alerts: string[] = [];
    // Guess all day: lock, wait out the lock, guess again.
    for (let t = T; t < T + 24 * 60 * 60_000; t += LOCK_MS) {
      for (let i = 0; i < MAX_FAILURES; i++) {
        const r = recordFailure("me@example.test", t + i);
        if (r) alerts.push(r);
      }
    }
    const perDay = (24 * 60 * 60_000) / ALERT_EVERY_MS;
    assert.equal(alerts.filter((a) => a === "locked").length, perDay);
    assert.equal(alerts.filter((a) => a === "warn").length, perDay);
  });

  it("a correct password clears the count", () => {
    for (let i = 0; i < MAX_FAILURES - 1; i++)
      recordFailure("me@example.test", T);
    recordSuccess("me@example.test");
    assert.equal(recordFailure("me@example.test", T), null);
  });
});
