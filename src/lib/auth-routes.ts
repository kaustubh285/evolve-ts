// Which Better Auth endpoints the outside world may call. Everything else under /api/auth
// answers 404 before Better Auth sees it (src/routes/api/auth/$.ts), including endpoints
// a plugin adds later: a new one stays closed until it's listed here, with its reason.
// Better Auth's own `disabledPaths` only matches exact paths, so it can't close routes
// with a parameter such as /reset-password/:token. An allowlist has no such gap.
// Server-side calls (auth.api.*) don't go through this.

type Method = "GET" | "POST";

/** "METHOD /path" (relative to /api/auth) → why it's open. */
const ALWAYS: Record<string, string> = {
  "GET /ok": "health check (Railway, start.sh), returns only { ok: true }",
  "GET /error": "Better Auth's error page for failed redirects",
  "GET /get-session": "who's signed in, for the client",
  "POST /sign-in/email":
    "sign in (rate limited, then the second factor if it's on)",
  "POST /sign-out": "sign out",
  "POST /change-password":
    "account page, needs the session and the current password",
  "POST /revoke-other-sessions": "account page: sign out every other device",
  "POST /two-factor/enable": "account page, needs the session and the password",
  "POST /two-factor/disable":
    "account page, needs the session and the password",
  "POST /two-factor/get-totp-uri":
    "account page, needs the session and the password",
  "POST /two-factor/generate-backup-codes":
    "account page, needs the session and the password",
  "POST /two-factor/verify-totp":
    "second sign-in step (signed challenge cookie, 5 tries) or finishing setup",
  "POST /two-factor/verify-backup-code":
    "second sign-in step with a backup code (same limits)",
  // OAuth for Claude's connector (T3b). Getting a token always takes the password, the
  // two-factor code and Approve on the consent page; tokens only work at /api/mcp.
  "GET /oauth2/authorize":
    "OAuth start: sends the browser to /login, then /oauth/consent (rate limited)",
  "POST /oauth2/consent":
    "consent page's Approve or Deny, needs the session and a signed request",
  "POST /oauth2/token":
    "OAuth code or refresh token in, access token out (PKCE, rate limited)",
  "POST /oauth2/register":
    "dynamic client registration for Claude; registering grants nothing (rate limited)",
  "POST /oauth2/revoke": "lets a client give back its own token",
};

/** Open only while SIGNUPS_ENABLED=true. The user-create hook refuses them anyway. */
const SIGNUP: Record<string, string> = {
  "POST /sign-up/email": "create an account (allowlisted emails only)",
};

export function allowedAuthRoutes(signupsEnabled: boolean): Set<string> {
  return new Set([
    ...Object.keys(ALWAYS),
    ...(signupsEnabled ? Object.keys(SIGNUP) : []),
  ]);
}

/**
 * Is this request to an allowed Better Auth endpoint? `pathname` is the full URL path
 * (e.g. "/api/auth/sign-in/email"). Exact match only: no trailing slashes, encodings
 * or extra segments, so a variant can't reach a closed endpoint.
 */
export function isAllowedAuthRequest(
  method: string,
  pathname: string,
  allowed: Set<string>,
): boolean {
  const prefix = "/api/auth";
  if (!pathname.startsWith(`${prefix}/`)) return false;
  const path = pathname.slice(prefix.length);
  return allowed.has(`${method.toUpperCase() as Method} ${path}`);
}
