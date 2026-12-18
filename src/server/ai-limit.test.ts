import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { AiLimitError, resetAiCalls, takeAiCall } from "./ai-limit";

describe("takeAiCall", () => {
  beforeEach(resetAiCalls);

  it("allows 30 calls in 10 minutes, then refuses", () => {
    const now = 1_000_000_000;
    for (let i = 0; i < 30; i++) takeAiCall("u1", now + i);
    assert.throws(() => takeAiCall("u1", now + 31), AiLimitError);
    // Another user isn't affected.
    assert.doesNotThrow(() => takeAiCall("u2", now + 31));
  });

  it("the 10-minute window slides", () => {
    const now = 1_000_000_000;
    for (let i = 0; i < 30; i++) takeAiCall("u1", now);
    assert.doesNotThrow(() => takeAiCall("u1", now + 10 * 60_000));
  });

  it("caps a day at 200", () => {
    // 20 every 11 minutes stays under the short limit.
    let t = 1_000_000_000;
    for (let i = 0; i < 200; i++) {
      if (i % 20 === 0) t += 11 * 60_000;
      takeAiCall("u1", t);
    }
    assert.throws(() => takeAiCall("u1", t + 11 * 60_000), AiLimitError);
  });
});
