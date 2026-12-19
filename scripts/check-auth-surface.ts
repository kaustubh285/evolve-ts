// Calls a RUNNING production build with no session cookie and fails if anything works
// that shouldn't. CI runs it (checks.yml, "Auth surface"); locally:
//   bun run build, start .output/server/index.mjs with NODE_ENV=production, then
//   AUTH_SURFACE_URL=http://127.0.0.1:3300 bun run check:auth-surface
//
// What it checks:
//   1. Every server function in the build's manifest: needs a session (redirects to
//      /login), except the public ones in src/lib/auth-surface.ts, which return nothing private.
//   2. Every page under _authed redirects to /login.
//   3. Better Auth endpoints that need a session refuse; the ones the app doesn't use
//      (src/lib/auth-routes.ts), sign-up included, answer 404.
//   4. Sign-in is rate limited per client IP, and locked per email after 10 failures.
//   5. Pages carry the security headers.
// Sign-ups must be closed on the server under test (the default).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fromJSON } from "seroval";
import { PUBLIC_SERVER_FNS } from "../src/lib/auth-surface";

const BASE = (process.env.AUTH_SURFACE_URL ?? "http://127.0.0.1:3300").replace(
  /\/$/,
  "",
);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
// Same-origin, like the app's own pages: TanStack Start and Better Auth refuse
// cross-site requests outright (403), which would hide whether the auth check works.
const ORIGIN = { Origin: BASE, "x-real-ip": "203.0.113.10" };

const failures: string[] = [];
let passed = 0;
function check(ok: boolean, what: string, detail = "") {
  if (ok) passed++;
  else failures.push(detail ? `${what}: ${detail}` : what);
}

// ── 1. Server functions ──────────────────────────────────────────────────────
// The build's manifest: { "<id>": { functionName: "<name>_createServerFn_handler", ... } }
const ssr = readFileSync(join(ROOT, ".output/server/_ssr/ssr.mjs"), "utf8");
const fns = [
  ...ssr.matchAll(
    /"(\w+)":\s*\{\s*functionName:\s*"(\w+)_createServerFn_handler"/g,
  ),
].map((m) => ({ id: m[1] as string, name: m[2] as string }));
check(
  fns.length > 30,
  "server function manifest",
  `found only ${fns.length} (did the build format change?)`,
);

/** Calls one server function with no payload. Tries GET, then POST if it wants POST. */
async function callFn(id: string) {
  const url = `${BASE}/_serverFn/${id}`;
  const headers = { ...ORIGIN, "x-tsr-serverFn": "true" };
  let res = await fetch(url, { headers, redirect: "manual" });
  if (res.status === 405)
    res = await fetch(url, { method: "POST", headers, redirect: "manual" });
  return { status: res.status, body: await res.text() };
}

/** A server function's serialized return value (TanStack Start wraps it in { result }). */
function decodeResult(body: string): unknown {
  const node = JSON.parse(body);
  return (fromJSON({ t: node, f: 0, m: [] }) as { result?: unknown }).result;
}

const PUBLIC_RESULTS: Record<string, unknown> = {
  hasSession: false,
  getViewer: null,
  signupsOpen: false,
};

for (const fn of fns) {
  const { status, body } = await callFn(fn.id);
  if (fn.name in PUBLIC_SERVER_FNS) {
    let result: unknown;
    try {
      result = decodeResult(body);
    } catch {
      result = `undecodable: ${body.slice(0, 120)}`;
    }
    check(
      status === 200 && result === PUBLIC_RESULTS[fn.name],
      `public ${fn.name}`,
      `expected ${JSON.stringify(PUBLIC_RESULTS[fn.name])}, got ${status} ${JSON.stringify(result)}`,
    );
    continue;
  }
  // authMiddleware throws redirect("/login"); Start sends it as a serialized redirect.
  const redirected =
    /"isSerializedRedirect":true/.test(body) && /"to":"\/login"/.test(body);
  check(
    redirected,
    `server function ${fn.name}`,
    `no redirect to /login: ${status} ${body.slice(0, 160)}`,
  );
}
for (const name of Object.keys(PUBLIC_RESULTS)) {
  check(
    name in PUBLIC_SERVER_FNS,
    `PUBLIC_RESULTS.${name}`,
    "not in PUBLIC_SERVER_FNS",
  );
}

// ── 2. Pages ─────────────────────────────────────────────────────────────────
// Every full path from the generated route tree, with sample params filled in. Not the
// server routes: /api/* (auth is checked below, MCP by scripts/check-mcp.ts) and the
// public OAuth discovery documents under /.well-known/ (also check-mcp.ts).
const tree = readFileSync(join(ROOT, "src/routeTree.gen.ts"), "utf8");
const fullPaths = tree.slice(
  tree.indexOf("fullPaths:"),
  tree.indexOf("fileRoutesByTo:"),
);
const pages = [...fullPaths.matchAll(/'([^']+)'/g)]
  .map((m) => m[1] as string)
  .filter(
    (p) =>
      p !== "/login" &&
      !p.startsWith("/api/") &&
      !p.startsWith("/.well-known/"),
  )
  .map((p) =>
    p
      .replace("$date", "2026-12-16")
      .replace("$id", "00000000-0000-4000-8000-000000000000"),
  );
check(
  pages.length > 10,
  "page list",
  `found only ${pages.length} pages in routeTree.gen.ts`,
);

/** Follows up to 3 redirects (old /workout URLs hop to /gym first); returns the hops. */
async function redirectsOf(page: string) {
  const hops: string[] = [];
  let url = new URL(page, BASE);
  for (let i = 0; i < 3; i++) {
    const res = await fetch(url, { headers: ORIGIN, redirect: "manual" });
    const to = res.headers.get("location");
    if (res.status < 300 || res.status >= 400 || !to) {
      hops.push(String(res.status));
      break;
    }
    url = new URL(to, url);
    hops.push(url.pathname);
    if (url.pathname === "/login") break;
  }
  return hops;
}

for (const page of new Set(pages)) {
  const hops = await redirectsOf(page);
  check(
    hops.at(-1) === "/login",
    `page ${page}`,
    `expected a redirect to /login, got ${hops.join(" → ")}`,
  );
}

// ── 3. Better Auth ───────────────────────────────────────────────────────────
async function authCall(
  path: string,
  method: "GET" | "POST",
  body?: unknown,
  ip = ORIGIN["x-real-ip"],
) {
  const res = await fetch(`${BASE}/api/auth${path}`, {
    method,
    headers: {
      ...ORIGIN,
      "x-real-ip": ip,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, text: await res.text() };
}

const session = await authCall("/get-session", "GET");
check(
  session.status === 200 && session.text.trim() === "null",
  "get-session without a cookie",
  `${session.status} ${session.text.slice(0, 80)}`,
);
// Open endpoints that need a session (or, for the codes, a sign-in challenge).
for (const [path, body] of [
  ["/change-password", { currentPassword: "x", newPassword: "y".repeat(12) }],
  ["/revoke-other-sessions", {}],
  ["/two-factor/enable", { password: "x" }],
  ["/two-factor/disable", { password: "x" }],
  ["/two-factor/get-totp-uri", { password: "x" }],
  ["/two-factor/generate-backup-codes", { password: "x" }],
  ["/two-factor/verify-totp", { code: "123456" }],
  ["/two-factor/verify-backup-code", { code: "abcde-fghij" }],
] as const) {
  const r = await authCall(path, "POST", body, "203.0.113.20");
  check(
    r.status === 401,
    `${path} without a cookie`,
    `expected 401, got ${r.status}`,
  );
}
// Closed: the allowlist answers 404 before Better Auth runs. Sign-up included, even
// for an allowlisted email (sign-ups are off unless SIGNUPS_ENABLED=true).
const allowed =
  (process.env.ALLOWED_EMAILS ?? "").split(/[\s,;]+/).find(Boolean) ??
  "ci@example.com";
for (const [path, method, body] of [
  [
    "/sign-up/email",
    "POST",
    { email: allowed, password: "surface-check-pw", name: "Surface check" },
  ],
  ["/verify-password", "POST", { password: "x" }],
  ["/request-password-reset", "POST", { email: allowed }],
  ["/reset-password", "POST", { newPassword: "y".repeat(12), token: "x" }],
  ["/reset-password/sometoken", "GET", undefined],
  ["/sign-in/social", "POST", { provider: "google" }],
  ["/list-sessions", "GET", undefined],
  ["/update-user", "POST", { name: "x" }],
  ["/revoke-sessions", "POST", {}],
  ["/delete-user", "POST", {}],
  ["/sign-in/email/", "POST", { email: allowed, password: "x" }],
] as const) {
  const r = await authCall(path, method, body, "203.0.113.30");
  check(r.status === 404, `${path} is closed`, `expected 404, got ${r.status}`);
}

// ── 3b. Exercise-details endpoint ────────────────────────────────────────────
// Only a GitHub OIDC token from the exercise-details workflow on main gets an answer
// (unit tests in src/lib/github-oidc.test.ts cover the token rules). Here: nothing
// without one. Needs EXERCISE_DETAILS_REPOSITORY and _ID set on the server (404 otherwise).
const details = `${BASE}/api/gym/missing-details`;
const b64 = (o: unknown) =>
  Buffer.from(JSON.stringify(o)).toString("base64url");
const forged = [
  b64({ alg: "RS256", kid: "forged", typ: "JWT" }),
  b64({
    iss: "https://token.actions.githubusercontent.com",
    aud: new URL(BASE).origin,
    repository: "example/evolve-ts",
    ref: "refs/heads/main",
    event_name: "schedule",
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 600,
  }),
  "c2lnbmF0dXJl",
].join(".");
for (const [what, headers] of [
  ["no token", {}],
  ["a forged token", { authorization: `Bearer ${forged}` }],
  ["a session-style cookie", { cookie: "better-auth.session_token=x" }],
] as const) {
  const res = await fetch(details, { headers });
  const body = await res.text();
  check(
    res.status === 401 && !body.includes("exercises"),
    `exercise details with ${what} is 401`,
    `got ${res.status} ${body.slice(0, 80)}`,
  );
}
const postDetails = await fetch(details, { method: "POST" });
check(
  postDetails.status === 405,
  "exercise details answers GET only",
  `got ${postDetails.status}`,
);

// ── 4. Rate limit ────────────────────────────────────────────────────────────
// 5 sign-in attempts a minute per IP; the 6th is refused. A different IP isn't.
const wrong = { email: "nobody@example.test", password: "wrong-password" };
const statuses: number[] = [];
for (let i = 0; i < 6; i++)
  statuses.push(
    (await authCall("/sign-in/email", "POST", wrong, "203.0.113.40")).status,
  );
check(
  statuses.slice(0, 5).every((s) => s === 401) && statuses[5] === 429,
  "sign-in rate limit (6 tries, one IP)",
  `got ${statuses.join(", ")}`,
);
const otherIp = await authCall("/sign-in/email", "POST", wrong, "203.0.113.41");
check(
  otherIp.status === 401,
  "sign-in from another IP isn't blocked",
  `got ${otherIp.status}`,
);

// Per email: 10 wrong passwords, each from a different IP (so the per-IP limit never
// triggers), lock that email. The next try is refused even from a new IP.
const target = { email: "locked@example.test", password: "wrong-password" };
const perEmail: number[] = [];
for (let i = 0; i < 11; i++)
  perEmail.push(
    (await authCall("/sign-in/email", "POST", target, `198.51.100.${i + 1}`))
      .status,
  );
check(
  perEmail.slice(0, 10).every((s) => s === 401) && perEmail[10] === 429,
  "sign-in locked per email (11 tries, 11 IPs)",
  `got ${perEmail.join(", ")}`,
);

// ── 5. Security headers ──────────────────────────────────────────────────────
const login = await fetch(`${BASE}/login`, { headers: ORIGIN });
for (const [name, expected] of [
  ["strict-transport-security", "max-age="],
  ["content-security-policy", "frame-ancestors 'none'"],
  ["x-frame-options", "DENY"],
  ["x-content-type-options", "nosniff"],
  ["referrer-policy", "strict-origin-when-cross-origin"],
] as const) {
  const value = login.headers.get(name) ?? "";
  check(value.includes(expected), `header ${name}`, `got "${value}"`);
}

// ── Result ───────────────────────────────────────────────────────────────────
console.log(
  `[auth-surface] ${fns.length} server functions, ${new Set(pages).size} pages, ${passed} checks passed`,
);
if (failures.length > 0) {
  for (const f of failures) console.error(`[auth-surface] FAIL ${f}`);
  process.exit(1);
}
console.log(
  "[auth-surface] OK: nothing works without a session except the public list",
);
