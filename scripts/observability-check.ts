// Shows exactly what AI calls would send to PostHog — without sending anything.
// Run: `bun scripts/observability-check.ts` (one real Claude call, about $0.002).
//
// Requests to the configured PostHog host are intercepted and printed instead of sent.
// Two calls: a normal quick-entry parse, and one that fails (unknown model). Then it
// checks both events: tagged with app / env / feature / sensitivity, an opaque
// distinct_id, and no prompt, model output or user text anywhere — errors included.

import { gunzipSync } from "node:zlib";

// A word that only exists in the test text: it must never show up in a payload.
const MARKER = "pineapplexq7";
// Nothing really goes to PostHog (intercepted below), so a placeholder key is enough.
process.env.POSTHOG_API_KEY ||= "phc_observability_check";

// The env (and so the configured host) first; the AI module after the fetch hook.
const { default: env } = await import("#/env");
const posthogHost = new URL(env.POSTHOG_HOST).host;

type Event = {
  event?: string;
  uuid?: string;
  distinct_id?: string;
  properties?: Record<string, unknown>;
};
const payloads: unknown[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(
    typeof input === "string" || input instanceof URL ? input : input.url,
  );
  if (url.host !== posthogHost) return realFetch(input, init); // Anthropic etc.
  let bytes = Buffer.from(await new Response(init?.body).arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes); // gzipped
  const payload = JSON.parse(bytes.toString("utf8")) as { batch?: Event[] };
  payloads.push(payload);
  // Answer like PostHog does, so the client counts the events as delivered.
  const results = Object.fromEntries(
    (payload.batch ?? []).map((e) => [e.uuid, { result: "ok" }]),
  );
  return Response.json({ results });
}) as typeof fetch;

const { APP, callClaude, flushAiEvents } = await import("#/server/ai");
const { parseQuickEntry } = await import("#/server/quick-entry.ai");

// 1. A normal call.
await parseQuickEntry(`had ${MARKER} pizza for lunch`, {
  observability: { feature: "observability-check", distinctId: "user-id-123" },
});
// 2. A failing call: does the error event leak the prompt?
const failed = await callClaude({
  feature: "observability-check-error",
  sensitivity: "high",
  distinctId: "user-id-123",
  request: {
    model: "claude-model-that-does-not-exist",
    max_tokens: 16,
    messages: [{ role: "user", content: `had ${MARKER} pizza for lunch` }],
  },
}).then(
  () => false,
  () => true,
);
await flushAiEvents();

console.log("── Payloads that would be sent to PostHog ──");
console.log(JSON.stringify(payloads, null, 2));

const events = payloads.flatMap((p) => (p as { batch?: Event[] }).batch ?? []);
const ok = events.find(
  (e) => e.properties?.feature === "observability-check",
)?.properties;
const err = events.find(
  (e) => e.properties?.feature === "observability-check-error",
)?.properties;
const everything = JSON.stringify(payloads).toLowerCase();

const checks: [boolean, string][] = [
  [!!ok, "the normal call sent an $ai_generation event"],
  [ok?.app === APP.name, `app = "${APP.name}"`],
  [ok?.env === APP.env, `env = "${APP.env}"`],
  [ok?.sensitivity === "high", "sensitivity is set"],
  [
    events.every((e) => e.distinct_id === "user-id-123"),
    "distinct_id is the internal user id",
  ],
  [ok?.$ai_input == null, "no $ai_input (prompt)"],
  [ok?.$ai_output_choices == null, "no $ai_output_choices (model output)"],
  [failed, "the failing call threw (as it should)"],
  [!!err && err.$ai_is_error === true, "the failing call sent an error event"],
  [err?.$ai_input == null, "…with no $ai_input"],
  [
    !everything.includes(MARKER),
    "the user's text appears nowhere — errors too",
  ],
  [!everything.includes("pizza"), "…not even part of it"],
];

console.log("\n── Checks ──");
for (const [pass, label] of checks) console.log(`${pass ? "✓" : "✗"} ${label}`);
process.exit(checks.every(([pass]) => pass) ? 0 : 1);
