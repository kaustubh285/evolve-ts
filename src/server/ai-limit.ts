// Per-user cap on AI calls, so a stolen session (or a stuck client retrying) can't run
// up the Anthropic bill. In memory, like the auth rate limits: one container, and a
// restart only resets the counts. The real backstop is the monthly spend limit set in
// the Anthropic console.

const LIMITS = [
  { windowMs: 10 * 60_000, max: 30 }, // a busy evening of logging is ~10
  { windowMs: 24 * 60 * 60_000, max: 200 },
];

const calls = new Map<string, number[]>();

export class AiLimitError extends Error {
  constructor() {
    super("Too many AI requests. Try again later.");
  }
}

/** Records one AI call for `userId`, or throws AiLimitError if over a limit. */
export function takeAiCall(userId: string, now = Date.now()) {
  const longest = Math.max(...LIMITS.map((l) => l.windowMs));
  const recent = (calls.get(userId) ?? []).filter((t) => now - t < longest);
  for (const { windowMs, max } of LIMITS) {
    if (recent.filter((t) => now - t < windowMs).length >= max) {
      calls.set(userId, recent);
      throw new AiLimitError();
    }
  }
  recent.push(now);
  calls.set(userId, recent);
}

/** Tests only. */
export function resetAiCalls() {
  calls.clear();
}
