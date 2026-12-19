import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import {
  APIError,
  createAuthMiddleware,
  getIP,
  isAPIError,
} from "better-auth/api";
import { jwt, twoFactor } from "better-auth/plugins";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { db } from "#/db";
import env from "#/env";
import { sendSecurityAlert } from "#/lib/security-alerts";
import { lockedUntil, recordFailure, recordSuccess } from "#/lib/sign-in-guard";
import {
  isRegistered,
  pruneUnapprovedClients,
  recentUnapprovedClients,
} from "#/server/mcp/connections.db";

/** "name@example.com" → "n***e@example.com" — enough to spot a mismatch in logs. */
function maskEmail(email: string) {
  const [name = "", domain = ""] = email.split("@");
  const shown =
    name.length > 2 ? `${name[0]}***${name.at(-1)}` : `${name[0] ?? ""}***`;
  return `${shown}@${domain}`;
}

/** "from 203.0.113.9, Safari on iPhone" style context for alerts. */
function describeClient(req: Request | Headers | undefined) {
  if (!req) return "";
  const headers = req instanceof Request ? req.headers : req;
  const ip = getIP(req, {
    advanced: { ipAddress: { ipAddressHeaders: env.CLIENT_IP_HEADERS } },
  });
  const agent = (headers.get("user-agent") ?? "unknown device").slice(0, 120);
  return `From ${ip ?? "an unknown IP"}, ${agent}.`;
}

/**
 * The MCP endpoint (src/routes/api/mcp.ts), as Claude sees it. Access tokens are issued
 * for this exact URL and refused anywhere else.
 */
export const MCP_RESOURCE = new URL("/api/mcp", env.BETTER_AUTH_URL).href;

/** OAuth scopes. `gym` reads D-Terra and writes draft workouts. */
export const MCP_SCOPES = ["gym", "offline_access"] as const;

/** Unapproved app registrations allowed per day before registration pauses. */
const MAX_UNAPPROVED_PER_DAY = 200;
let lastPrune = 0;
let lastFloodAlert = 0;

/**
 * Deletes apps that registered over a day ago and were never approved, at most every
 * 10 minutes. Runs before authorize requests (where CIMD apps get their row). Approved
 * apps are never touched.
 */
async function pruneRegistrations() {
  const now = Date.now();
  if (now - lastPrune < 10 * 60_000) return;
  lastPrune = now;
  await pruneUnapprovedClients();
}

/**
 * Anyone can register an app by sending its CIMD address to authorize: refuse new ones
 * while a flood of unapproved ones is waiting. Apps already registered (Claude) are let
 * through, so a flood can't stop them signing in again.
 */
async function guardRegistration(clientId: unknown) {
  await pruneRegistrations();
  if (typeof clientId !== "string" || (await isRegistered(clientId))) return;
  const now = Date.now();
  if ((await recentUnapprovedClients()) < MAX_UNAPPROVED_PER_DAY) return;
  if (now - lastFloodAlert > 60 * 60_000) {
    lastFloodAlert = now;
    sendSecurityAlert(
      "App registration paused",
      `${MAX_UNAPPROVED_PER_DAY}+ apps registered in the last day without being approved. New registrations are refused until they age out (a day).`,
      "high",
    );
  }
  throw new APIError("TOO_MANY_REQUESTS", {
    message: "Registration is paused. Try again later.",
  });
}

export const auth = betterAuth({
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  // baseURL is always trusted; these are extras (e.g. phone on the LAN in dev).
  trustedOrigins: env.TRUSTED_ORIGINS,
  databaseHooks: {
    user: {
      create: {
        // Runs before ANY user row is inserted (sign-up, or a future OAuth login),
        // so neither lock can be bypassed by picking a different sign-up path.
        before: async (user) => {
          const email = user.email.trim().toLowerCase();
          // Lock 1: sign-ups closed (the default). Nobody gets in, allowlisted or not.
          if (!env.SIGNUPS_ENABLED) {
            console.warn(
              `[auth] sign-up refused for ${maskEmail(email)}: sign-ups are closed`,
            );
            throw new APIError("FORBIDDEN", { message: "Sign-ups are closed" });
          }
          // Lock 2: while they're open, only allowlisted emails.
          if (!env.ALLOWED_EMAILS.includes(email)) {
            // Server log only, masked: shows a typo/mismatch without leaking addresses.
            console.warn(
              `[auth] sign-up refused for ${maskEmail(email)}; allowed: ${
                env.ALLOWED_EMAILS.map(maskEmail).join(", ") || "(none set)"
              }`,
            );
            // Same message whether or not the email exists — doesn't confirm who's allowed.
            throw new APIError("FORBIDDEN", { message: "Sign-ups are closed" });
          }
          return { data: user };
        },
      },
    },
  },
  database: drizzleAdapter(db, {
    provider: "pg",
  }),
  session: {
    // Signed in for 60 days, renewed (at most once a day) whenever the app is used.
    // Better Auth's default is 7 days: too short for an app opened a few times a week.
    expiresIn: 60 * 60 * 24 * 60,
    updateAge: 60 * 60 * 24,
  },
  // The JWT plugin's /token hands out a session JWT signed with the same key as MCP
  // access tokens. Nothing here uses it (and the allowlist keeps it closed anyway).
  disabledPaths: ["/token"],
  emailAndPassword: {
    enabled: true,
    // No sendResetPassword: there's no email yet, so the reset endpoints are closed
    // (src/lib/auth-routes.ts). Locked out? `bun run set-password`.
    revokeSessionsOnPasswordReset: true,
    minPasswordLength: 12,
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path === "/oauth2/authorize")
        return guardRegistration(ctx.query?.client_id);
      if (ctx.path !== "/sign-in/email") return;
      if (lockedUntil(String(ctx.body?.email ?? ""))) {
        throw new APIError("TOO_MANY_REQUESTS", {
          message: "Too many failed sign-ins. Try again in 15 minutes.",
        });
      }
    }),
    after: createAuthMiddleware(async (ctx) => {
      const returned = ctx.context.returned;
      const from = describeClient(ctx.request ?? ctx.headers);

      if (ctx.path === "/sign-in/email") {
        const email = String(ctx.body?.email ?? "");
        if (isAPIError(returned)) {
          if (returned.statusCode !== 401) return;
          const alert = recordFailure(email);
          if (alert === "warn") {
            sendSecurityAlert(
              "Failed sign-ins",
              `Several wrong passwords for ${maskEmail(email)}. ${from}`,
              "high",
            );
          } else if (alert === "locked") {
            sendSecurityAlert(
              "Sign-in locked",
              `Too many wrong passwords for ${maskEmail(email)}: locked for 15 minutes. ${from}`,
              "high",
            );
          }
          return;
        }
        recordSuccess(email);
        const user = ctx.context.newSession?.user as
          | { twoFactorEnabled?: boolean | null }
          | undefined;
        sendSecurityAlert(
          user?.twoFactorEnabled ? "Password accepted" : "New sign-in",
          user?.twoFactorEnabled
            ? `Correct password for ${maskEmail(email)}, waiting for the authenticator code. Not you? Change your password. ${from}`
            : `${maskEmail(email)} signed in. ${from}`,
          user?.twoFactorEnabled ? "default" : "high",
        );
        return;
      }

      if (
        ctx.path === "/two-factor/verify-totp" ||
        ctx.path === "/two-factor/verify-backup-code"
      ) {
        if (isAPIError(returned)) {
          if (returned.statusCode === 429) {
            sendSecurityAlert(
              "Two-factor locked",
              `Too many wrong codes: locked for 15 minutes. ${from}`,
              "high",
            );
          }
          return;
        }
        // Only the sign-in step carries the challenge cookie; finishing setup doesn't.
        const challenge = ctx.getCookie(
          ctx.context.createAuthCookie("two_factor").name,
        );
        const email = ctx.context.newSession?.user.email;
        if (challenge && email) {
          const backup = ctx.path === "/two-factor/verify-backup-code";
          sendSecurityAlert(
            "New sign-in",
            `${maskEmail(email)} signed in${backup ? " with a backup code" : ""}. ${from}`,
            "high",
          );
        }
      }
    }),
  },
  advanced: {
    // Explicit, so the CSRF and redirect checks never depend on NODE_ENV (Better Auth
    // skips them when NODE_ENV is "test").
    disableOriginCheck: false,
    disableCSRFCheck: false,
    ipAddress: {
      // Rate limits count per client IP. In production the IP comes from a header the
      // proxy in front of us sets (Railway: X-Real-IP), never from one a client can add.
      // No usable header → Better Auth puts everyone in one shared bucket per route.
      ipAddressHeaders: env.CLIENT_IP_HEADERS,
    },
  },
  rateLimit: {
    // Explicit, so it's on in development and tests too (Better Auth's default is
    // production only). In memory: one container, and a restart only resets the counts.
    enabled: true,
    // Generous default so get-session polling from useSession() doesn't 429.
    window: 60,
    max: 100,
    // Strict limits wherever guessing a password or a token, or sending email, could
    // pay off. Better Auth has built-in limits for most of these; listing them here
    // keeps every limit in one place. Paths are relative to /api/auth.
    // Only endpoints that src/lib/auth-routes.ts leaves open need a rule.
    customRules: {
      "/sign-in/*": { window: 60, max: 5 },
      "/sign-up/*": { window: 60, max: 3 },
      "/change-password": { window: 60, max: 5 },
      // Codes and the password checks on the account page. The plugin's own rule is
      // 3 per 10 seconds; on top, 5 wrong codes end a sign-in attempt and 10 in a row
      // lock two-factor for 15 minutes (the plugin's account lockout).
      "/two-factor/*": { window: 60, max: 10 },
      // OAuth for Claude (T3b). Token refreshes are rare. Consent needs the session.
      "/oauth2/token": { window: 60, max: 20 },
      "/oauth2/consent": { window: 60, max: 10 },
      "/oauth2/authorize": { window: 60, max: 20 },
    },
  },
  plugins: [
    twoFactor({
      issuer: "Evolve",
      // Secret and backup codes are stored encrypted with BETTER_AUTH_SECRET (default).
      // Two-factor only turns on after the first code is verified (default).
    }),
    // Signs MCP access tokens. Keys live in the jwks table, private keys encrypted
    // with BETTER_AUTH_SECRET (default). No JWT header on normal session responses.
    jwt({ disableSettingJwtHeader: true }),
    // Evolve is the OAuth server Claude signs in to (T3b). Claude is sent to /login
    // (password, then two-factor), then to /oauth/consent to approve. Tokens are bound
    // to MCP_RESOURCE and can only reach the MCP endpoint. Comes after twoFactor so
    // sign-in only resumes the OAuth flow once both steps are done.
    mcp({
      resource: MCP_RESOURCE,
      loginPage: "/login",
      consentPage: "/oauth/consent",
      scopes: [...MCP_SCOPES],
      // Claude registers with CIMD (below; checked in production, 19 Dec 2026), so
      // dynamic registration is off and /oauth2/register answers 404. Registering gets
      // a client nothing by itself anyway: every token still needs the password, the
      // two-factor code and a click on Approve.
      allowDynamicClientRegistration: false,
      clientRegistrationDefaultApplicationType: "infer",
      clientRegistrationDefaultScopes: [...MCP_SCOPES],
      clientRegistrationAllowedScopes: [...MCP_SCOPES],
      // An hour, renewed with the refresh token. Disconnecting on the account page
      // also stops a token that hasn't expired yet (src/routes/api/mcp.ts).
      accessTokenExpiresIn: 60 * 60,
    }),
    // Client ID Metadata Documents: the client's id is a URL of a document it hosts.
    cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
    // Must stay last so it sees cookies set by other plugins' after-hooks.
    tanstackStartCookies(),
  ],
});
