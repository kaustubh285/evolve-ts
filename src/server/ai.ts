// Server-only: the one place this app calls an AI provider. Import only from server
// code (handlers, patches, scripts) — never from a *.functions.ts file's top level.
//
// Every call names a `feature` and how sensitive its data is. When PostHog is set up
// (POSTHOG_API_KEY), each call is recorded as an AI generation: model, tokens, cost,
// latency, errors — tagged with app, env, feature and sensitivity.
//
// Privacy: the PostHog client runs in privacy mode, so prompts and model output
// ($ai_input / $ai_output_choices) are never sent, only metadata. distinct_id is the
// internal user id (random; no email or name). Without POSTHOG_API_KEY (local dev,
// CI) nothing is sent and calls go straight to the provider.

import { createHash, randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { Anthropic as ObservedAnthropic } from "@posthog/ai/anthropic";
import { PostHog } from "posthog-node";
import env from "#/env";
import { name as packageName } from "../../package.json";

export type Sensitivity = "low" | "medium" | "high";

/** How this app shows up in PostHog. */
export const APP = { name: env.APP_NAME ?? packageName, env: env.NODE_ENV };

// One PostHog client per process, shared through globalThis: the dev server re-runs
// this module on every edit, and each patch is bundled with its own copy of it. They
// must all use — and flush — the same client.
const global = globalThis as { __evolveAi?: { posthog?: PostHog } };
global.__evolveAi ??= {};
const shared = global.__evolveAi;
if (env.POSTHOG_API_KEY && !shared.posthog) {
  shared.posthog = new PostHog(env.POSTHOG_API_KEY, {
    host: env.POSTHOG_HOST,
    privacyMode: true, // covers every AI integration, not just one call
    // Send each event right away, in the background: few calls, and a request
    // never waits on PostHog. A failed send is dropped, not retried or thrown.
    flushAt: 1,
    flushInterval: 0,
    requestTimeout: 2000,
    fetchRetryCount: 0,
  });
  // Redeploys stop the server with SIGTERM: flush first, then let it stop as usual
  // (once → the re-sent signal reaches the default/other handlers). Registered once,
  // with the client, so dev reloads don't stack up listeners.
  process.once("SIGTERM", () => {
    void flushAiEvents().finally(() => process.kill(process.pid, "SIGTERM"));
  });
}
const posthog = shared.posthog;

/**
 * Send anything still queued and stop the client. Call once, right before the
 * process exits (e.g. the patch runner) — AI calls after this aren't recorded.
 */
export async function flushAiEvents() {
  await shared.posthog?.shutdown(2000);
}

// One random id per server run: a user's calls during this run share a session.
const runId = randomUUID();
const sessionFor = (distinctId: string) =>
  createHash("sha256").update(`${runId}:${distinctId}`).digest("hex");

let plain: Anthropic | undefined;
let observed: ObservedAnthropic | undefined;

type ClaudeCall = {
  /** Short kebab-case name of what the call is for, e.g. "quick-entry-parse". */
  feature: string;
  sensitivity: Sensitivity;
  /** The internal user id the call is for. Omit for calls not made for a user. */
  distinctId?: string;
  /** false = don't record this call (evals). */
  track?: boolean;
  request: Anthropic.MessageCreateParamsNonStreaming;
  /** Per-call limits (timeout, retries). Defaults are the SDK's. */
  options?: Anthropic.RequestOptions;
};

/** A Claude call, recorded in PostHog when it's set up. */
export async function callClaude({
  feature,
  sensitivity,
  distinctId,
  track = true,
  request,
  options,
}: ClaudeCall): Promise<Anthropic.Message> {
  // Checked on use, so a missing key only breaks AI features, not app startup.
  if (!env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");

  if (!posthog || !track) {
    plain ??= new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
    return plain.messages.create(request, options);
  }

  observed ??= new ObservedAnthropic({
    apiKey: env.ANTHROPIC_API_KEY,
    posthog,
  });
  const response = await observed.messages.create(
    {
      ...request,
      posthogDistinctId: distinctId,
      posthogTraceId: randomUUID(),
      posthogProperties: {
        app: APP.name,
        env: APP.env,
        feature,
        sensitivity,
        ...(distinctId ? { $ai_session_id: sessionFor(distinctId) } : {}),
      },
    },
    options,
  );
  // A non-streaming request returns a Message; the wrapper's types also allow a stream.
  return response as Anthropic.Message;
}
