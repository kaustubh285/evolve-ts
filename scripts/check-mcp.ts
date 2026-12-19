// End-to-end check of the D-Terra coach over MCP (T3b), the way Claude uses it, against
// a RUNNING production build and its database. CI runs it (checks.yml, "MCP end to
// end"); locally, against a throwaway database (it adds two users and their data):
//   createdb evolve_mcp_check; DATABASE_URL=.../evolve_mcp_check bun scripts/migrate.ts
//   bun run build; start .output/server/index.mjs with NODE_ENV=production, then
//   MCP_CHECK_URL=http://127.0.0.1:3300 DATABASE_URL=... bun scripts/check-mcp.ts
//
// What it checks:
//   1. Discovery documents, and the MCP endpoint refusing a missing or forged token.
//   2. The whole OAuth flow: register, authorize, password, two-factor code, consent,
//      token (PKCE), refresh.
//   3. The tools: library, a draft written once per idempotency key, one coach draft
//      per day, bad plans refused, update, history, recent context.
//   4. Isolation: another user's exercises and sessions can't be used or seen.
//   5. Disconnecting stops a token that hasn't expired yet.
// Never point it at production: it writes users.

import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import pg from "pg";

const BASE = (process.env.MCP_CHECK_URL ?? "http://127.0.0.1:3300").replace(
  /\/$/,
  "",
);
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) throw new Error("DATABASE_URL is required");
if (!/localhost|127\.0\.0\.1/.test(DATABASE_URL))
  throw new Error("Refusing to run against a non-local database");

const failures: string[] = [];
let passed = 0;
function check(ok: boolean, what: string, detail: unknown = "") {
  if (ok) passed++;
  else
    failures.push(
      `${what}${detail ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`,
    );
}

// Each step gets its own client IP, so the per-IP sign-in limits never trip.
let ipCounter = 20;
const headers = (extra: Record<string, string> = {}) => ({
  Origin: BASE,
  "x-real-ip": `198.51.100.${ipCounter++}`,
  ...extra,
});

// ── Test data ────────────────────────────────────────────────────────────────

const db = new pg.Client({ connectionString: DATABASE_URL });
await db.connect();

const run = Date.now().toString(36);
const PASSWORD = "check-mcp-password-123";
async function makeUser(label: string) {
  const id = randomUUID();
  const email = `mcp-${label}-${run}@example.com`;
  await db.query(
    `insert into "user" (id, name, email, email_verified, created_at, updated_at)
     values ($1, $2, $3, true, now(), now())`,
    [id, label, email],
  );
  await db.query(
    `insert into account (id, account_id, provider_id, user_id, password, created_at, updated_at)
     values ($1, $2, 'credential', $2, $3, now(), now())`,
    [randomUUID(), id, await hashPassword(PASSWORD)],
  );
  const exercise = async (name: string, type: string) => {
    const exId = randomUUID();
    await db.query(
      `insert into gym_exercise (id, user_id, name, tracking_type) values ($1, $2, $3, $4)`,
      [exId, id, name, type],
    );
    return exId;
  };
  return {
    id,
    email,
    curl: await exercise("Bicep Curl (Dumbbell)", "weight_reps"),
    row: await exercise("Rowing (Machine)", "distance_time"),
  };
}
const me = await makeUser("me");
const other = await makeUser("other");
const otherSession = randomUUID();
await db.query(
  `insert into gym_session (id, user_id, date, status, source) values ($1, $2, '2026-01-05', 'draft', 'coach')`,
  [otherSession, other.id],
);

// Registrations from two days ago: one never approved (cleaned up by the next
// authorize request), one approved (kept).
async function makeClient(clientId: string, createdAt: string) {
  await db.query(
    `insert into oauth_client (id, client_id, redirect_uris, created_at) values ($1, $2, $3, $4)`,
    [randomUUID(), clientId, ["http://127.0.0.1:9/cb"], createdAt],
  );
}
const staleUnapproved = `stale-unapproved-${run}`;
const staleApproved = `stale-approved-${run}`;
const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString();
await makeClient(staleUnapproved, twoDaysAgo);
await makeClient(staleApproved, twoDaysAgo);
await db.query(
  `insert into oauth_consent (id, client_id, user_id, scopes, created_at, updated_at)
   values ($1, $2, $3, '{gym}', now(), now())`,
  [randomUUID(), staleApproved, other.id],
);

// A health event today with free text, to check what reaches Claude.
await db.query(
  `insert into health_event (id, user_id, date, type, severity, medication, notes)
   values ($1, $2, $3, 'migraine', 6, 'secret-medication', 'secret-note')`,
  [randomUUID(), me.id, new Date().toISOString().slice(0, 10)],
);

// ── Small helpers ────────────────────────────────────────────────────────────

/** RFC 6238 TOTP (SHA-1, 6 digits, 30 s), as authenticator apps make them. */
function totp(base32Secret: string, at = Date.now()) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of base32Secret.replace(/=+$/, "").toUpperCase())
    bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(
    (bits.match(/.{8}/g) ?? []).map((b) => Number.parseInt(b, 2)),
  );
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac("sha1", key).update(counter).digest();
  const offset = h[h.length - 1] & 0xf;
  const code = (h.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return code.toString().padStart(6, "0");
}

/** Cookies from Set-Cookie headers, as a Cookie header value. */
function cookiesOf(res: Response, jar: Map<string, string> = new Map()) {
  for (const line of res.headers.getSetCookie()) {
    const [pair] = line.split(";");
    const eq = pair.indexOf("=");
    const name = pair.slice(0, eq);
    const value = pair.slice(eq + 1);
    if (value) jar.set(name, value);
    else jar.delete(name);
  }
  return jar;
}
const cookieHeader = (jar: Map<string, string>) =>
  [...jar].map(([k, v]) => `${k}=${v}`).join("; ");

async function post(path: string, body: unknown, jar?: Map<string, string>) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: headers({
      "content-type": "application/json",
      ...(jar ? { cookie: cookieHeader(jar) } : {}),
    }),
    body: JSON.stringify(body),
    redirect: "manual",
  });
  if (jar) cookiesOf(res, jar);
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json: json as Record<string, unknown> };
}

// ── 1. Discovery and refusals ────────────────────────────────────────────────

const MCP = `${BASE}/api/mcp`;
const prm = await fetch(`${BASE}/.well-known/oauth-protected-resource/api/mcp`);
const prmJson = (await prm.json().catch(() => ({}))) as Record<string, unknown>;
check(prm.status === 200, "protected resource metadata", prm.status);
check(prmJson.resource === MCP, "metadata names the MCP endpoint", prmJson);
const issuer = (prmJson.authorization_servers as string[] | undefined)?.[0];
check(issuer === `${BASE}/api/auth`, "metadata names the issuer", issuer);

const asm = await fetch(
  `${BASE}/.well-known/oauth-authorization-server/api/auth`,
);
const asmJson = (await asm.json().catch(() => ({}))) as Record<string, string>;
check(asm.status === 200, "authorization server metadata", asm.status);
for (const key of ["authorization_endpoint", "token_endpoint"])
  check(!!asmJson[key], `metadata has ${key}`);
check(
  !asmJson.registration_endpoint,
  "metadata offers no dynamic registration (Claude uses CIMD)",
  asmJson.registration_endpoint,
);

const other404 = await fetch(`${BASE}/.well-known/something-else`);
check(other404.status === 404, "other .well-known paths are 404");

async function mcp(token: string | null, method: string, params: unknown = {}) {
  const res = await fetch(MCP, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const text = await res.text();
  // A JSON body, or one SSE event carrying it.
  const data = text.startsWith("{")
    ? text
    : (text.match(/^data: (.*)$/m)?.[1] ?? "null");
  return {
    status: res.status,
    auth: res.headers.get("www-authenticate") ?? "",
    body: JSON.parse(data) as {
      result?: {
        isError?: boolean;
        content?: { text: string }[];
        tools?: { name: string }[];
      };
      error?: unknown;
    },
  };
}

const noToken = await mcp(null, "tools/list");
check(noToken.status === 401, "MCP without a token is 401", noToken.status);
check(
  noToken.auth.includes("resource_metadata="),
  "401 points to the resource metadata",
  noToken.auth,
);
const forged = await mcp("eyJhbGciOiJub25lIn0.e30.", "tools/list");
check(forged.status === 401, "MCP with a forged token is 401", forged.status);
for (const method of ["GET", "DELETE"]) {
  const res = await fetch(MCP, { method, headers: headers() });
  check(res.status === 405, `${method} on the MCP endpoint is 405`, res.status);
}

// ── 2. OAuth, as Claude does it ──────────────────────────────────────────────

// Two-factor on, like production.
const setup = new Map<string, string>();
const signedIn = await post(
  "/api/auth/sign-in/email",
  { email: me.email, password: PASSWORD },
  setup,
);
check(signedIn.status === 200, "plain sign-in", signedIn);
const enabled = await post(
  "/api/auth/two-factor/enable",
  { password: PASSWORD },
  setup,
);
const secret = new URL(String(enabled.json.totpURI ?? "x:")).searchParams.get(
  "secret",
);
check(!!secret, "two-factor setup gives a secret", enabled);
const confirmed = await post(
  "/api/auth/two-factor/verify-totp",
  { code: totp(secret ?? "") },
  setup,
);
check(confirmed.status === 200, "two-factor turned on", confirmed);

const REDIRECT = "http://127.0.0.1:9/callback";
const reg = await post("/api/auth/oauth2/register", {
  client_name: "MCP check",
  redirect_uris: [REDIRECT],
  token_endpoint_auth_method: "none",
});
check(reg.status === 404, "dynamic registration is closed", reg);

// The app this check signs in as. Claude's row is made by CIMD (a document at an HTTPS
// address, which a local check can't host), so this one goes straight into the table
// with what Claude's has: a public client with PKCE.
const clientId = `mcp-check-${run}`;
await db.query(
  `insert into oauth_client (id, client_id, name, redirect_uris, token_endpoint_auth_method,
     grant_types, response_types, require_pkce, scopes, created_at, updated_at)
   values ($1, $2, 'MCP check', $3, 'none', '{authorization_code,refresh_token}', '{code}',
     true, '{gym,offline_access}', now(), now())`,
  [randomUUID(), clientId, [REDIRECT]],
);
// ...and linked to the MCP endpoint, as registering links Claude's.
const linked = await db.query(
  `insert into oauth_client_resource (id, client_id, resource_id, created_at)
   select $1, $2, identifier, now() from oauth_resource where identifier = $3`,
  [randomUUID(), clientId, MCP],
);
check(linked.rowCount === 1, "the check's app is linked to the MCP endpoint");

const verifier = randomBytes(32).toString("base64url");
const challenge = createHash("sha256").update(verifier).digest("base64url");
const authorize = new URL(asmJson.authorization_endpoint ?? "");
for (const [k, v] of Object.entries({
  response_type: "code",
  client_id: clientId,
  redirect_uri: REDIRECT,
  scope: "gym offline_access",
  state: "check-state",
  code_challenge: challenge,
  code_challenge_method: "S256",
  resource: MCP,
}))
  authorize.searchParams.set(k, v);
const toLogin = await fetch(authorize, {
  headers: headers(),
  redirect: "manual",
});
const loginUrl = new URL(toLogin.headers.get("location") ?? "/", BASE);
check(
  toLogin.status === 302 && loginUrl.pathname === "/login",
  "authorize sends a signed-out browser to /login",
  `${toLogin.status} ${loginUrl}`,
);
const { rows: clientRows } = await db.query(
  `select client_id from oauth_client where client_id = any($1)`,
  [[staleUnapproved, staleApproved]],
);
const left = clientRows.map((r) => r.client_id);
check(
  !left.includes(staleUnapproved) && left.includes(staleApproved),
  "authorize removes day-old unapproved apps, keeps approved ones",
  left,
);
const loginQuery = loginUrl.search.slice(1);

// The login page's POSTs carry the signed request (oauthProviderClient does this).
const jar = new Map<string, string>();
const pw = await post(
  "/api/auth/sign-in/email",
  { email: me.email, password: PASSWORD, oauth_query: loginQuery },
  jar,
);
check(
  pw.json.twoFactorRedirect === true,
  "password step asks for the code",
  pw,
);
const code = await post(
  "/api/auth/two-factor/verify-totp",
  { code: totp(secret ?? "", Date.now() + 30_000), oauth_query: loginQuery },
  jar,
);
// The code used to finish setup can't be reused; the next window's is accepted.
const consentUrl = new URL(String(code.json.url ?? "/"), BASE);
check(
  code.json.redirect === true && consentUrl.pathname === "/oauth/consent",
  "after the code, on to the consent page",
  code,
);

const consentPage = await fetch(consentUrl, {
  headers: headers({ cookie: cookieHeader(jar) }),
});
const consentHtml = await consentPage.text();
check(
  consentPage.status === 200 && consentHtml.includes("MCP check"),
  "consent page shows the app",
  consentPage.status,
);

const approved = await post(
  "/api/auth/oauth2/consent",
  { accept: true, oauth_query: consentUrl.search.slice(1) },
  jar,
);
const back = new URL(String(approved.json.url ?? "/"), BASE);
const authCode = back.searchParams.get("code");
check(
  back.origin + back.pathname === REDIRECT && !!authCode,
  "Approve sends a code to the app",
  approved,
);
check(
  back.searchParams.get("state") === "check-state",
  "state comes back unchanged",
);

async function token(form: Record<string, string>) {
  const res = await fetch(asmJson.token_endpoint ?? "", {
    method: "POST",
    headers: headers({ "content-type": "application/x-www-form-urlencoded" }),
    body: new URLSearchParams(form),
  });
  return {
    status: res.status,
    json: (await res.json().catch(() => ({}))) as Record<string, string>,
  };
}
const wrongVerifier = await token({
  grant_type: "authorization_code",
  code: authCode ?? "",
  redirect_uri: REDIRECT,
  client_id: clientId,
  code_verifier: randomBytes(32).toString("base64url"),
  resource: MCP,
});
check(wrongVerifier.status >= 400, "wrong PKCE verifier is refused");

// The failed attempt above may have used the code up; get a fresh one if so.
let tokens = await token({
  grant_type: "authorization_code",
  code: authCode ?? "",
  redirect_uri: REDIRECT,
  client_id: clientId,
  code_verifier: verifier,
  resource: MCP,
});
if (tokens.status !== 200) {
  const again = await fetch(authorize, {
    headers: headers({ cookie: cookieHeader(jar) }),
    redirect: "manual",
  });
  const loc = new URL(again.headers.get("location") ?? "/", BASE);
  tokens = await token({
    grant_type: "authorization_code",
    code: loc.searchParams.get("code") ?? "",
    redirect_uri: REDIRECT,
    client_id: clientId,
    code_verifier: verifier,
    resource: MCP,
  });
}
check(tokens.status === 200, "code + PKCE verifier give tokens", tokens);
const access = tokens.json.access_token ?? "";
check(!!tokens.json.refresh_token, "a refresh token too (offline_access)");

const refreshed = await token({
  grant_type: "refresh_token",
  refresh_token: tokens.json.refresh_token ?? "",
  client_id: clientId,
  resource: MCP,
});
check(refreshed.status === 200, "refresh gives a new access token", refreshed);

// ── 3. Tools ─────────────────────────────────────────────────────────────────

const init = await mcp(access, "initialize", {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "check-mcp", version: "1" },
});
check(init.status === 200, "initialize", init);

const list = await mcp(access, "tools/list");
const names = (list.body.result?.tools ?? []).map((t) => t.name).sort();
check(
  JSON.stringify(names) ===
    JSON.stringify([
      "gym_create_workout",
      "gym_get_recent_context",
      "gym_get_workout_history",
      "gym_list_exercises",
      "gym_update_workout",
    ]),
  "the five tools",
  names,
);

const createTool = (
  (list.body.result?.tools as { name: string; inputSchema?: unknown }[]) ?? []
).find((t) => t.name === "gym_create_workout");
check(
  JSON.stringify(createTool?.inputSchema ?? "").includes(
    "Give exactly one of exerciseId or newExercise",
  ),
  "the tool schema tells Claude to give exactly one of exerciseId and newExercise",
  createTool?.inputSchema,
);

async function call(name: string, args: unknown, tok = access) {
  const r = await mcp(tok, "tools/call", { name, arguments: args });
  const text = r.body.result?.content?.[0]?.text ?? "";
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return {
    status: r.status,
    isError: r.body.result?.isError === true || !!r.body.error,
    text,
    json: json as Record<string, unknown> | null,
  };
}

const exercises = await call("gym_list_exercises", {});
const ids = ((exercises.json as unknown as { id: string }[]) ?? []).map(
  (e) => e.id,
);
check(
  ids.includes(me.curl) && !ids.includes(other.curl),
  "library lists only my exercises",
  exercises.text,
);

const today = new Date().toISOString().slice(0, 10);
/** The coach's reasoning for the whole workout: required on create and update. */
const NOTE =
  "Two days since the last session and sleep was fine, so same plan.";
const plan = {
  date: today,
  idempotencyKey: `check-${run}`,
  title: "Upper body",
  note: "Last week's curls went well (12 reps at 10 kg), so +2.5 kg. Rowing unchanged.",
  items: [
    {
      exerciseId: me.curl,
      note: "+2.5 kg",
      sets: [
        { weightKg: 12.5, reps: 10 },
        { weightKg: 12.5, reps: 10 },
      ],
    },
    { exerciseId: me.row, sets: [{ distanceM: 2000, durationSec: 480 }] },
  ],
};
const { note: _note, ...noNote } = plan;
const unexplained = await call("gym_create_workout", {
  ...noNote,
  idempotencyKey: `check-${run}-no-note`,
});
check(
  unexplained.isError && unexplained.text.includes("top-level note"),
  "a draft without the workout note is refused, saying which note",
  unexplained.text,
);
const created = await call("gym_create_workout", plan);
const sessionId = String(created.json?.sessionId ?? "");
check(
  !created.isError && created.json?.created === true,
  "create writes a draft",
  created.text,
);
const { rows: noteRows } = await db.query(
  `select coach_note from gym_session where id = $1`,
  [sessionId],
);
check(
  noteRows[0]?.coach_note === plan.note && created.json?.note === plan.note,
  "the workout note is saved and returned",
  noteRows[0],
);
const retry = await call("gym_create_workout", plan);
check(
  retry.json?.created === false && retry.json?.sessionId === sessionId,
  "the same idempotency key returns the same session",
  retry.text,
);
const changedPlan = await call("gym_create_workout", {
  ...plan,
  title: "Something else",
});
check(
  changedPlan.isError && changedPlan.text.includes("different plan"),
  "the same key with a different plan is refused, not silently ignored",
  changedPlan.text,
);
const second = await call("gym_create_workout", {
  ...plan,
  idempotencyKey: `check-${run}-2`,
});
check(
  second.isError && second.text.includes(sessionId),
  "a second coach draft for the day points to the first",
  second.text,
);
const { rows: draftRows } = await db.query(
  `select status, source, (select count(*) from gym_session_item i where i.session_id = s.id) as items
   from gym_session s where id = $1`,
  [sessionId],
);
check(
  draftRows[0]?.status === "draft" &&
    draftRows[0]?.source === "coach" &&
    Number(draftRows[0]?.items) === 2,
  "stored as a coach draft with its items",
  draftRows[0],
);

const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
const badFit = await call("gym_create_workout", {
  ...plan,
  date: tomorrow, // today already has a draft
  idempotencyKey: `check-${run}-bad`,
  items: [{ exerciseId: me.row, sets: [{ weightKg: 40 }] }],
});
check(
  badFit.isError && badFit.text.includes("doesn't fit"),
  "targets that don't fit are refused",
  badFit.text,
);

// ── 4. Isolation ─────────────────────────────────────────────────────────────

const theirs = await call("gym_update_workout", {
  note: NOTE,
  sessionId,
  items: [{ exerciseId: other.curl, sets: [{ reps: 5 }] }],
});
check(
  theirs.isError && theirs.text.includes("isn't in the library"),
  "another user's exercise can't be used",
  theirs.text,
);
const theirSession = await call("gym_update_workout", {
  note: NOTE,
  sessionId: otherSession,
  items: [{ exerciseId: me.curl, sets: [{ reps: 5 }] }],
});
check(
  theirSession.isError && theirSession.text.includes("No session"),
  "another user's session can't be changed",
  theirSession.text,
);
// Their session is in this range too (dated today), so "not theirs" means something.
await db.query(`update gym_session set date = $1 where id = $2`, [
  today,
  otherSession,
]);
const history = await call("gym_get_workout_history", {
  from: new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10),
  to: today,
});
check(
  !history.text.includes(otherSession) && history.text.includes(sessionId),
  "history has my draft and not theirs",
  history.text.slice(0, 300),
);
check(
  history.text.includes(JSON.stringify(plan.note)) &&
    history.text.includes('"coachNote"'),
  "history returns the workout note (coachNote)",
  history.text.slice(0, 300),
);

const updated = await call("gym_update_workout", {
  note: NOTE,
  sessionId,
  items: [{ exerciseId: me.curl, note: "lighter", sets: [{ reps: 12 }] }],
});
check(
  !updated.isError &&
    (updated.json?.items as unknown[] | undefined)?.length === 1,
  "update replaces the plan",
  updated.text,
);
check(
  updated.json?.note === NOTE,
  "update replaces the workout note",
  updated.text,
);

const noTitle = await call("gym_update_workout", {
  note: NOTE,
  sessionId,
  title: null,
  items: [{ exerciseId: me.curl, sets: [{ reps: 12 }] }],
});
const { rows: titleRows } = await db.query(
  `select title from gym_session where id = $1`,
  [sessionId],
);
check(
  !noTitle.isError && titleRows[0]?.title === null,
  "update with title null removes the title",
  noTitle.text,
);

// New exercises: created with the draft, matched when the name is already there.
const myExercise = async (name: string, user = me.id) =>
  (
    await db.query(
      `select id, name, tracking_type, source from gym_exercise
       where user_id = $1 and lower(name) = lower($2) and deleted_at is null`,
      [user, name],
    )
  ).rows[0] as
    | { id: string; name: string; tracking_type: string; source: string | null }
    | undefined;

const refusedNew = await call("gym_create_workout", {
  note: NOTE,
  date: tomorrow,
  idempotencyKey: `check-${run}-refused-new`,
  items: [
    {
      newExercise: { name: "Plank", trackingType: "time" },
      sets: [{ reps: 10 }],
    },
  ],
});
check(
  refusedNew.isError &&
    refusedNew.text.includes("doesn't fit") &&
    !(await myExercise("Plank")),
  "a refused draft leaves no new exercise behind",
  refusedNew.text,
);

type NewEx = {
  name: string;
  exerciseId: string;
  trackingType: string;
  added: boolean;
};
const withNew = await call("gym_update_workout", {
  note: NOTE,
  sessionId,
  items: [
    {
      newExercise: { name: "Plank", trackingType: "time" },
      sets: [{ durationSec: 30 }],
    },
    {
      newExercise: { name: "Push Up", trackingType: "reps" },
      sets: [{ reps: 8 }],
    },
    {
      newExercise: { name: "push  up", trackingType: "reps" },
      sets: [{ reps: 6 }],
    },
    {
      newExercise: {
        name: " bicep curl (dumbbell) ",
        trackingType: "weight_reps",
      },
      sets: [{ weightKg: 10, reps: 10 }],
    },
    {
      newExercise: { name: "running (treadmill)", trackingType: "time" },
      sets: [{ distanceM: 1000, durationSec: 360 }],
    },
  ],
});
const newEx = (withNew.json?.newExercises as NewEx[] | undefined) ?? [];
const plank = await myExercise("Plank");
const running = await myExercise("Running (Treadmill)");
check(
  !withNew.isError &&
    (withNew.json?.items as unknown[] | undefined)?.length === 5 &&
    newEx.length === 4 &&
    plank?.tracking_type === "time" &&
    plank?.source === null &&
    newEx.find((e) => e.name === "Plank")?.added === true &&
    newEx.find((e) => e.name === "Push Up")?.added === true,
  "update adds new exercises to my library (the same name twice is one)",
  withNew.text,
);
check(
  newEx.some(
    (e) =>
      e.exerciseId === me.curl &&
      e.added === false &&
      e.trackingType === "weight_reps",
  ),
  "a name already in my library (any case or spacing) is that exercise",
  newEx,
);
check(
  running?.name === "Running (Treadmill)" &&
    running?.tracking_type === "distance_time" &&
    running?.source === "imported",
  "a catalog name gets the catalog's spelling, tracking type and details",
  running,
);
check(
  !(await myExercise("Plank", other.id)) &&
    !newEx.some((e) => e.exerciseId === other.curl),
  "new exercises go to my library only, and never match another user's",
  newEx,
);
const wrongType = await call("gym_update_workout", {
  note: NOTE,
  sessionId,
  items: [
    {
      newExercise: { name: "plank", trackingType: "reps" },
      sets: [{ reps: 10 }],
    },
  ],
});
check(
  wrongType.isError &&
    wrongType.text.includes("already in the library") &&
    wrongType.text.includes("as a time exercise"),
  "a matched name keeps its tracking type, and the error says so",
  wrongType.text,
);
const createdNew = await call("gym_create_workout", {
  note: NOTE,
  date: tomorrow,
  idempotencyKey: `check-${run}-new`,
  items: [
    {
      newExercise: { name: "Glute Bridge", trackingType: "reps" },
      sets: [{ reps: 12 }],
    },
  ],
});
check(
  createdNew.json?.created === true &&
    (createdNew.json?.newExercises as NewEx[] | undefined)?.[0]?.added ===
      true &&
    !!(await myExercise("Glute Bridge")),
  "create adds a new exercise too",
  createdNew.text,
);

// Naming an exercise that's already there never changes it, even a catalog name whose
// row has no details yet (the catalog would say weight_reps).
const bareId = randomUUID();
await db.query(
  `insert into gym_exercise (id, user_id, name, tracking_type) values ($1, $2, 'Overhead Press (Dumbbell)', 'reps')`,
  [bareId, me.id],
);
const asIs = await call("gym_update_workout", {
  note: NOTE,
  sessionId,
  items: [
    {
      newExercise: { name: "overhead press (dumbbell)", trackingType: "reps" },
      sets: [{ reps: 10 }],
    },
  ],
});
const bare = await myExercise("Overhead Press (Dumbbell)");
check(
  !asIs.isError &&
    (asIs.json?.newExercises as NewEx[] | undefined)?.[0]?.exerciseId ===
      bareId &&
    bare?.tracking_type === "reps" &&
    bare?.source === null,
  "a matched exercise is used as it is, never rewritten",
  { result: asIs.text, bare },
);

const context = await call("gym_get_recent_context", {
  includeHealthEvents: false,
});
check(
  !context.isError && context.json?.healthEvents === null,
  "recent context, health events left out on request",
  context.text,
);
const withEvents = await call("gym_get_recent_context", {});
check(
  withEvents.text.includes("migraine") &&
    !withEvents.text.includes("secret-note") &&
    !withEvents.text.includes("secret-medication"),
  "health events by default, without their notes and medication",
  withEvents.text,
);
const withNotes = await call("gym_get_recent_context", {
  includeHealthNotes: true,
});
check(
  withNotes.text.includes("secret-note") &&
    withNotes.text.includes("secret-medication"),
  "notes and medication only when asked for",
  withNotes.text,
);

// History is capped: 61 more finished sessions in range, only the newest 60 come back.
for (let i = 1; i <= 61; i++) {
  const date = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
  await db.query(
    `insert into gym_session (id, user_id, date, status, source) values ($1, $2, $3, 'submitted', 'manual')`,
    [randomUUID(), me.id, date],
  );
}
const ninetyDaysAgo = new Date(Date.now() - 89 * 86_400_000)
  .toISOString()
  .slice(0, 10);
const capped = await call("gym_get_workout_history", {
  from: ninetyDaysAgo,
  to: today,
});
const cappedSessions = (capped.json?.sessions as { date: string }[]) ?? [];
check(
  capped.json?.truncated === true &&
    cappedSessions.length === 60 &&
    cappedSessions.at(-1)?.date === today,
  "history keeps the newest 60 sessions and says it was cut",
  { truncated: capped.json?.truncated, n: cappedSessions.length },
);
const tooLong = await call("gym_get_workout_history", {
  from: "2026-01-01",
  to: "2026-12-31",
});
check(
  tooLong.isError && tooLong.text.includes("90"),
  "history ranges over 90 days are refused",
  tooLong.text,
);

// A flood of unapproved registrations pauses new ones (a CIMD address never seen
// before), but an app already registered still gets to sign-in.
const flood = Array.from({ length: 200 }, (_, i) => `flood-${run}-${i}`);
for (const id of flood) await makeClient(id, new Date().toISOString());
const authorizeAs = (id: string) => {
  const url = new URL(authorize);
  url.searchParams.set("client_id", id);
  return fetch(url, { headers: headers(), redirect: "manual" });
};
const paused = await authorizeAs(`https://flood.example/${run}/client.json`);
check(
  paused.status === 429,
  "a new app's authorize is refused during a flood",
  paused.status,
);
const known = await authorizeAs(clientId);
check(
  known.status === 302,
  "a registered app's authorize still works during a flood",
  known.status,
);
await db.query(`delete from oauth_client where client_id = any($1)`, [flood]);

await db.query(`update gym_session set started_at = now() where id = $1`, [
  sessionId,
]);
const started = await call("gym_update_workout", {
  note: NOTE,
  sessionId,
  items: [{ exerciseId: me.curl, sets: [{ reps: 1 }] }],
});
check(
  started.isError && started.text.includes("started"),
  "a started session can't be changed",
  started.text,
);

// ── 5. Disconnect ────────────────────────────────────────────────────────────

const disconnect = await db.query(
  `delete from oauth_consent where user_id = $1 and client_id = $2`,
  [me.id, clientId],
);
check(disconnect.rowCount === 1, "consent row existed");
const after = await mcp(access, "tools/list");
check(after.status === 401, "a disconnected app's token stops working", after);

await db.end();
console.log(`${passed} checks passed`);
if (failures.length > 0) {
  console.error(`${failures.length} failed:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
