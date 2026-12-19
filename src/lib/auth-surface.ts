// What Evolve serves without a session. Checked two ways: src/lib/auth-surface.test.ts
// scans the source, scripts/check-auth-surface.ts calls the running server.
// Adding to these lists makes something public: write down why that's safe.

/** Server functions that work without a session, and why that's safe. */
export const PUBLIC_SERVER_FNS: Record<string, string> = {
  hasSession: "returns only true or false",
  getViewer: "returns null when signed out",
  signupsOpen: "returns only true or false",
};

/** Files (under src/) with server route handlers that work without a session. */
export const PUBLIC_SERVER_ROUTES: Record<string, string> = {
  "routes/api/auth/$.ts":
    "Better Auth, behind the allowlist in src/lib/auth-routes.ts (everything else is 404); the open endpoints that need a session check it themselves",
  "routes/api/mcp.ts":
    "MCP endpoint for Claude (T3b): needs an OAuth access token for this URL with the gym scope, from an app still connected on the account page; without one it's 401",
  "routes/api/gym/missing-details.ts":
    "For the exercise-details Action: needs a GitHub OIDC token from that one workflow on main (no session); names and tracking types of exercises with no details, nothing else. 404 unless EXERCISE_DETAILS_REPOSITORY and its id are set",
  "routes/[.]well-known/$.ts":
    "OAuth discovery documents for Claude: public by design, they list endpoints and scopes, no user data",
};
