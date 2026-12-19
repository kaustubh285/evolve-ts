# D-Terra coach over MCP

Evolve has an MCP server at `/api/mcp` (T3b). Claude adds it as a custom connector: it signs in through Evolve (password, two-factor code, then Approve), and can then read D-Terra and write workout drafts. Nothing here needs a secret or an API key.

## What Claude can do

| Tool | What it does |
| --- | --- |
| `gym_list_exercises` | The exercise library: ids, names, tracking types, last done. |
| `gym_get_workout_history` | Workouts between two dates (90 days at most): every set's target and actual, RPE, skips, coach notes. Drafts included. At most the newest 60 sessions, flagged `truncated` when cut. |
| `gym_get_recent_context` | Today's date, days since the last workout, three nights of sleep, drafts waiting, and health events from today and yesterday (type, severity, times; can be left out per call). Their notes and medication only with `includeHealthNotes`. |
| `gym_create_workout` | Writes a **draft** for a date (yesterday to 30 days ahead). Each exercise is a library id, or `newExercise` (name and tracking type) for one that isn't in the library yet: it's added when the draft saves, or matched to the library exercise with that name. Unknown ids and targets that don't fit the tracking type are refused. The same `idempotencyKey` with the same plan returns the same session; with a different plan it's refused. One coach draft per day. |
| `gym_update_workout` | Replaces a draft's whole plan (new exercises work the same way), and the title (`null` removes it). Only drafts that haven't been started. |

Coach notes show in D-Terra under the exercise name ("Coach: ...").

## How it's locked down

- Every request needs an access token that Evolve signed, for this exact URL (`/api/mcp`), with the `gym` scope. Anything else gets `401`.
- Getting a token takes the password, the two-factor code and a click on Approve on `/oauth/consent`. Sign-ups are closed, so no one else can get an account to approve with.
- Tokens last an hour; the refresh token keeps the connector working. **Account and security → Connected apps → Disconnect** stops it at once, even a token that hasn't expired.
- Tools run as the token's user. Ids from another user's data are refused as unknown.
- The OAuth endpoints are in the allowlist (`src/lib/auth-routes.ts`) with their reasons; the rest of Better Auth's OAuth admin endpoints answer `404`.
- Apps register with a client ID metadata document (CIMD): the client id is an HTTPS address of a document the app hosts, and Evolve reads it on the first authorize request. Claude does this (`oauth_client.client_discovery_id` is `cimd`, checked 19 Dec 2026), so dynamic client registration is off and `/oauth2/register` answers `404`. A registered app gets nothing without the steps above. Apps never approved are deleted after a day, and new apps are refused (with an ntfy alert) while 200 or more unapproved ones from the last day are waiting; apps already registered still get through.
- Reading an app's document is the one request Evolve makes to an address someone else chose. Better Auth's fetcher (`@better-auth/cimd/node`) only uses HTTPS, refuses a host unless every DNS answer is a public address (no private, loopback, link-local or cloud metadata addresses), connects only to the addresses it checked (no DNS rebinding), never follows redirects, stops reading after 5 KB and gives up after 5 seconds. Authorize is rate limited (20 a minute).
- An app's name is whatever its document says, so a fake one can call itself "Claude". The consent page leads with where the code goes (Claude's own address); that's the part to check.

`bun run check:mcp` (CI, "Auth surface" job) runs all of this end to end against a production build: discovery, refusals, the OAuth flow with a two-factor code, every tool, isolation between users, and disconnecting.

## Testing locally with the MCP Inspector

`bun run check:mcp` covers the whole flow (header of `scripts/check-mcp.ts`). The Inspector registers with dynamic client registration, which is off, so for it: locally (never committed) set `allowDynamicClientRegistration: true` in `src/lib/auth.ts` and add `"POST /oauth2/register"` back to the allowlist in `src/lib/auth-routes.ts`.

1. `bun run dev` (Evolve on `http://localhost:3000`, signed-up local account).
2. In another terminal: `npx @modelcontextprotocol/inspector`. It opens in the browser.
3. Transport **Streamable HTTP**, URL `http://localhost:3000/api/mcp`, then **Connect**.
4. The Inspector registers itself and opens Evolve's sign-in: sign in (and the code, if two-factor is on), then **Approve**.
5. **Tools → List tools** shows the five. Try `gym_list_exercises`, then `gym_create_workout` with a few of its ids, and open D-Terra for that date.

## Adding it to Claude

On the web (claude.ai), once Evolve is deployed:

1. **Settings → Connectors → Add custom connector**.
2. Name: Evolve. URL: `https://<your Evolve domain>/api/mcp`. No client id or secret.
3. **Connect**: Evolve's sign-in opens. Sign in, enter the code, then **Approve**.
4. In a chat (or the health-plan project), turn the connector on and ask: "Build today's D-Terra workout."

Custom connectors added on the web also show up in the Claude iPhone app. Check it there too: ask for today's workout and open D-Terra.

If Claude says it can't connect: the deploy log shows the request, and `/.well-known/oauth-protected-resource/api/mcp` should return a JSON document naming the endpoint.
