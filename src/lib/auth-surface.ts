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
    "Better Auth: sign-in and sign-up; its other endpoints check the session themselves",
};
