# PostHog AI Observability setup

> Original report from the PostHog wizard. Since then the PostHog client and the wrapped
> Anthropic call moved into `src/server/ai.ts` (`callClaude`), which every AI call goes
> through; config lives in `src/env.ts` (`POSTHOG_API_KEY`, `POSTHOG_HOST`, `APP_NAME`).

Production Quick Entry previews now use PostHog's Anthropic wrapper to record model, token usage, latency, and cost metadata. Each preview gets its own trace, attributed to the authenticated user ID. Quick Entry has no conversation ID, so previews by the same user on the same server process share a session. There are no model tools to trace. Evals and backfills still use the original Anthropic path. Existing dependencies, PostHog product analytics, and dashboards were not changed.

## Files changed

- `src/server/quick-entry.ai.ts` — added the instrumented Anthropic path and bounded PostHog flush.
- `src/server/quick-entry.functions.ts` — passed the authenticated user's ID from the preview handler.
- `package.json` and `bun.lock` — added `@posthog/ai` and `posthog-node` without upgrading existing manifest entries.
- `.env.local` — configured `POSTHOG_API_KEY` and `POSTHOG_HOST` for EU project 384917.
- `.posthog-wizard-cache/.posthog-ai.json` — recorded the integration variant.
- `posthog-ai-observability-report.md` — this report.

## Verify after deployment

`bun run build` passed. Live trace ingestion has not been verified; no Anthropic request was made during setup.

1. Set `POSTHOG_API_KEY` and `POSTHOG_HOST` in the deployed server's runtime environment and restart or redeploy.
2. While signed in, preview a synthetic Quick Entry such as “had toast for breakfast.” You don't need to save it. Run a second preview on the same server process.
3. In project 384917, open **AI Observability → Traces**. Check for two traces in the same session, each with one Anthropic generation, the correct user attribution, and no prompt or completion text.

## Privacy mode

`privacyMode: true` is set in `src/server/quick-entry.ai.ts:27`, with no per-request overrides. Quick Entry can include personal health information, so keep this setting enabled. It excludes `$ai_input` and `$ai_output_choices` from SDK-captured events while retaining generation metadata. It does not redact arbitrary custom properties or previously stored events. See the [PostHog privacy mode documentation](https://posthog.com/docs/ai-observability/privacy-mode).
