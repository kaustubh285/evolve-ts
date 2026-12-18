import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { db } from "#/db";
import env from "#/env";

/** "kaustubh@gmail.com" → "k***h@gmail.com" — enough to spot a mismatch in logs. */
function maskEmail(email: string) {
  const [name = "", domain = ""] = email.split("@");
  const shown =
    name.length > 2 ? `${name[0]}***${name.at(-1)}` : `${name[0] ?? ""}***`;
  return `${shown}@${domain}`;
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
  emailAndPassword: {
    enabled: true,
    sendResetPassword: async ({ user, url }) => {
      if (env.NODE_ENV === "development") {
        console.log(`Password reset link for ${user.email}: ${url}`);
      }
    },
  },
  advanced: {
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
    customRules: {
      "/sign-in/*": { window: 60, max: 5 },
      "/sign-up/*": { window: 60, max: 3 },
      "/request-password-reset": { window: 60, max: 3 },
      "/forget-password": { window: 60, max: 3 },
      "/reset-password": { window: 60, max: 5 },
      "/reset-password/*": { window: 60, max: 5 },
      "/change-password": { window: 60, max: 5 },
      "/change-email": { window: 60, max: 5 },
      "/send-verification-email": { window: 60, max: 3 },
      "/verify-email": { window: 60, max: 5 },
    },
  },
  plugins: [
    // Must stay last so it sees cookies set by other plugins' after-hooks.
    tanstackStartCookies(),
  ],
});
