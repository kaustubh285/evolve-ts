# Orbit + Evolve: phase log

Status notes from finished phases, moved out of [the plan](orbit-evolve-split.md) so it stays short. The plan keeps a one-line status for each phase and links here.

## Phase 0: Freeze and baseline (both repos)

Status (16 Dec 2026): done.

- Done: `pre-split` tags pushed (evolve `2efb0b2`, orbit `e6fbfda`). No open PRs in either repo (Orbit's ImgBot PR #2 closed). Both Neon DBs dumped with `.local/backups/backup-prod.sh` (16 Dec 2026, on the other machine). Orbit's production Postgres is version 15.
- Counts filled in (in the plan's Phase 0 section). Evolve's production Postgres is version 19 (its local docker-compose still uses postgres:15).
- Skipped on purpose: Orbit's `pre-split` Neon branch. The dump covers the backup.
- Already failing on main before Phase 0 (not fixed yet): evolve `biome check` (formatting in 13 files, lint passes); orbit-api typecheck (tsconfig lists `node` types, `@types/node` not installed); orbit's "AI evals" CI check (no `ANTHROPIC_API_KEY` secret).

## S1: D-Sol re-entry (evolve, independent, small)

Status (16 Dec 2026): done on branch `d-sol-re-entry` (commit `ce84a34`), draft PR #14, not merged. Checked locally with a 3-day gap: Home shows the stats, then today, and nothing about the gap. The D-Sol list shows the gap days as neutral "Nothing logged" cards. Skipping a range works, and days that have data are left alone. Skipped state is `check_in.skipped_at` (migration 0007). There's no steps/sleep sync yet, so a missed day shows what's already logged (workouts, health events, meals, medications).

Update: PR #14 has since been merged.

## O1: Orbit DB portability (orbit, independent)

Status (16 Dec 2026): done on branch `chore/o1-db-portability`, draft PR #19, not merged. Compose uses `pgvector/pgvector:pg15`, not pg17, to match Orbit's Neon (Postgres 15); existing local volumes keep working. Host port is `ORBIT_DB_PORT` (default 5432) so Orbit's and Evolve's local DBs can run at once. Migration 0021 enables `vector`. No driver change was needed (already `node-postgres`). Checked locally: `db:up`, migrate, and the API runs; all 22 migrations and the API tests pass on a fresh pgvector container.

Update: PR #19 has since been merged.

## O2: Orbit notes become saves (orbit, independent)

Status (16 Dec 2026): done on branch `feat/o2-notes-as-saves`, draft PR #20, not merged. Saves have a `type` (`link` / `note`) and `content` (Tiptap HTML), migration 0022. Changed from the plan: notes get no AI at all (no enrichment, no auto-list, skipped by backfill); the 19 existing note quests were not migrated (left in `quests`, no longer shown); Spotlight keeps AI parsing, and note cards become note saves (plain text doesn't default to a note while quests still live in Orbit). AI search was removed from the app in the same PR (AI is for enrichment only); search is plain keyword matching on the Saves page. Also in PR #20: `bun run create-user` (like Django's `createsuperuser`): asks for email and name, and in local dev a hidden password, so a local account needs no reset email; passwords are refused in production. This covers O3's "first user" `create-user` option.

Update: PR #20 has since been merged.

## T1: D-Terra library + data model (evolve)

Status (16 Dec 2026): done on branch `d-terra-library`, PR #15, not merged. The history lands in production when patch `0002-gym-backfill-from-workouts` runs on deploy. Its log lists every exercise and flags any without library details.

- Tables `gym_exercise`, `gym_session`, `gym_session_item`, `gym_set` (one migration, `0008_d_terra_gym`). Mirrored history is sessions `submitted` / `manual`, items `done`, and sets with actuals only. `workout.quality` goes to `gym_session.quality`. The deprecated `cardio_*` columns become one extra cardio item, unless the sets already log that exercise. The item-to-exercise FK is deferred to commit (a hand-written line at the end of 0008), so deleting a user works. Exercise names are unique per user ignoring case and spacing.
- The old `workout` / `workout_set` tables stay, because D-Sol, Home and the Workouts page still read them. Every write to them (Strong import, the old form, delete) also writes `gym_*` in the same transaction (`server/gym.db.ts`). T2 moves readers over and removes the mirror.
- Exercise names: 18 distinct in Strong (pasted 16 Dec 2026), not the 15 from Phase 0. All 18 are mapped by hand in `lib/gym/exercise-mapping.ts` to free-exercise-db entries, plus Bicep Curl (Barbell) from an older Strong export (19 in all). None needed a hand-written line. Weak matches: Seated Leg Press uses the 45-degree sled images, and Chest Fly is the pec deck (Butterfly).
- `bun scripts/gym-build-catalog.ts` regenerates `lib/gym/exercise-catalog.json` and the images in `public/gym/exercises/` (38 JPGs, committed so the app needs no network). Every catalog exercise is in the library for every user, logged or not: patch 0002 seeds them, and each library load adds any that are missing. Tracking types are set by hand in the mapping (cardio is `distance_time`, everything else `weight_reps`). An exercise created before its name was mapped gets its details and tracking type the next time it's saved or the library loads.
- Read-only library page at `/gym/library` ("D-Terra library"), linked from the Workouts page. Images alternate once a second, or stay still with reduced motion.
- Checked: 48 unit tests. Rolled-back DB checks of import, backfill re-run, edit, delete, out-of-order sets, quality and legacy cardio, catalog seeding, case-only duplicates, and user deletion. Signed in locally, a Strong import followed by opening the library shows all 19 exercises with images.
- After deploy: check patch 0002's log for `NO LIBRARY DETAILS` lines. There should be none. Any that appear need a line in the mapping.
- Left for later: an exercise not in the catalog keeps the tracking type guessed the first time it's logged (T5 fills in details for new exercises). Optional hardening of `gym-build-catalog.ts`: pin free-exercise-db to a commit (it reads `main` today) and reject files that aren't JPEGs. The images were checked by hand (16 Dec 2026).

Update: PR #15 has since been merged.

After-deploy check (16 Dec 2026, read-only query on production): patch 0002 ran at 11:12 UTC on the PR #15 deploy. 3 workouts became 3 gym sessions and 35 workout sets became 35 gym sets. `gym_exercise` has 41 rows (the catalog plus logged exercises). The deploy's log wasn't found, so the `NO LIBRARY DETAILS` check is still open: `SELECT name FROM gym_exercise WHERE source IS NULL` lists any exercise without library details.

## T2: D-Terra logger, online first (evolve)

Status (16 Dec 2026): merged, PR #20 (branch `t2-d-terra-logger`). The deploy runs migration 0009. "Done when" (a real session logged in Evolve instead of Strong) is still to check after the deploy.

- Migration `0009_d_terra_logger`: item status `planned` (in a draft or in progress, not done yet), `gym_session_item.replaces_item_id` (a swap points back at the busy item, which becomes `swapped`), and `gym_session.source_url` with a unique index per user, so Strong re-imports dedupe on sessions. A hand-written UPDATE at the end copies each imported workout's link onto its session.
- Logger at `/gym/session/$id`. `/gym` opens today's open session, or today's page (`/gym/$date`: Repeat last session, Start empty session, plus what's already logged). Past dates work the same way, which replaces the old "add a past workout" form. History and the Strong import moved to `/gym/history`. `/workout` and `/workout/$date` redirect. Nav label: D-Terra.
- One server call per action (start, begin, add or swap item, skip, save set, add or remove set, update, submit, delete). Ids are made on the phone and every call is safe to send twice, so T4 can queue them as they are. The logger updates the screen first, then sends calls one at a time in order, and reloads from the server only once the queue is empty.
- Rules (`lib/gym/logger.ts`, unit tested): the check button with empty boxes saves the target. At submit, planned with a finished set becomes done, added stays added, and either with no finished set becomes skipped (no reason: T5 asks). Repeat copies the last submitted session minus swapped-out items, with each exercise's own last finished sets as targets, so an exercise skipped last time gets the numbers from the time before.
- A draft stays "Not started" until it's started: the "Start workout" button at the top of the logger, or checking the first set. Either sets in progress and the start time (the duration counts from it).
- The coach note shows once under the exercise name, not under every set. The "last time" line shows under each set.
- Readers moved: D-Sol, Home and the history read `gym_*`, drafts left out. D-Sol keeps calling them `workouts`. The mirror is gone. `mirrorWorkout` stays (with its T1 name) only because patch 0002 imports it, and that patch has already run, so it isn't edited.
- Gotcha: inside a `sql` subquery on a single-table select, Drizzle can leave column names unqualified, so `"item_id" = "id"` compared `gym_set` with itself. It made every item "skipped" at submit until the rolled-back checks caught it. Write the table names out in such subqueries, or use a separate query.
- Checked: 63 unit tests, lint, typecheck. Rolled-back DB checks (`.local/verify-gym-t2.ts`): import and re-import, repeat, resends, accept target, wrong boxes rejected, swap, skip, add and remove set, submit and resubmit, last time, delete, another user refused, the 0009 backfill, user deletion. A headless phone-sized browser run against a local dev server: import, repeat, Start workout, accept and type over targets, swap, skip, new exercise, reload, finish, D-Sol, history, the `/workout` redirect, and the next repeat. No console errors.
- Left for later: drop `workout`, `workout_set` and `gym_session.legacy_workout_id` in a later migration, after a backup. Un-skipping an added item brings it back as planned, so it ends up "done", not "added". No way to remove an exercise from a session (skip it, or swap it). Rest timer. Session quality isn't in the logger.

## T3a: Evolve public, locked down (evolve)

Status (16 Dec 2026): merged PR #21 and live on a custom domain (Railway, Cloudflare DNS only). All of [deploy-public.md](../deploy-public.md) is done, including the Tailscale cleanup (variables, volume, machine, auth key). T3 is split in two: T3b (the MCP server) is next.

- Production checks after going live: sign-up with a new email gets `403`; 6 wrong sign-ins, each with a different faked `X-Real-IP`, got `429` from the 5th on (one earlier try counted), so Railway's edge replaces a client-sent `X-Real-IP` and the per-IP limit can't be dodged; the deploy log shows `[selfcheck] OK`.
- Go-live gotchas: Railway's CNAME check stays pending while the Cloudflare record is proxied (orange cloud), because the name then resolves to Cloudflare IPs. Opening the `*.up.railway.app` CNAME target directly shows "Not Found", which is normal (Railway routes by host name). The sign-up check must use a new email: an existing one gets `422` before the user-create hook runs.
- Forgotten password: production sends no reset emails, and the old sessions belonged to the `ts.net` address. `bun run set-password <email> [--commit]` (PR #22) sets a new password straight in the database, typed hidden, and signs out every session. Dry run by default, needs only `DATABASE_URL`. Its first version crashed at the prompt in a real terminal (a variable declared below the top-level code that used it; the piped test never reached that path); fixed and tested in a pseudo-terminal. Reset emails (Resend) are still the long-term fix.

- Sign-ups: `SIGNUPS_ENABLED` (default false) is checked first in the user-create hook, so every way of creating a user is refused while it's off, allowlisted or not. When it's on, `ALLOWED_EMAILS` still applies. The login page only offers "Sign up" while they're open (`signupsOpen`, a public server function returning a boolean).
- Rate limits: rules for sign-in, sign-up, password reset (request and token), change password and email, and verification email, all in `src/lib/auth.ts`, in memory (one container). The client IP now comes from `CLIENT_IP_HEADERS` (default `x-real-ip`, which Railway's edge sets). `TRUSTED_PROXIES` is gone: it fit `tailscale serve`, and Better Auth returns no IP at all for a multi-hop `X-Forwarded-For` unless every proxy is listed, which would put every visitor in one bucket.
- Railway's docs don't say whether a client-sent `X-Real-IP` is replaced. Step 10 of the deploy doc checks it in production with 6 faked IPs.
- Audit: every data server function already used `authMiddleware`. Public on purpose, and listed with reasons in `src/lib/auth-surface.ts`: `hasSession` (boolean), `getViewer` (null when signed out), `signupsOpen` (boolean), and Better Auth's `/api/auth/*`. Nothing needed fixing. `CRON_SECRET` and `NTFY_BASE_URL` are in `env.ts` but no cron route exists.
- Tests, two layers. `src/lib/auth-surface.test.ts` (unit) fails if a `createServerFn` lacks `authMiddleware` or a server route appears, unless listed. `scripts/check-auth-surface.ts` (new CI job "Auth surface") starts the production build and, with no cookie, calls every server function in the build's manifest, opens every page, calls Better Auth endpoints that need a session, tries an allowlisted sign-up, and checks the 6th sign-in from one IP gets 429. Both were checked by removing `authMiddleware` from `getSessionRange`: both failed, as they should.
- Gotcha: TanStack Start refuses cross-site server function calls with a plain 403 before any auth runs, so a test without a same-origin `Origin` header passes for the wrong reason. An unauthenticated call to a protected function answers 200 with a serialized redirect to `/login`, and the middleware runs before input validation.
- Tailscale removed from `scripts/start.sh` and the `Dockerfile`. Railway now health-checks `/api/auth/ok`. `scripts/test-tailnet-local.sh` became `scripts/test-docker-local.sh` (the production image on localhost with a throwaway Postgres 19).
- Local dev: sign-ups are now closed there too. Set `SIGNUPS_ENABLED=true` in `.env.local` to create a local account.
- Checked: lint, typecheck, unit tests, the auth surface check against a local production build (63 checks), sign-ups opened (allowlisted email 200, other 403), and the Docker image on localhost (migrations, self-check, `/` redirects to `/login`).

## O3: Orbit auth, Clerk to better-auth (orbit)

Status (16 Dec 2026): done before Phase 0 started, in Orbit PR #16 (merged 15 Dec 2026), with review follow-ups in PR #17. No Clerk package, env var or code is left; the nullable `users.clerk_uuid` column is the only trace. So the Clerk account can be deleted.

- **User ids: kept, but not the Clerk ids.** Orbit already had its own `users.id` (UUID), with the Clerk id in `users.clerk_uuid`. Migration `0020_better_auth` copies each `users` row into `auth_users` with the same `id`, so no foreign key changed and the preset-id question never came up. `users` stays next to `auth_users` for now: a user-create hook gives each new auth user a matching `users` row, and better-auth's `/update-user` is disabled because names are still read from `users`. Phasing out `users` is still to do.
- **Sessions:** bearer tokens, not cookies (the frontend and API are on different origins). Sliding expiry, 30 days from last use.
- **Non-browser clients: no API keys.** Neither better-auth's API key plugin nor a tokens table was added. The cron endpoint (`/cron/quest-reminders`) checks a shared `X-Cron-Secret` header. Other clients use the per-user capture token that predates O3 (`x-capture-key`, shown and rotated on the admin page), which only works on `POST /saves`, `GET /lists`, `POST /saves/resurface` and `GET /quests`. The notch app doesn't call Orbit yet (its Orbit tab is a placeholder, and its README plans per-device tokens in Keychain). The Go CLI wasn't checked.
- **Sign-ups closed differently from the plan.** better-auth's `disableSignUp`, not a `SIGNUPS_ENABLED` env var plus a block in the user-create hook. Only email and password sign-in is on, so nothing else can create users today. If social or magic-link sign-in is added, the hook-based block is still needed.
- **Blocked sign-up alert: not built.** No `ADMIN_EMAIL`, no alert, no throttle. A blocked sign-up gets better-auth's normal rejection and nobody is told.
- **Email (Resend): live.** Password-reset emails are being delivered in production (confirmed 16 Dec 2026). `RESEND_API_KEY` is required, so the API won't start without it. Sent from the main domain, not an Orbit subdomain. All sending goes through one `send()` in `lib/email.ts`. Emails: password reset, a notice when the password changes, and a notice on every new sign-in (not in the plan).
- **Forgot password:** as planned. Same response whether or not the email exists, `revokeSessionsOnPasswordReset` is on, and reset emails are capped at one per user every 2 minutes (in memory, since the API is one instance).
- **First user and invites:** `bun run create-user` (O2, PR #20). With no password, the person sets one with "Forgot password", which also covers invites for now. Reset links still expire after 1 hour, and there's no separate invite token.
- **Left for later:** iOS (Capacitor) sign-in gets a 403 until `capacitor://localhost` is a trusted origin (native app is a non-goal for now).

## Chore: Evolve CI + Postgres 19 (evolve)

Status (16 Dec 2026): done on branch `chore/ci-postgres-19`, PR #17.

- CI added (`.github/workflows/checks.yml`, same pinned actions as Orbit's). Job "Lint, typecheck, tests": `bun run check`, `tsc --noEmit`, `bun test`. Job "Migrations on Postgres 19": applies every migration to an empty `postgres:19` with `scripts/migrate.ts`, the same way the container does on start. Not yet required by branch protection on `main`.
- Fixes the `biome check` failure noted in Phase 0. Drizzle's generated `src/db/migrations/meta` is now ignored by Biome (Drizzle rewrites it on every `db:generate`); 7 source files reformatted, whitespace and import order only.
- Local docker-compose moved from `postgres:15` to `postgres:19`, matching production. Postgres 18+ images keep data in `/var/lib/postgresql/<major>/`, so the volume is mounted at `/var/lib/postgresql` (mounting `.../data` makes the container refuse to start). New volume `postgres19_data`; Postgres 19 can't read 15's data files, so local data starts empty. After pulling: `docker compose down`, `docker volume rm evolve-ts_postgres_data`, `docker compose up -d`, then `bun run db:migrate`. Done on this laptop (16 Dec 2026).

## Chore: Orbit CI (orbit)

Status (16 Dec 2026): done on branch `chore/orbit-ci`, orbit PR #21. All checks pass.

- Fixes the orbit-api typecheck and "AI evals" failures noted in Phase 0.
- New "Typecheck" CI job for orbit-api, client and orbit-frontend. The root `bun run typecheck` script was broken (`bun --cwd X run` only printed usage) and now runs all three.
- "AI evals" skips with a notice when the `ANTHROPIC_API_KEY` secret isn't set. Adding the secret turns the evals back on with no workflow change.
- Adding `@types/node` revealed 32 more errors. 25 came from orbit-api's `NodeNext` module setting (it needs `.js` on relative imports); orbit-api now inherits `Bundler` from the base tsconfig. The other 7 were fixed in code, including two real bugs: Reddit saves with a post date failed to store (the scraper returned a string where Drizzle needs a `Date`), and `PATCH /saves/{id}` with `tags: null` failed on the `NOT NULL` column (null now clears the tags).
- Branch protection isn't available on Orbit (private repo on the free plan), so failing checks don't block merges. The workflow comment that said they were required was wrong and is corrected.

## O2b: note quests become note saves (orbit)

Status (16 Dec 2026): done. Script in orbit PR #22 (merged), plus a fix committed straight to orbit `main` (`36d8817`) so it runs with only `DATABASE_URL`. It first failed in production because it loaded `src/env.ts`, which needs every app env var. Run in production on 16 Dec 2026: dry run, then `--commit`.

- `bun run migrate:note-quests` (orbit-api). Each non-deleted note quest becomes a `note` save with the same id, title, owner, `createdAt` and `updatedAt`. `body` becomes `content` (HTML kept; plain text would become escaped paragraphs). Notes never go to AI. List links are copied. The note quests are soft-deleted, not removed. One transaction; dry run by default (rolled back); rerunning finds nothing.
- Production result: 19 note quests, 19 note saves created, 2 list links copied, 19 quests soft-deleted, 0 missing. 18 had HTML bodies, 1 was empty (now a title-only note), none were plain text, none archived.
- M2's check now looks for non-deleted `note` rows, since the moved ones stay as soft-deleted rows until `quests` is dropped.

## Security review: Evolve auth hardening (evolve, 18 Dec 2026)

A review of both apps' auth before T3b (Evolve and Orbit, read-only, nothing sent to production) found no way into either app's data without signing in. Evolve's findings, all fixed in this PR:

- **The password was the only lock.** Added two-factor sign-in (Better Auth's `twoFactor` plugin, TOTP plus 10 backup codes), set up from the new "Account and security" page. It turns on only after the first code is verified. Also on that page: change password (signs out other devices) and "sign out other devices".
- **Only per-IP limits on guessing.** Added a per-email lockout (`src/lib/sign-in-guard.ts`): 10 wrong passwords in 15 minutes lock that email for 15 minutes, whatever the IP. Two-factor codes have the plugin's own limits: 5 wrong codes end a sign-in attempt, 10 in a row lock it for 15 minutes. Trade-off: someone guessing on purpose can keep the owner locked out 15 minutes at a time, and the alert says so (each kind of alert at most once an hour per email, so a day of guessing isn't a flood).
- **No alerting.** Every new sign-in, a correct password waiting for its code, 5 failed sign-ins and every lockout go to an ntfy topic (`SECURITY_NTFY_TOPIC`, `src/lib/security-alerts.ts`). No health data in them.
- **Unused Better Auth endpoints were reachable** (`/verify-password` with the loose 100/min limit, password reset that made tokens and sent nothing, social sign-in, update-user, delete-user...). Now an allowlist (`src/lib/auth-routes.ts`) answers 404 for anything the app doesn't use, before Better Auth runs. Better Auth's `disabledPaths` was not enough: it matches exact paths, so `/reset-password/:token` stays open. Sign-up is closed the same way while sign-ups are closed, so the 422-vs-403 answer no longer tells whether an email has an account.
- **`TRUSTED_ORIGINS` wildcards also match other domains**: Better Auth's `*` matches dots, so `http://192.168.*:3000` trusted `http://192.168.attacker.com:3000`. Production now refuses to start with a wildcard there, or with a `BETTER_AUTH_SECRET` under 32 characters.
- **No security headers.** HSTS, `frame-ancestors 'none'`, `X-Frame-Options`, `nosniff`, Referrer-Policy, COOP, Permissions-Policy on every response (nitro `routeRules` in `vite.config.ts`). No script CSP yet: TanStack Start's inline scripts need nonces.
- **Health text in errors and logs.** `QuickEntryParseError` no longer embeds the model's answer, and patch 0001 logs counts instead of meals and medication names.
- **AI cost with a stolen session.** Quick entry is capped per user (30 per 10 minutes, 200 a day, `src/server/ai-limit.ts`). The real backstop is the monthly spend limit in the Anthropic console.
- **Infra.** The container runs as the `node` user, base images are pinned by digest, Dependabot watches bun, Docker and Actions, and checks run on every push to main too.
- **No way back from a lost phone without the backup codes.** `bun run set-password <email> --disable-two-factor [--commit]` now also turns two-factor off.
- The two-factor secret is encrypted with `BETTER_AUTH_SECRET`: rotating that secret makes two-factor unusable. Rotate it before turning two-factor on, or turn two-factor off first.
- Minimum password length is now 12 (sign-in still accepts older shorter ones). `CRON_SECRET` (unused) is gone; `NTFY_BASE_URL` is used by the alerts.

Checked: the auth surface script (CI) now also expects 404 from the closed endpoints, the per-email lock (11 tries from 11 IPs), and the headers: 84 checks pass against a local production build. A browser run covered turning two-factor on (wrong code refused), signing in with a code and with a backup code (a used backup code is refused, no session exists before the code), new backup codes, turning it off, and changing the password. The production image ran locally as uid 1000 with migrations and patches.

Steps for the owner (in the PR): before merging, make sure `BETTER_AUTH_SECRET` in Railway is at least 32 characters (rotate it now if not) and `TRUSTED_ORIGINS` isn't set. After merging, set `SECURITY_NTFY_TOPIC`, turn on two-factor from the account page, and require the checks in branch protection.

## Security review: Orbit auth hardening (orbit, 18 Dec 2026)

Same review as Evolve's above. No way into Orbit's data without signing in. Orbit's findings, fixed in its own PR (two-factor sign-in is left out for now: Orbit's frontend is on another origin and uses bearer tokens, and better-auth's two-factor step needs a cookie):

- **Sign-in had no rate limit in production.** Checked 18 Dec 2026: 5 quick wrong passwords all got 401, because better-auth only limits when `NODE_ENV` is `production`, and Render didn't set it. Rate limiting is now on explicitly, and the Dockerfile sets `NODE_ENV`. The same check showed that Render's edge (Cloudflare) refuses any request that carries its own `CF-Connecting-IP` (error 1000), so that header can't be faked and stays the IP source. It's `CLIENT_IP_HEADERS` (env), and a per-email lockout (10 wrong passwords in 15 minutes, 15-minute lock) works whatever the IP. The owner gets an email at most once every 6 hours per address, so deliberate lockouts can't use up Resend's 100 emails a day and block reset emails.
- **Reset links could be sent to any subdomain of the production domain**, localhost or the old Tailscale IPs. CORS and better-auth's trusted origins are now exactly `FRONTEND_ORIGINS` (required in production, https, no wildcards). The origin and CSRF checks are explicitly on, so they don't depend on NODE_ENV (better-auth skips them under "test", which is how the API tests now cover a refused reset redirect).
- **Protections depended on NODE_ENV**, which neither Dockerfile set: both now set it, and rate limiting is explicitly on. Unused better-auth endpoints answer 404 (allowlist in `lib/auth-routes.ts`).
- **The capture token was stored in plaintext, never showed its use, and leaked saves.** Only its SHA-256 is checked now (existing tokens are hashed by migration 0023, so the Shortcut and the Pi keep working), it's shown once when made, its last use is recorded, and re-posting a saved URL with it no longer returns the save's note or summary. The plaintext column stays until C1, so a rollback still works; making a new token clears it. Not done: separate scopes for the Shortcut and the Pi (both would need a new token).
- **Other fixes:** generic 500s in production (Drizzle messages carry SQL), security headers on the API and the frontend (`vercel.json`, with a `script-src 'self'` CSP, checked locally against the built app), the image proxy only returns images (size and time capped, `nosniff`, sandboxed), the scraper blocks more reserved ranges and internal hostnames, verified TLS to Neon, non-root containers on digest-pinned images, local Postgres and Drizzle Studio on loopback only, `CRON_SECRET` at least 32 characters, API docs off in production, a quest can't be attached to someone else's quest, soft-deleted users are refused, no titles or raw model output in logs, the stale committed `dist`, the unused Railway frontend config and the root `Dockerfile` are gone. That Dockerfile was left from Railway and couldn't start the API (wrong migrations path); Render builds `packages/orbit-api/Dockerfile`, which applies new migrations on every start.
- Left as is: DNS rebinding in the scraper (needs the fetch to pin the resolved IP) and signed image-proxy URLs. Both are low impact: blind requests only, and only for a signed-in user or the capture token.

## T3b: D-Terra coach via MCP (evolve, 19 Dec 2026)

Status: done. Merged PR #33, live 19 Dec 2026. T3 was marked done the same day: on the phone, Claude built a workout, then replaced it with a new plan (with a note saying what changed), and the draft had the right targets and reasoning. Follow-ups are in the Bugs section (#34, #39, #40) and the exercise-details Action (#35). Setup, security model and testing steps: [docs/mcp.md](../mcp.md).

- **Better Auth's MCP support moved to separate packages** (1.7.31): `@better-auth/mcp` (Evolve is the OAuth server, tokens bound to the `/api/mcp` URL), `@better-auth/oauth-provider` (its client plugin carries the OAuth request through the login page), `@better-auth/cimd` (client ID metadata documents) and `@modelcontextprotocol/server` v2. The old built-in `mcp` plugin is gone from `better-auth`.
- **How Claude registers isn't documented** (later: Claude used CIMD, so dynamic registration was turned off in #39) (Anthropic's custom connector article returned 404 on 19 Dec 2026), so both ways are on: CIMD and open dynamic registration. Registering gets an app nothing: a token still needs the password, the two-factor code and Approve. After the first real connection, `oauth_client.client_discovery_id` shows which one Claude used; turn the other off.
- **MCP protocol version.** The SDK's `legacy: "reject"` (in Better Auth's example) only serves the 2026-07-28 protocol. Left at the default, which also serves 2025 clients statelessly, since which version Claude speaks isn't documented either.
- **Two-factor and OAuth together.** The OAuth plugin resumes the flow on whichever request first sets a session cookie. With two-factor on, that's `/two-factor/verify-totp`, not `/sign-in/email`, so the login page follows a `{ redirect, url }` answer from either step. `twoFactor` comes before `mcp` in the plugins list.
- **Discovery documents live at the root** (`/.well-known/...`), outside `/api/auth`. One route (`src/routes/[.]well-known/$.ts`) serves the exact paths and 404s the rest. The protected-resource document is built by the MCP plugin inside Better Auth's handler, the authorization-server one by `oauthProviderAuthServerMetadata`.
- **Disconnecting is immediate.** Access tokens are JWTs (checked by signature), so deleting tokens alone would leave one working for up to an hour. `/api/mcp` also checks the consent still exists; disconnecting deletes it with the tokens.
- **Coach notes:** T2 already showed `coach_note` once under the exercise name, which is what the tools write to. The plan's "under the placeholder" was changed to match.
- **Idempotency:** `gym_session.idempotency_key`, unique per user. `create_workout` takes a per-user advisory lock so two retries arriving together can't both create. One coach draft per date; a second gets the first's id and is told to update it. `update_workout` replaces the whole plan, so a retry is harmless.
- **GET and DELETE on `/api/mcp`** fell through to the app's HTML page (200). They now answer 405.
- Migration 0011 adds only tables (`jwks`, `oauth_*`) and the nullable `gym_session.idempotency_key`. The signing key is made on first use.
- **After review** (same PR): registering deletes apps never approved after a day and pauses at 200 unapproved a day (alert); the consent page leads with the redirect address, since names can be faked; a reused idempotency key with a different plan is refused (`gym_session.idempotency_fingerprint`, migration 0012); `title: null` removes a draft's title; history is capped at 90 days and the newest 60 sessions (`truncated`); health event notes and medication only with `includeHealthNotes`.
- Checked: lint, typecheck (TypeScript 7 after merging main), 95 unit tests, the auth surface check (88) and the new MCP check (51) against a local production build on a throwaway database.

## Chore: quick-entry evals in CI (evolve, 19 Dec 2026)

- The evals already existed (`evals/quick-entry.eval.ts`, `bun run evals`, 5 Dec 2026): 24 cases against the real parser, 21 must-pass and 3 known-failing. Nothing ran them.
- Now `.github/workflows/evals.yml` runs them on PRs that touch quick entry (`src/server/quick-entry.ai.ts`, `src/server/ai.ts`, `src/lib/quick-entry.ts`, the meal schema, `evals/`), and by hand from the Actions tab. About 5 cents a run. Not on every PR, and not after deploys: PostHog's AI tracking covers production.
- API errors (bad key, outage) are reported as ERROR, apart from the score, and still fail the run. Fork and Dependabot PRs get no secrets, so the job skips with a warning.
- Next use: moving quick entry from Claude Haiku 4.5 to Claude Haiku 5.5. Change the model, open the PR, compare the run with this one.

## Chore: exercise-details Action (evolve, 19 Dec 2026)

- Why: since the coach can add exercises (bug fix "The coach couldn't plan an exercise that wasn't in the library"), new ones arrive with no instructions or images. Doing the mapping by hand in Claude Code each time was the alternative.
- What: a daily workflow asks Evolve for exercises with no details, has Claude pick a free-exercise-db match from a shortlist (or write a few lines), builds the catalog, runs the checks and opens one PR. Details and setup in [docs/exercise-details.md](../exercise-details.md).
- Auth: a GitHub OIDC token, checked against GitHub's keys and pinned to the repo, the workflow file, `main` and the schedule or manual run. No shared secret to leak or rotate. The endpoint is off (404) unless `EXERCISE_DETAILS_REPOSITORY` is set, and returns only names and tracking types.
- Claude Opus 5.5 at low effort with server-side fallbacks; picks are checked against the shortlist before anything is written.
- After review (same PR): the token must also carry the repo's numeric id (`EXERCISE_DETAILS_REPOSITORY_ID`); free-exercise-db is pinned to a commit for both scripts (rebuilding the catalog from it changed nothing); a different window of 20 names each day, so failing names can't crowd out new ones; all text in the PR is escaped, and it shows the instruction text too. Exercise names becoming public (mapping, PR, log) was accepted: the repo is going private.
- Not covered: the endpoint's success path end to end (it needs a real GitHub token). The token rules have unit tests; the first manual run after setup is the real test.
- Checked: 110 unit tests (15 new: token rules, names, ranking, picks, the mapping edit, the daily window, escaping), the auth surface check (92, 4 new for the endpoint), the MCP check (51). The shortlist was checked against the real free-exercise-db (887 entries): the right match was in the top 5 for all nine sample names.

## T5: D-Terra skip reasons (evolve, 19 Dec 2026)

Status: done, merged PR #42.

- **Flow.** `submitSession` now also returns `needsReason`: the skipped items with no reason, worked out after submit resolves the statuses, so finishing with no checked sets counts too. If there are any, the logger opens `/gym/session/$id/review` instead of the day page. The review route's loader re-checks and sends you to the day page when nothing is left to ask, so a stale link or a reload can't show an empty review.
- **Its own page, not nested in the logger.** The file is `session/$id_.review.tsx`: the trailing underscore keeps it out of the logger's route, which has no `<Outlet>`.
- **"Done" with blanks.** Unpicked items become `carry_over`, the same as "Skip review", instead of disabling the button. "Skip review" ignores any picks. Every skipped exercise ends up with a reason or a carry over, which is the phase's "Done when".
- **Values.** `GYM_SKIP_REASONS` in `src/lib/zod-schemas/gym.ts`. `skip_reason` stays plain text (no enum, no migration); writes are zod-checked. Unknown text (none today) shows as is.
- **`saveSkipReasons`** accepts only items in that session that are skipped, all or nothing. Un-skipping already cleared the reason (T2), so finishing again asks only about skips that lost theirs.
- **Coach.** `gym_get_workout_history` already returned `skipReason`. Its description now lists the values and says carry over means plan it again soon, not a failure.
- Checked: lint, typecheck, 138 unit tests (10 new: which items need a reason, carry over for blanks, the values and labels), the auth surface check (96, the new server function included) against a local production build on a throwaway database. Browser run on the dev server with a throwaway account: finish with one exercise skipped and one left unchecked, the review asks about both and not the done one; one chip and one blank give "equipment busy" and "carry over" on the day page and in the logger; "Done editing" with every reason set goes straight to the day page; after un-skipping and skipping one again, the review asks only about that one; "Skip review" ignores a pick and writes carry over.
- Not checked on the phone yet.

## R1: Evolve report export, JSON (evolve, Dec 19, 2026)

Status: done, merged PR #43.

- **An export, not an MCP tool** (changed the same day, reasons in the plan): a report only needs to reach Claude now and then, and I share it in a chat myself.
- **Where:** `/report`, from the user menu ("Export a report"). Start and end date pickers (the last 30 days by default, at most 366), two opt-in boxes (what I ate; health events and medication), **Download** and **Copy**. Built on request, never stored.
- **Built from D-Sol's `daysInRange`**, so the report counts days the same way D-Sol does (filled, marked skipped, nothing logged). `src/lib/report.ts` is pure: days in, report out.
- **What's in it:** coverage; sleep (nights, average/min/max hours, quality, average bedtime and wake-up); food (meals by slot, protein score 0 to 3 over days with meals, days with protein per slot); steps and weight; workouts (finished only: totals, skips by reason, first and last time and average RPE per exercise, one line per workout); health (opt-in: events with severity and hours, counts by type, medication doses); one row per week. Averages skip days with nothing logged, and a `readme` in the file says so.
- **Never in it:** free-text notes (check-in, health event, medication), expenses, drafts and workouts still in progress. Water isn't included: nothing in the app fills it in.
- **Bedtime across midnight:** averaged with times before noon counted as the next day, so 23:30 and 00:30 average to 00:00, not 12:00.
- **Copy on the iPhone:** Safari only allows a clipboard write that starts during the tap, so Copy hands the clipboard a promise of the text (`ClipboardItem`) instead of awaiting the report first. Falls back to `writeText` elsewhere.
- **Lifting lines include reps and effort.** D-Terra's card line ("3 sets · top 25 kg") hides reps and RPE, so 25 kg for 5 can't be told from 25 kg for 12. The report uses its own `describeSets`: "2×12 @ 25 kg, 1×8 @ 27.5 kg · RPE 7.5" (identical sets grouped, RPE averaged over sets that have one). Cardio keeps the totals. D-Terra's cards are unchanged. Found in review.
- **Medication names are stored lowercase** (trimmed, inner spaces collapsed), so "Ibuprofen", "ibuprofen" and " IBUPROFEN " are one medication. One rule (`medicationName` in `src/lib/zod-schemas/medication.ts`) used by both ways in: the form and quick entry. The dose stays as typed (units vary too much). Older entries aren't rewritten; the report groups them by the same rule. Typos are out of scope. Chosen over "first spelling wins", which is what D-Terra exercise names do.
- **Download on the iPhone:** the file's temporary link is released a minute after the click, not straight away, since Safari can cancel the download otherwise.
- **Not done:** the old food text from before patch 0001 (`check_in.meal`) isn't read. The patch has copied it into meal rows wherever it has run.
- Checked: lint, typecheck, 165 unit tests (27 new: weeks, bedtime averaging, every section, opt-ins off by default, no notes, the 366-day limit, set lines with reps and RPE, medication names from the form and quick entry, grouping older names), the auth surface check (98, the new server function and page included) against a local production build on a throwaway database. Browser run on the dev server with a throwaway account and a seeded week, phone size: the menu opens the page; Download gives the right file name and numbers (a draft left out, a skip reason counted, bedtime 00:00); ticking both boxes and Copy adds meal descriptions and health, with the seeded notes nowhere in the file; picking a start date from the calendar changes the range; a dose typed as "  IBUPROFEN   Gel" in D-Sol's form saved as "ibuprofen gel".
- Not checked yet: a real Claude chat answering from an export, and Copy on the iPhone.

## Decision: quests stay in Orbit for now (both, Dec 19, 2026)

- **What:** L1 (D-Luna quests in Evolve) is on hold, and with it S2, M1, M2 and L2. Quests, countdowns and reminders stay in Orbit.
- **Why:** I'm used to Orbit's quests. They need work, but that can wait. Orbit itself needs attention first: many small UX problems on the phone.
- **Instead:** O5 (Orbit UX pass), then O6 (quests become todos and events only, no priority, unfinished quests from earlier days shown neutrally on today, no push for quests with only a date), then O4.
- **Kept for later:** L1's detailed plan from the same day is summarized in its section of the plan. The main finding: Evolve has no web app manifest or service worker, which iPhone web push needs.
- Orbit's AI evals move out of the every-PR checks into their own workflow that runs only when AI code changes (asked the same day).

## O5: Orbit UX pass (orbit, Dec 19, 2026)

Status: done, orbit PR #33.

- **The three known problems:** "Save bookmark" in the list picker now closes the quick-add sheet when that was the last card. On phones the list search sits at the bottom, above Done and Save, and the picker stays above the keyboard the same way the quick-add sheet does (`useVisibleArea`, now its own file). The quick-add sheet has a close button.
- **From a walkthrough at phone width** (all nine picked): a card's own ✓ also closes the sheet; the mic moved from a floating button (it covered a list card's menu) into the quick-add bar on phones; every tab is labeled; Home was highlighted on every page outside the bar (a prefix match on `/`), now only on `/`; a save with no title shows its link instead of "—"; Delete moved from the row of icons at the top of a save's details to the bottom (it still asks); lists with no description show no "--"; toasts show at the top on phones, below the notch; the New list form lost its red Cancel button.
- **Found on the way:** Orbit's AI evals had failed on every PR since the security review, before any model call: `CRON_SECRET` must be 32 characters, and the evals' placeholder was `"evals"`. Fixed in orbit PR #31, which also moves the evals to their own workflow that runs only when AI code changes.
- **Found on the way, for O6:** `GET /quests` doesn't filter soft-deleted rows. The 19 note quests O2b soft-deleted stay hidden only because the app filters notes out.
- Checked: typecheck; headless Chromium at iPhone size with a throwaway local account (each fix, Delete still asks and deletes, no page errors) and at desktop size. Not checked: the iPhone keyboard with the list search at the bottom.

## Bugs

Found while using the apps. Each is fixed in a small PR between phases.

### No way to move between days in D-Terra (evolve, 19 Dec 2026)

- What happened: the nav's D-Terra link opened today, and the day page had no way to reach tomorrow or another day except editing the URL.
- Fix (branch `fix/gym-day-arrows-and-nav`): the day page has previous and next day arrows, plus "Today" on any other day. D-Terra in the nav (side, header, bottom) opens `/gym/history`; nav items now say which section they highlight (`section` in `src/components/nav-items.ts`), so D-Terra stays highlighted on day, session and library pages. History's "Today" button still opens today's open workout.
- Checked in a browser (production build, throwaway database, desktop and phone): the nav link and highlight, the arrows and Today, and #39's screens that weren't checked before: the coach's reasoning on a draft, and the library's rename, merge prompt, delete, refusal for a used exercise and the catalog note.

### The coach read "note: expected string" as a server bug (evolve, 19 Dec 2026)

- What happened: right after the workout note became required, a chat that had loaded the tools before the deploy sent `gym_update_workout` with notes on every item but no top-level `note`. The error ("note: expected string, received undefined") didn't say which note, so Claude decided the server was broken and stopped after three tries. A new chat (fresh tool definitions) works.
- Fix (branch `fix/coach-note-error`): a missing note now says it's the top-level reasoning for the whole workout, separate from the items' notes, and to add it and send again. Too short says the same. Both messages come back to Claude as the tool error.
- Checked: unit test for both messages, and the MCP check (66) looks for "top-level note" in the refusal.

### Coach drafts: targets didn't match the notes, no reasoning for the workout; no way to fix the library (evolve, 19 Dec 2026)

- What happened: the first draft from Claude on the phone worked, but a note said "aim for 14+ on each" while the sets' targets (the numbers in the boxes, which one tap logs) were 12. And there was no note for the workout as a whole, so the next plan couldn't see why this one was chosen. Separately, the library had no rename or delete, so the "Chin up ((Assisted))" typo and leftovers from replaced drafts couldn't be fixed.
- Fix (branch `feat/coach-notes-library-edits`, one PR):
  - `gym_session.coach_note` (migration 0013). `gym_create_workout` and `gym_update_workout` require `note`, the reasoning for the whole workout (at least 20 characters). It shows at the top of the draft in D-Terra and comes back in history as `coachNote`.
  - The set target's description says it's the number to do, shown in the boxes and logged with one tap, so it must match the notes.
  - Library: rename, and delete for exercises no workout uses. Renaming to a name another exercise has asks to merge: its workouts move over and it's deleted (same tracking type only). Catalog exercises can't be renamed or deleted in the app, since the library adds catalog names back; change `exercise-mapping.ts` instead. Rules in `src/lib/gym/library-edits.ts`.
  - The chin-up's mapping key is now "Chin Up (Assisted)". After deploy, the library shows both; rename the old one to "Chin Up (Assisted)" and merge.
  - Claude registered with CIMD, so dynamic client registration is off (`/oauth2/register` answers 404). The flood guard moved from registering to authorize, where CIMD apps get their row; apps already registered aren't held up by it. The MCP Inspector needs dynamic registration, so testing with it locally needs a local-only change (docs/mcp.md).
- After review (same PR):
  - Renaming to a catalog name that isn't in the library yet needs the catalog's tracking type. The catalog fill-in would otherwise change the type under logged sets (the same side effect as in #34).
  - A merge can be undone by hand: moved items keep the old exercise in `gym_session_item.merged_from_exercise_id` (latest merge only). The undo SQL is in `src/server/gym-library.db.ts`.
  - "N workouts" counts workouts, not items (an exercise twice in one workout is 1).
  - On update, the note's description asks what changed and why.
  - CIMD is now the only way to register, so its fetch was checked: HTTPS only, every DNS answer must be public, connection pinned to those addresses, no redirects, 5 KB and 5 seconds max. Written up in docs/mcp.md.
- Checked: 127 unit tests (10 new for the library rules), the auth surface check (94: the two new server functions refuse without a session), the MCP check (66: the note is required, saved, returned and replaced; no registration endpoint; flood refuses new apps but not known ones), and a one-off run against a throwaway database: rename, merge, the refusals, delete, the undo, and deleting a user after a merge.

### The coach couldn't plan an exercise that wasn't in the library (evolve, 19 Dec 2026)

- What happened: asked for a bodyweight home workout (squats, pushups, plank), Claude refused to write the draft. The coach tools only took library ids, and the library had no bodyweight exercises, so the plan stayed in the chat and never reached D-Terra.
- Fix (branch `fix/coach-new-exercises`): a plan item takes `exerciseId` or `newExercise: {name, trackingType}`. New exercises go through the logger's "New exercise" path (`createExerciseRow`): a name already in the library (any case or spacing) is that exercise, and a catalog name gets the catalog's details. They're created in the draft's transaction, so a refused draft adds nothing. At most 10 new per call. The answer's `newExercises` says which were added and which matched.
- After review (same PR): a name already in the library is used exactly as it is (the coach never rewrites an exercise; the library page's catalog fill-in still does, as before). One new name with two tracking types is refused. The "exactly one of exerciseId or newExercise" rule and the new-exercise rules are field descriptions in the tool schema, so the create description is shorter.
- Not solved: a different spelling ("Push Up" vs "Pushup") makes a second exercise, and exercises from a replaced draft stay in the library. There's no merge or delete for exercises in D-Terra yet; that would clean up both. New exercises have no instructions or images until they're in `exercise-mapping.ts` (T5 fills in details).
- Checked: 101 unit tests (6 new), the auth surface check (88), and the MCP check (60, 9 new: a refused draft leaves nothing, adding, matching by name, a matched exercise left unchanged, the catalog path, isolation, a matched name's tracking type, create, the schema shows the exactly-one rule).

### Spotlight saved a pasted Strong workout as a note (evolve, 18 Dec 2026)

- What happened: at the gym, with bad signal and no session on the new URL, the workout went into Strong. Pasting Strong's text into Spotlight afterwards saved it as a note on that day's check-in. Spotlight never understood workouts; the Strong import only lived in D-Terra's history.
- Fix (branch `fix/strong-paste-and-session-length`): Spotlight runs the Strong parser on the text first (`strongWorkoutsIn`, no AI). A Strong export shows as "Strong workout: <title>" with an "Import into D-Terra" button, which uses the same importer as the history page (so a second paste says "already in D-Terra").
- Checked: unit tests (a real export is found; ordinary sentences like "leg day today, felt strong" aren't), and a browser run: paste, import, history, paste again.

### Signed out too often (evolve, 18 Dec 2026)

- Better Auth's default session is 7 days. Now 60 days, renewed at most once a day while the app is used (`session` in `src/lib/auth.ts`). Offline use is still T4.
