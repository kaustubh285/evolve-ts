// Per-account limit on failed password sign-ins. The rate limits in auth.ts count per
// IP, so someone with many IPs could still guess at one account; this counts per email.
// After MAX_FAILURES within WINDOW_MS the email is locked for LOCK_MS, and an alert goes
// out (src/lib/security-alerts.ts). The owner can be locked out by someone guessing on
// purpose, for at most LOCK_MS at a time: the alert says when that's happening. Each
// kind of alert goes out at most once per ALERT_EVERY_MS per email, so someone guessing
// all day sends a few alerts, not one every 15 minutes.
// In memory: one container, and a restart only resets the counts.

export const WINDOW_MS = 15 * 60_000;
export const LOCK_MS = 15 * 60_000;
export const ALERT_AT = 5;
export const MAX_FAILURES = 10;
export const ALERT_EVERY_MS = 60 * 60_000;
const MAX_TRACKED = 1000; // bounds memory when someone tries many different emails

type Entry = {
  failures: number[];
  lockedUntil: number;
  warnedAt: number | null;
  lockAlertedAt: number | null;
};
const entries = new Map<string, Entry>();

const key = (email: string) => email.trim().toLowerCase();

/** Locked until this time (ms), or null if sign-in may be tried. */
export function lockedUntil(email: string, now = Date.now()): number | null {
  const entry = entries.get(key(email));
  return entry && entry.lockedUntil > now ? entry.lockedUntil : null;
}

/**
 * Records a failed sign-in. Returns what to alert about: "warn" at ALERT_AT failures,
 * "locked" when the email just got locked (each at most once per ALERT_EVERY_MS), else null.
 */
export function recordFailure(
  email: string,
  now = Date.now(),
): "warn" | "locked" | null {
  const k = key(email);
  const entry = entries.get(k) ?? {
    failures: [],
    lockedUntil: 0,
    warnedAt: null,
    lockAlertedAt: null,
  };
  entry.failures = entry.failures.filter((t) => now - t < WINDOW_MS);
  entry.failures.push(now);
  entries.delete(k); // re-insert so the Map's order is least recently used first
  entries.set(k, entry);
  if (entries.size > MAX_TRACKED) {
    const oldest = entries.keys().next().value;
    if (oldest !== undefined) entries.delete(oldest);
  }

  const due = (last: number | null) =>
    last === null || now - last >= ALERT_EVERY_MS;
  if (entry.failures.length >= MAX_FAILURES) {
    entry.lockedUntil = now + LOCK_MS;
    entry.failures = [];
    if (!due(entry.lockAlertedAt)) return null;
    entry.lockAlertedAt = now;
    return "locked";
  }
  if (entry.failures.length >= ALERT_AT && due(entry.warnedAt)) {
    entry.warnedAt = now;
    return "warn";
  }
  return null;
}

/** A correct password clears the count. */
export function recordSuccess(email: string) {
  entries.delete(key(email));
}

/** Tests only. */
export function resetSignInGuard() {
  entries.clear();
}
