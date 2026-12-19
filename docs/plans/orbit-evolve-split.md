# Orbit + Evolve: plan

Status: **final, in progress**. Last updated: Dec 19, 2026 (T3, T5 and R1 done; T4 and cardio trends deferred; quests stay in Orbit for now, so L1, S2, M1, M2 and L2 are on hold; O5 next).

This file is the single source of truth. Work one phase at a time. At the end of each phase, update the tracker and the "Done when" notes in the same PR.

## Resume here

For a fresh Claude Code session or a new machine. State on Dec 19, 2026: T3, T5 and R1 are done. Evolve is public and locked down (T3a), and Claude on the phone writes D-Terra drafts through the MCP connector (T3b). This repo is public: production details (domain, Neon and Railway projects, emails) are kept privately, never in this repo.

### Next: O5 (Orbit UX pass), then O6 (Orbit quests: todos and events only)

Decided Dec 19, 2026: **quests stay in Orbit for now.** Why: I'm used to Orbit's quests. They need work, but that can wait. Orbit needs attention first: many small UX problems (saving from the list picker leaves the sheet open, the list search is at the top where the thumb can't reach, the quick-add sheet has no close button, and likely more). So L1 is on hold, and so is everything that only exists to move quests out of Orbit: S2 (countdowns are Orbit events), M1, M2 and L2. L1's findings and decisions are kept in its section for when it comes back. Next are two Orbit phases: O5 (the UX pass) and O6 (quests become todos and events only, no priority, no guilt for unfinished ones, no push without a time). Then O4. Also asked the same day: Orbit's AI evals run only on PRs that touch AI code, not on every PR (orbit PR #31).

O5 finished on Dec 19, 2026 (orbit PR #33). Open chore PRs from the same day: orbit #31 (evals only on AI changes, and a fix for the evals' `CRON_SECRET` placeholder, which had failed every run since the security review), orbit #32 (a script to clear the old plaintext capture tokens, to run in production by hand; a Vercel rewrite so every path loads), evolve-ts #44 (an example.com address in `auth.ts`; D-Luna marked on hold in Names, Why and Shape). Next is O6.

Decided 19 Dec 2026 (before the above): Evolve first, until it's stable. Orbit's phases (O4, M2) wait. T4 (D-Terra offline) is deferred: the gym has wifi, and offline may later become "the whole app local first" instead of D-Terra only. Its scoping notes (IndexedDB or TanStack DB, a hand-written service worker, two PRs) are in the T4 section. Cardio trends (once part of T5) are deferred too: not enough cardio logged yet.

T5 finished on 19 Dec 2026 (skip reasons only, merged PR #42): after "Finish workout", D-Terra asks why each skipped exercise was skipped, and anything not answered is marked carry over. Notes in the [log](log.md#t5-d-terra-skip-reasons-evolve-19-dec-2026).

R1 finished on Dec 19, 2026 (merged PR #43): a report export at `/report` (user menu, "Export a report"), a JSON file or the clipboard for a date range, to share with a Claude chat by hand. It changed from an MCP tool to this export the same day (why: see the R1 section). Still to check: a real Claude chat answering from an export, and Download and Copy on the iPhone. Medication names are now stored lowercase (same PR). Notes in the [log](log.md#r1-evolve-report-export-json-evolve-dec-19-2026).

T3 finished on 19 Dec 2026. Claude on the phone built a workout, then replaced it with a new plan, and the draft had the right targets and the coach's reasoning. What merged on the way: T3b (PR #33); the coach adds exercises that aren't in the library (#34); a daily Action fills in new exercises' details through a PR (#35, [docs/exercise-details.md](../exercise-details.md)); quick-entry evals in CI (#37); the workout reasoning note, rename, merge and delete in the library, CIMD only (#39); a clearer error for a missing note (#40). Notes for each in the [log](log.md).

Also merged: day arrows on D-Terra's day page, and the nav's D-Terra link opens `/gym/history` (PR #41).

### Open loose ends (none blocking)

- T2's "Done when": log a real gym session in D-Terra instead of Strong.
- R1's "Done when": share an export in a real Claude chat and ask "how did my sleep and training look this month?". Also try Download and Copy on the iPhone (Safari is strict about both; only checked in Chrome so far).
- Medication names are stored lowercase since R1 (PR #43). Older entries are still as typed; the report groups them, but D-Sol shows them as they were saved. A patch could rewrite them if that ever matters.
- No password reset emails in production, and the reset endpoints are closed (`src/lib/auth-routes.ts`). `bun run set-password <email> [--commit]` is the way back (T3a in the log), with `--disable-two-factor` if the authenticator and backup codes are lost too. Real reset emails (Resend) are still to do: open the endpoints in the allowlist when they exist.
- OAuth for Claude (T3b): new OAuth endpoints must go in the allowlist in `src/lib/auth-routes.ts` with a reason, or they answer 404. The OAuth sign-in goes through `/sign-in/email`, so alerts and the per-email lockout cover it. The consent page posts with `fetch` and then navigates, so the CSP's `form-action 'self'` doesn't apply to the redirect to Claude.
- The Phase 0 dumps are only on the other machine. M2 (on hold) needs them before dropping Orbit's quest tables.
- Going live and the rollback are in [deploy-public.md](../deploy-public.md).
- Orbit's frontend on Vercel: every path but `/` (`/sign-in`, `/saves`, `/settings`, `/reset-password`) answers 404 on a direct load, and the security headers aren't applied. Needs a rewrite to `index.html` in Vercel's config; checking it needs Vercel access.
- A comment in `src/lib/auth.ts` has a real-looking personal email address as its example. Swap it for an `example.com` one.
- Quick entry: the evals' 3 known-failing cases (a plain "took" still gets the current time; "lunch" with no food and "skipped breakfast" are logged as meals). Quick entry is still on Claude Haiku 4.5: to move to Haiku 5.5, change the model in a PR and compare its eval run.
- The repo is going private (planned). The exercise-details Action puts exercise names in the repo (mapping, PRs, Action logs); accepted on that basis.
- Dependabot opens weekly update PRs in both repos (majors of `@types/node` and the Node and Bun images are ignored).

### New machine

1. Install bun, Docker, `gh` (then `gh auth login`) and Claude Code with its plugins.
2. Clone `evolve-ts` and `orbit` into one parent folder. The workspace `CLAUDE.md` (it imports this plan) lives in that folder, outside both repos: restore it from the backup.
3. Restore from the backup: `evolve-ts/.env` (and `.env.local`), `evolve-ts/.local/`, `orbit/packages/orbit-api/.env`.
4. Evolve: `bun install`, `docker compose up -d` (Postgres 19, container `evolve-postgres`), `bun scripts/migrate.ts`, `bun run dev`. For a new local account, set `SIGNUPS_ENABLED=true` and your email in `ALLOWED_EMAILS` in `.env.local` (sign-ups are closed by default).
5. Orbit: `bun install`, `bun run db:up` (prints the `DATABASE_URL` for `packages/orbit-api/.env`), then `cd packages/orbit-api && bun run db:migrate`, then `bun run dev` from the root.

Before any PR in evolve: `bun run check`, `bunx tsc --noEmit`, `bun test`. CI also runs every migration on Postgres 19 and the auth surface check.

## Names

Names are **UI only**. Database tables, code folders and API routes keep their functional names, so nothing gets renamed in the DB.

| UI name     | What it is                                                              | Code / DB name | Meaning                     |
| ----------- | ----------------------------------------------------------------------- | -------------- | --------------------------- |
| **Orbit**   | Bookmarking app (saves: links and notes)                                | `orbit`        | unchanged                   |
| **Evolve**  | Health and daily-life app                                               | `evolve`       | unchanged                   |
| **D-Sol**   | Daily check-in: meals, sleep, health events, "Days left for" countdowns | `checkin_`     | a new day, a new check-in   |
| **D-Terra** | Gym buddy: workout library, logger, coach                               | `gym_`         | like "deter"                |
| **D-Luna**  | Quests: tasks and reminders                                             | `quest_`       | the moon controls the tides |
| **Nova**    | Future in-app assistant                                                 | n/a (future)   |                             |

Evolve's existing natural-language assistant stays as it is for now. It becomes Nova when that work starts (future scope).

## Tracker

| Phase                                                | Repo(s)              | Status              |
| ---------------------------------------------------- | -------------------- | ------------------- |
| 0. Freeze and baseline                               | both                 | done                |
| S1. D-Sol re-entry                                   | evolve               | done, merged PR #14 |
| O1. Orbit DB portability                             | orbit                | done, merged PR #19 |
| O2. Orbit notes become saves                         | orbit                | done, merged PR #20 |
| T1. D-Terra library + data model                     | evolve               | done, merged PR #15 |
| T2. D-Terra logger (online)                          | evolve               | merged PR #20       |
| T3. Evolve public + D-Terra coach via MCP            | evolve               | done, PRs #21, #33  |
| T4. D-Terra offline (PWA + local persistence)        | evolve               | deferred            |
| T5. D-Terra post-workout skip reasons                | evolve               | done, merged PR #42 |
| R1. Evolve report export (JSON)                      | evolve               | done, merged PR #43 |
| L1. D-Luna quests in Evolve                          | evolve (reads orbit) | on hold             |
| S2. "Days left for" countdowns in D-Sol              | evolve (reads orbit) | on hold             |
| M1. Switchover + parallel run                        | evolve + orbit       | on hold             |
| O2b. Migrate the 19 note quests into note saves      | orbit                | done, merged PR #22 |
| M2. Remove quests, countdowns, remembrals from Orbit | orbit                | on hold             |
| O3. Orbit auth: Clerk to better-auth                 | orbit                | done, merged PR #16 |
| O4. Orbit read-only MCP                              | orbit                | not started         |
| O5. Orbit UX pass                                    | orbit                | done, PR #33        |
| O6. Orbit quests: todos and events only              | orbit                | not started         |
| C1. Cleanup: drop unused tables and columns          | evolve + orbit       | not started         |
| L2. D-Luna voice quest creation (low priority)       | evolve               | on hold             |

Ordering:

- Phase 0 first. Then S1, O1 and O2 are independent and can go in any order.
- D-Terra (T) comes before D-Luna (L): the gym is used daily, and the calendar is covering quests for now.
- Orbit's track (O1, O2, O2b, M2, O3, O4) runs alongside Evolve's. M2 waits for M1 and O2b. O4 waits for O3 (it needs better-auth for MCP sign-in).
- Since 19 Dec 2026: Evolve first until it's stable (T5, R1, L1, S2; T4 deferred), then O4. M1, M2 and C1 stay where they are, since they span both apps.
- R1 doesn't depend on another phase: since Dec 19, 2026 it's an export in Evolve, not an MCP tool.
- L2 is low priority and can wait until everything else is done.
- Since Dec 19, 2026: quests stay in Orbit for now. L1, S2, M1, M2 and L2 are on hold. O5, then O6, then O4. C1 no longer waits for M2 and can go any time.

Next steps, in order:

1. ~~Evolve CI + Postgres 19 (chore, evolve)~~ done, PR #17. Notes in the [log](log.md#chore-evolve-ci--postgres-19-evolve).
2. ~~Orbit CI (chore, orbit)~~ done, orbit PR #21. Notes in the [log](log.md#chore-orbit-ci-orbit).
3. ~~O2b~~ done, orbit PR #22, run in production 16 Dec 2026. Notes in the [log](log.md#o2b-note-quests-become-note-saves-orbit).
4. ~~T2~~ merged, PR #20. Notes in the [log](log.md#t2-d-terra-logger-online-first-evolve). The real gym session is not blocking: build continues, and bugs found at the gym get fixed as they come up.
5. ~~T3~~ done 19 Dec 2026: T3a (public, locked down) PR #21, T3b (MCP coach) PR #33, follow-ups #34, #35, #39 and #40.
6. ~~T4~~ deferred 19 Dec 2026 (gym has wifi; maybe the whole app local first, later)
7. ~~T5~~ done 19 Dec 2026, merged PR #42 (skip reasons only; cardio trends deferred)
8. ~~R1~~ done Dec 19, 2026, merged PR #43 (a JSON export, not an MCP tool)
9. ~~L1~~ on hold Dec 19, 2026 (quests stay in Orbit for now)
10. ~~O5~~ done Dec 19, 2026, orbit PR #33 (Orbit UX pass)
11. O6 (Orbit quests: todos and events only)
12. O4
13. C1 (no longer waits for M2)
14. On hold: S2, M1, M2, L2

Bugs found while using the apps go in a "Bugs" section at the bottom of [log.md](log.md) and are fixed in small PRs between phases. They don't wait for a phase.

## Why

- Evolve was used daily for 20+ days, then a busy week happened. Each missed day made coming back harder.
- Orbit quests stopped being used. Putting things straight into the calendar worked.
- The gym plan keeps changing (illness, absence, busy equipment) and nothing checks that it's being followed. Today the next workout is rebuilt by hand as a Strong template.
- Goal: **Orbit** becomes a standalone bookmarking app (links and notes). **Evolve** becomes one app with three modules (D-Sol, D-Terra, D-Luna) that work together.

## Shape

**Orbit owns saved content. Evolve owns my days and my health.**

Evolve is a modular monolith. Each module has its own folder, table prefix (`checkin_`, `gym_`, `quest_`) and a small interface for the others. Any module could be lifted into its own app later without untangling.

Evolve will not be open-sourced. The repo may be public, with no licence (all rights reserved). Evolve becomes publicly reachable (no longer Tailscale-only) in T3.

Both apps get an MCP server, added to Claude as custom connectors: Evolve's reads and writes (D-Terra coach), Orbit's is read-only. Evolve's reports are a manual JSON export instead (R1), shared with Claude by hand.

## Ownership map

| Feature                                                   | Today                    | After                 | Notes                                         |
| --------------------------------------------------------- | ------------------------ | --------------------- | --------------------------------------------- |
| Saves (links), AI enrichment, resurfacing/feed, AI search | Orbit                    | Orbit                 | unchanged                                     |
| Notes                                                     | Orbit (separate feature) | Orbit, as a save type | like Karakeep: links and text are both saves  |
| Lists                                                     | Orbit (quests + saves)   | Orbit, saves only     | quests de-linked in M2                        |
| Meals, sleep, health events, NL assistant                 | Evolve                   | Evolve: D-Sol         | unchanged                                     |
| "Days left for" countdowns                                | Orbit                    | Evolve: D-Sol         | on hold, stays in Orbit for now               |
| Workouts                                                  | Strong + Evolve import   | Evolve: D-Terra       | D-Terra replaces Strong for logging           |
| Quests + sub-quests, AI parsing                           | Orbit                    | Evolve: D-Luna        | on hold, stays in Orbit for now (O6 trims it) |
| Voice quest creation                                      | Orbit                    | Evolve: D-Luna        | on hold (L2)                                  |
| Reminder endpoint + web push                              | Orbit API                | Evolve API            | on hold, stays in Orbit for now               |
| Remembrals                                                | Orbit                    | removed for now       | hidden in O6 (rows kept); JSON backup in M2   |
| Calendar push                                             | planned                  | dropped               | not needed                                    |
| AI observability (PostHog)                                | both                     | both                  | unchanged                                     |

Things that read quests today and must be repointed to Evolve (when L1 and M1 come back): Mac notch app, watch companion idea, Go CLI (if it touches quests), LattePanda reminder cron.

## Non-goals for this round

- **Nova.** Future scope.
- **A rule-based progression engine for D-Terra.** Claude coaches through the MCP connector for V1. If Claude makes the same decisions every week, turn those into code later.
- **Calendar push** for quests. Dropped.
- **Remembrals.** Removed. Might come back later in some form.
- **A native iPhone app.** PWA only. Native (Capacitor) is planned for early 2027, once there's an Apple developer account.
- **Open-sourcing Orbit.** Future scope, but keep config in env and no personal-life tables in Orbit.
- Hosting moves. Evolve family features.

## Phases

Each phase is one branch and one PR.

### Phase 0: Freeze and baseline (both repos)

- Land or close every open PR in both repos. No new feature work until this is done.
- Tag `pre-split` on main in both repos.
- Back up both databases: a Neon branch named `pre-split` for Orbit, a dump of Evolve's DB.
- Record counts for verifying migrations later.

Baseline counts (16 Dec 2026, production, soft-deleted rows excluded; queries in evolve-ts `.local/backups/*-counts.sql`):

- Quests (top-level) / sub-quests / completed vs open: 220 / 0 / 176 completed, 42 open (plus 2 archived). Excludes notes and remembrals.
- Quests linked to a list: 3
- Countdowns: 35 (counted as quests of type `event`)
- Remembrals: 22
- Notes: 19 (quests of type `note`)
- Saves: 1110
- Distinct exercises in Strong history: 15 (fewer than the 30 to 50 T1 expects)

Quests, countdowns and remembrals are not migrated to Evolve (decided 16 Dec 2026), so these quest counts are for reference only. No per-type breakdown is needed.

**Done when:** both mains are green, tags and backups exist, counts are filled in.

Status: done. Notes in the [log](log.md#phase-0-freeze-and-baseline-both-repos).

### S1: D-Sol re-entry (evolve, independent, small)

- Home always opens on today. No missed-day counter, no red gaps, no backlog.
- One field filled counts as a complete day.
- A "skipped" marker that can cover a range of days in one action.
- Missed days look neutral. Opening one shows whatever is already known (workouts, steps and sleep once synced) so it's a confirm, not a blank form.
- Rename the check-in to **D-Sol** in the UI.

**Done when:** after a 3-day gap, opening Evolve shows today and says nothing about the gap unless I go looking.

Status: done, merged PR #14. Notes in the [log](log.md#s1-d-sol-re-entry-evolve-independent-small).

### O1: Orbit DB portability (orbit, independent)

- `DATABASE_URL` is the only DB config. Required in production.
- In dev, if it's unset, `bun run db:up` starts Postgres via docker compose and prints the URL. The app itself doesn't start Docker.
- Compose uses a pgvector image (for example `pgvector/pgvector:pg17`). The plain `postgres` image doesn't ship pgvector.
- A migration enables the `vector` extension.
- If Orbit uses Neon's serverless/HTTP Drizzle driver, switch to a standard driver (postgres.js or node-postgres) that works against Neon and local alike.

**Done when:** a fresh clone, `bun run db:up`, migrate, and run works with no Neon account.

Status: done. Notes in the [log](log.md#o1-orbit-db-portability-orbit-independent).

### O2: Orbit notes become saves (orbit, independent)

Notes stop being a separate feature and become a type of save, so links and text live in one place (like Karakeep).

- Add a save type: `link` (existing) or `note`. A note save has rich content (Tiptap) and no URL.
- Note saves get the same treatment as links where it makes sense: AI enrichment (title, summary, tags), lists, search, resurfacing.
- Migration script: every existing note becomes a note save, keeping `createdAt`, `updatedAt` and any list membership. Dry run by default. Verify count against Phase 0.
- Remove the separate notes UI and API once migrated. Drop the old notes table in a later migration, after a backup.
- The floating add button: plain text creates a note save, a URL creates a link save.

**Done when:** every note is a save, the old notes feature is gone, and notes show up in search and lists like any other save.

Status: done. Notes in the [log](log.md#o2-orbit-notes-become-saves-orbit-independent).

**Follow-up, O2b (orbit, before M2):** migrate the 19 note quests (left in `quests` by O2) into note saves. O2 isn't done until O2b is done. Status: done, so O2 is done too. Notes in the [log](log.md#o2b-note-quests-become-note-saves-orbit).

### T1: D-Terra library + data model (evolve)

Exercise library:

- Seed only from exercises that appear in my Strong history (expected 30 to 50). Never import a full dataset.
- Strong names look like `Bicep Curl (Dumbbell)`. Each name is its own exercise. Equipment variants stay separate, no grouping.
- Enrich each one from free-exercise-db (Unlicense, public domain): instructions and the two still images, shown alternating about once a second as a pseudo-animation. Write a line by hand where there's no match.
- Store `source` on each exercise (imported vs hand-written).
- Exercises use client-generated UUIDs, so new ones can be created offline (needed in T4).

Tracking types (decide which input boxes a set shows):

- `weight_reps`: weight, reps, RPE (e.g. Hammer Curl)
- `distance_time`: distance, minutes + seconds, RPE (e.g. Treadmill, Rowing, Indoor Cycling)
- `time`: minutes + seconds, RPE
- `reps`: reps, RPE

Tables (prefix `gym_`): `exercise`, `session` (status: draft / in_progress / submitted, source: coach / repeat / manual), `session_item` (exercise, order, status: done / skipped / swapped / added, skip reason, coach note), `set` (target values, actual values, RPE, completed_at).

- Cardio isn't special. A session can hold zero, one or several cardio items, and more can be added mid-session.
- Keep the existing Strong import. It becomes the way to backfill history into the new tables.

**Done when:** my Strong history is in the new tables and every exercise in it has a library entry.

Status: done, merged PR #15. Notes in the [log](log.md#t1-d-terra-library--data-model-evolve).

### T2: D-Terra logger, online first (evolve)

- Opens today's session (a draft from the coach, or one I start myself).
- **"Repeat last session"** button: copies the most recent session's exercises with last time's numbers as targets. No AI, works offline once T4 is done. This is the fallback when I forget to ask the coach or have no signal.
- Each set row: input boxes for its tracking type. The placeholder is **today's target**. Below it, a small line shows what happened last time, or the coach's note if there is one.
- The check button with empty boxes accepts the target. One tap for a set that went to plan.
- **Swap** an exercise (machine busy): opens the exercise library, recently used first, with search. The original is marked swapped, not skipped.
- **Add** an exercise or an extra cardio item: same picker. "New exercise" creates one on the spot with just a name and tracking type. Details get filled in later (T5).
- **Skip** an exercise: one tap. No reason asked during the workout.
- Big tap targets, usable one-handed. Rest timer is a later nice-to-have.
- Move all readers to `gym_*` and remove the mirror writes to `workout` / `workout_set`.
- UI name: **D-Terra**.

**Done when:** I log a full real session in Evolve instead of Strong.

Status: merged PR #20. The real-session check happens whenever I next go to the gym, and doesn't block later phases. Notes in the [log](log.md#t2-d-terra-logger-online-first-evolve).

### T3: Evolve public + D-Terra coach via MCP (evolve)

Claude (in my health-plan project) is the coach for V1. Evolve exposes a remote MCP server, added to Claude as a custom connector. Flow: "I'm going to the gym, build today's workout" → Claude reads history and context → writes a draft session to Evolve → I open D-Terra and log it.

Making Evolve public (first part of this phase):

- Remove the Tailscale-only gate. Serve Evolve and its MCP endpoint over HTTPS on the standard port (Claude can't use a URL with a non-standard port).
- Sign-ups closed: `SIGNUPS_ENABLED=false` by default, blocked in a user-create database hook. (Orbit doesn't do this yet: it uses better-auth's `disableSignUp`. See O3 in the log.)
- Turn on better-auth's rate limiting for sign-in and other auth routes.
- Check that no API route works without a session.

MCP auth:

- better-auth's MCP plugin makes Evolve the OAuth server. When adding the connector, Claude detects OAuth and I sign in with my Evolve account. No shared secrets or API keys.
- Check it works from the Claude mobile app, since that's where I'll ask from.

Tools (coarse, few, Evolve does all validation):

- `list_exercises`: library with IDs and tracking types.
- `get_workout_history(from, to, exerciseIds?)`: sets, targets vs actuals, RPE, skips and skip reasons.
- `get_recent_context`: days since last session, recent sleep, any health events (e.g. migraine) logged today or yesterday.
- `create_workout(date, items)`: writes a **draft** session. Rejects unknown exercises and targets that don't fit the tracking type. Each item has a `note` for Claude's reasoning (e.g. "+2.5kg, hit 12 reps on every set"), shown under the exercise name in T2.
- `update_workout(sessionId, changes)`: edit a draft ("swap the leg press, it's always busy on Tuesdays").

Rules:

- Write tools are safe to retry (an idempotency key per call), so a repeated call never creates two sessions.
- Tool names stay functional (`gym_*` or similar). Tool descriptions mention D-Terra so "build my D-Terra workout" works naturally.
- Health events come from their own field, not bundled into everything, so they can be switched off without losing the rest.
- The current gym plan lives as a **document in the Claude project**, updated whenever it changes, not buried in chat history. Every new chat then starts from the current plan.

**Done when:** Evolve is reachable without Tailscale and locked down, and asking Claude on my phone for today's workout produces a draft in D-Terra that I'd log without editing.

Status: done (19 Dec 2026). T3a (public, locked down) merged PR #21 and is live (16 Dec 2026); the go-live steps are in [deploy-public.md](../deploy-public.md). T3b (MCP server and the five tools) merged PR #33 and is live (19 Dec 2026); setup and testing in [docs/mcp.md](../mcp.md). Follow-ups: the coach can add new exercises (PR #34), and their details are filled in by a daily Action (PR #35). Each draft carries the coach's reasoning (PR #39). Claude registers with CIMD, so dynamic registration is off (PR #39). "Done when" met: a draft from Claude on the phone was right without editing. Notes in the [log](log.md#t3a-evolve-public-locked-down-evolve) and [for T3b](log.md#t3b-d-terra-coach-via-mcp-evolve-19-dec-2026).

### T4: D-Terra offline, PWA + local persistence (evolve)

- PWA: service worker caches the app's code so Evolve opens with no signal. Installed to the iPhone home screen (Safari may clear stored data for sites not visited for a while; home-screen apps are the safer place).
- Local persistence with TanStack DB (0.6+ has persistence; browser SQLite via OPFS). Stored on the phone: exercise library, recent sessions, today's draft. Small enough to keep entirely local.
- Flow: ask the coach before the gym (online) → draft syncs to the phone → log everything offline → syncs after.
- Offline changes (sets, swaps, adds, new exercises) go into an ordered queue, sent when the connection returns. One user on one phone, so no conflict handling beyond "apply in order".
- "Repeat last session" works fully offline.
- Test early on the actual iPhone in airplane mode, including OPFS support in Safari.

**Done when:** a full session logged in airplane mode syncs correctly afterwards, and the app opens with no signal.

Status: deferred (19 Dec 2026). The gym has wifi. Scoping notes for later:

- T2 already made it easy: ids are made on the phone, every call is safe to send twice, and the logger sends calls in order.
- Storage: plain IndexedDB was recommended over TanStack DB with SQLite in OPFS (pre-1.0, about 1 MB, and a logger rewrite). The data is tiny.
- TanStack Start has no official offline support, and the common PWA plugin is reported to break production builds. A hand-written service worker, with D-Terra routes rendered in the browser, was the plan.
- Starting a workout offline needs a server input that takes the whole workout with ids made on the phone.
- Suggested split: T4a opens offline and shows cached data; T4b logs offline and syncs.

### T5: D-Terra post-workout skip reasons (evolve)

Scoped down on 19 Dec 2026 to skip reasons only. One PR, about 3 hours.

- After "Finish workout", if any skipped exercise has no reason, D-Terra opens a review screen instead of the day page. Each one gets tap chips: Equipment busy, Short on time, Pain, Unwell, Other. Quick, one screen.
- "Done" saves the answers. "Skip review" marks the rest **Carry over**, never failure.
- Both ways an exercise ends up skipped count: tapping Skip mid-workout, and finishing with no checked sets (submit marks it skipped).
- Finishing an edited workout again asks only about skips that still have no reason. Unskipping an exercise clears its reason (already the case).
- The workout page shows the reason next to each skipped exercise.
- No migration: `gym_session_item.skip_reason` exists and nothing writes it yet. Values (zod-checked): `equipment_busy`, `short_on_time`, `pain`, `unwell`, `other`, `carry_over`.
- The coach: `gym_get_workout_history` already returns `skipReason`. Its description lists the values and says carry over means plan it again soon.
- Checks: unit tests for the values and which items need a reason; the auth surface check for the new server function; a browser run (finish with skips, pick a chip, "Skip review" marks the rest carry over).

**Done when:** skipped exercises always end up with a reason or an explicit carry-over.

Status: done (19 Dec 2026), merged PR #42. The review is its own page (`/gym/session/$id/review`). "Done" marks anything left unpicked carry over, so there's no dead end. The reason shows on the logger's skipped card and in the session summaries (day page, history, D-Sol). Changing a reason later means un-skip, skip and finish again. Notes in the [log](log.md#t5-d-terra-skip-reasons-evolve-19-dec-2026).

Already covered, nothing to build: cardio targets are last time's numbers with no auto-progression ("Repeat" copies them), and new exercises get their details from the exercise-details Action (PR #35).

Deferred (19 Dec 2026, not enough cardio logged yet): a cardio trend view per machine (distance, time and pace over recent sessions; pace per 500 m for rowing, per km otherwise). It would add a chart package (`@mantine/charts` was the suggestion).

### R1: Evolve report export, JSON (evolve)

Changed on Dec 19, 2026: a manual export, not an MCP tool. Why: a report only needs to reach Claude now and then. With an export, I build it myself for the dates I pick and share it in a Claude chat when it's needed, instead of Claude pulling reports through the connector. The MCP server stays the D-Terra coach only. (Was: `get_report(range, sections)` on the MCP server.)

- An export option in Evolve: pick a **start date** and an **end date**, get the report as a JSON file to attach or paste into a Claude chat.
- Sections like sleep, food, workouts.
- Aggregates and summaries, not raw rows, so the file stays small.
- Health events and medication stay in their own section, left out unless I choose to include them, so they can be switched off on their own.
- No report tool on the MCP server.
- The report is built by plain server code, apart from the export screen, so Nova can reuse it later.
- Decided in the detailed plan (Dec 19, 2026): the export is its own page, `/report`, from the user menu. Start and end dates (default: the last 30 days), at most 366 days. **Download** saves a JSON file; **Copy** puts the same JSON on the clipboard (easier on the phone). Two opt-in boxes, both off by default: **what I ate** (meal descriptions) and **health events and medication**. Expenses are left out (not in use).
- Sections: coverage (days filled, marked skipped, nothing logged), sleep, food, body (steps and weight), workouts (finished ones only), health (opt-in), and a row per week. A short `readme` in the file tells Claude what the numbers mean. Free-text notes are never included.
- Workouts: lifting lines carry reps and RPE ("2×12 @ 25 kg, 1×8 @ 27.5 kg · RPE 7.5"), not D-Terra's card line ("3 sets · top 25 kg"), so effort and progress can be read. Per exercise: first and last time and average RPE. D-Terra's cards are unchanged.
- Code: `src/lib/report.ts` builds the report from D-Sol's `daysInRange` (pure, tested, reusable by Nova); `getReport` in `src/server/report.functions.ts`.
- Same PR: medication names are stored lowercase (trimmed, spaces collapsed) from both the form and quick entry, so "Ibuprofen" and "ibuprofen" are one; the report groups older entries by the same rule. Dose stays as typed; typos out of scope.

**Done when:** I can export a JSON report for a date range, share it in a Claude chat, and get an answer to "how did my sleep and training look this month?" from it.

Status: done (Dec 19, 2026), merged PR #43. The export works end to end in the browser; the real Claude chat check and the iPhone check are still to do (loose ends). Notes in the [log](log.md#r1-evolve-report-export-json-evolve-dec-19-2026).

### L1: D-Luna quests in Evolve (evolve)

- Schema with `parentId` for sub-quests, ported from Orbit's Drizzle schema. No list membership (quests are de-linked from lists).
- Evolve's existing assistant learns quests ("remind me to call the dentist Thursday"). Port Orbit's Haiku parsing and Zod schemas into it.
- UI: today's quests sit next to D-Sol. Minimal. UI name: **D-Luna**.
- Port the reminder endpoint and web push into Evolve. Point the LattePanda cron at it. Leave Orbit's running until M2.
- Don't copy known Orbit bugs: orphan sub-quests in date-filtered views, reopening a cascade-completed parent, voice vs typed compound splitting, timezone in the parse prompt, UTC storage.

**Done when:** I can create, complete, and get reminded about a quest entirely in Evolve.

Status: **on hold** since Dec 19, 2026: quests stay in Orbit for now (why: see "Resume here"). Kept for when it comes back, from the detailed plan written that day:

- **Evolve has no web app manifest and no service worker.** The iPhone can't get web push without them, even from the Home Screen. L1 adds a manifest, a placeholder icon and a push-only service worker (no caching, so T4 stays separate). The Home Screen app keeps its own sign-in, separate from Safari.
- **Orbit stores due times as UTC instants**, with date-only quests at local noon, and filters days on UTC boundaries. D-Luna would store `due_date` and an optional `due_time` as said, and work out the instant in `APP_TIMEZONE` when it's needed.
- **Sub-quests never get their own date** (one level only): a day's list loads the parents, then their children, so none are orphaned. Reopening a parent reopens only the sub-quests completed with it (a `completed_with_parent` flag).
- **Quick entry** gets a `quest` kind (title, date and time as said, subtasks). One parser, so voice (L2) splits compound entries the same way. No timezone name in the prompt. Orbit's quest evals get ported.
- Decided: two PRs (L1a: table, quick entry, UI; L1b: push, manifest, service worker, reminder endpoint behind `CRON_SECRET`). No push for quests with only a date. Unfinished quests from earlier days show under a neutral "From earlier" group on today. No priority.

### S2: "Days left for" countdowns in D-Sol (evolve)

- Port Orbit's "Days left for" feature into D-Sol, with the same behaviour.
- Upcoming countdowns show on D-Sol's today view.

**Done when:** I can create and see countdowns in D-Sol without opening Orbit.

Status: on hold since Dec 19, 2026, with L1 (countdowns are Orbit events).

### M1: Switchover + parallel run (evolve + orbit)

- No data is carried over. Quests (with sub-quests), countdowns and remembrals are all quests in Orbit, and none of them move to Evolve. D-Luna and D-Sol's countdowns start empty. Notes are not affected (they became saves in O2).
- Old quests stay in Orbit's database until M2, and after that only in the backups.
- Before hiding anything: a read-only script lists Orbit's open quests and future countdowns (title, due/target date, notes), so I can re-enter the ones that still matter in D-Luna and D-Sol by hand. No writes.
- In Orbit, hide the quest and countdown UI behind a flag, read-only. Run both for about two weeks.
- Repoint the notch app, CLI and any other quest consumers.

**Done when:** two weeks pass with no need to open Orbit for quests or countdowns.

Status: on hold since Dec 19, 2026, with L1.

### M2: Remove quests, countdowns, remembrals from Orbit (orbit)

- De-link quests from lists (remove the membership rows).
- Delete quest, countdown and remembral code and UI. Remove Orbit's reminder endpoint.
- Before dropping the tables: copy the Phase 0 dumps off the other machine. They are the only other copy of the old quests.
- Drop the tables in a separate, later migration, after a fresh backup.
- Before dropping `quests`, stop if any non-deleted rows of type `note` remain. O2b soft-deleted the ones it moved, and each moved note is a save with the same id.

**Done when:** Orbit's schema and UI contain only saves (links and notes), lists of saves, and their supporting tables.

Status: on hold since Dec 19, 2026, with L1.

### C1: Cleanup, drop unused tables and columns (evolve + orbit)

- Evolve: drop the unused `workout` and `workout_set` tables (no reads or writes since T2).
- Orbit: drop the unused `quests.priority` column (unused since O6) and the empty `users.clerk_uuid` column, and `users.capture_token` (the plaintext capture token, unused since the security review: only its hash is checked; check `capture_token_hash` is set for every row that has a token first).
- Fresh backup of each database before its migration. One PR per repo.
- Confirm nothing references the dropped tables or column (grep, typecheck, tests) before writing the migration.

**Done when:** the dropped tables and columns are gone, and both apps' tests pass.

Since Dec 19, 2026, C1 no longer waits for M2 (on hold): none of its tables or columns go away with the quest tables.

### O3: Orbit auth, Clerk to better-auth (orbit)

- Swap the Hono auth middleware and the React client. Same rolling-session config as Evolve.
- Keep existing user ids: insert the better-auth user row with `id` set to the current Clerk user id. Verify better-auth accepts a preset id. If not, one UPDATE per FK column in a transaction.
- Non-browser clients (Go CLI, cron, notch app, future share extension) need API keys. Check better-auth's API key plugin, otherwise a small tokens table.
- Remove Clerk dependencies and env vars.

Email (Resend, free tier, HTTP API, own subdomain for Orbit). All sending goes through one `sendEmail()` function so an SMTP adapter can be added later.

- **Sign-ups closed by default.** `SIGNUPS_ENABLED=false` unless set. Block in a user-create database hook, so social or magic-link sign-in can't create users either.
- **First user (future self-hosters).** Allow sign-up when the user table is empty, or provide `bun run create-user`. (`bun run create-user` exists since O2, PR #20.)
- **Blocked sign-up alert** to `ADMIN_EMAIL`. Throttle it (at most one per hour, or a daily digest), or send a web push instead. Resend's free tier caps at 100 emails a day, so unthrottled alerts could block password resets. Attempted email and IP as plain text only.
- **Forgot password** via `sendResetPassword`. Same response whether or not the email exists. Turn on `revokeSessionsOnPasswordReset`.
- **Invites (later, 1 or 2 people).** Create the user myself, then send a "set your password" email through the reset flow. Reset tokens default to 1 hour, so allow re-sending or use a separate longer-lived invite token.

**Done when:** the Clerk account could be deleted without anything breaking.

Status: done before Phase 0, merged PR #16 (15 Dec 2026), follow-ups in PR #17. Not built: the blocked sign-up alert. Notes in the [log](log.md#o3-orbit-auth-clerk-to-better-auth-orbit).

### O4: Orbit read-only MCP (orbit, after O3)

A read-only MCP server, added to Claude as a second custom connector. Auth via better-auth's MCP plugin, same as Evolve.

Tools (all read-only):

- `search_saves(query)`: uses keyword search (AI search was removed in O2). Semantic search via pgvector is future scope.
- `get_save(id)`: full save (link or note), with summary and tags.
- `list_lists()`: lists, excluding flagged lists.
- `get_list_saves(listId)`: saves in a list.

Hiding saves from the MCP:

- New boolean column `filter_from_mcp` (default `false`) on both `saves` and `lists`.
- A save is **hidden** from every MCP response if either:
  1. the save itself has `filter_from_mcp = true`, or
  2. the save is in at least one list, and **every** list it's in has `filter_from_mcp = true`.
- So a save in a flagged list and an unflagged list is still shown. A save in no lists is shown unless it's flagged itself.
- Flagged lists never appear in `list_lists`, and `get_list_saves` on a flagged list returns nothing.
- The rule lives in **one** query helper that every MCP tool uses, including search (filter before ranking, so hidden saves can't leak through results). No tool queries saves directly.
- Unit tests for each case: flagged save; save only in a flagged list; save in flagged + unflagged lists; save in no lists; flagged save in an unflagged list (hidden).
- UI: a toggle on each save and each list ("Hide from Claude").

**Done when:** Claude can search and read my saves through the connector, and every hiding case above behaves as described in tests and in a real chat.

### L2: D-Luna voice quest creation (evolve, low priority)

- Port Orbit's voice flow (record → Sarvam STT → parse → preview, then confirm) into D-Luna.
- Fix the known issue while porting: Safari records mp4 and Chrome records webm/opus, which can make Sarvam STT fail.

**Done when:** I can create a quest by voice in Evolve on my iPhone.

Status: on hold since Dec 19, 2026, with L1.

### O5: Orbit UX pass (orbit)

Orbit is used every day, and many small things get in the way on the phone. Known on Dec 19, 2026:

- Saving a link from "Choose lists" ("Save bookmark") saves it but leaves the quick-add sheet open. It should close when that was the last card.
- In the list picker, the search box is at the top of a sheet that fills most of the screen, far from the thumb. On phones it moves to the bottom, just above Done and Save.
- The quick-add sheet has no close button on phones (only swipe down or tap outside). Add one.

Then a walkthrough of the main phone flows at phone width (quick add, saves, lists, a save's details, the week board). Everything else found goes in a list, and I pick what's fixed in this PR.

**Done when:** the three known problems are fixed, and the walkthrough's picked fixes are in, checked at phone width.

Status: done (Dec 19, 2026), orbit PR #33. All nine walkthrough findings were picked. Still to check on the iPhone: the list search at the bottom with the keyboard open. Notes in the [log](log.md#o5-orbit-ux-pass-orbit-dec-19-2026).

### O6: Orbit quests, todos and events only (orbit)

- Only todos and events can be created: quick add, the quest form, voice and the AI parser. Notes, dailies and memories can't be created, and the memories timeline page goes. Their existing rows stay in the database, hidden from every view. Nothing is deleted.
- Priority is removed from the forms, the cards, the parser and the API. The column stays, unused, until C1.
- Unfinished quests from earlier days show under a neutral "From earlier" group on today: no red, no counts, no "Move them to today?" prompts.
- A quest with only a date gets no push. Date-only quests are stored at local noon today, so the reminder cron can't tell them from a real 12:00 quest: a new `all_day` flag (a migration that only adds a column). Existing quests count as timed, so an open future quest at noon still reminds once.

**Done when:** only todos and events can be made, priority is gone from the app, earlier unfinished quests show neutrally on today, and a date-only quest never sends a push.

## Open questions

None blocking. Decided on 16 Dec 2026: Evolve goes public (T3), no calendar push, notes become a save type in Orbit (O2), quests are de-linked from lists, voice quest creation moves to Evolve at low priority (L2), remembrals are removed for now, "Days left for" moves to D-Sol (S2), quests, countdowns and remembrals are not migrated (Evolve starts empty, M1), Orbit gets a read-only MCP with per-save and per-list hiding (O4). Decided on Dec 19, 2026: Evolve's reports are a manual JSON export with a start and end date, not an MCP tool (R1).

## How to run this with Claude Code

- Run one Claude Code session in the parent folder that holds both repos (`evolve-ts` and `orbit`).
- Only the parent folder's `CLAUDE.md` imports this plan. Neither repo's `CLAUDE.md` imports it.
- Run `/clear` between phases.
- Run git, gh and tests from inside the repo being changed.
- Tracker updates (and `docs/plans/log.md`) go in the Evolve repo, including for Orbit phases.
