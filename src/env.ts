import { config } from "dotenv";
import { expand } from "dotenv-expand";
import type { ZodError } from "zod";
import { z } from "zod";

// .env.local wins over .env (dotenv keeps the first value it sees)
expand(config({ path: [".env.local", ".env"], quiet: true }));

const EnvSchema = z
  .object({
    NODE_ENV: z.string().default("development"),
    PORT: z.coerce.number().default(3000),
    LOG_LEVEL: z
      .enum(["fatal", "debug", "info", "warn", "error"])
      .default("info"),
    VERSION: z.string().default("dev"),
    DATABASE_URL: z.url(),
    BETTER_AUTH_URL: z.url(),
    // Signs session cookies and 2FA challenges. Generate with: openssl rand -base64 48
    BETTER_AUTH_SECRET: z.string().min(1),
    // Extra origins allowed to sign in besides BETTER_AUTH_URL, comma-separated, exact.
    // Dev: "http://192.168.1.20:3000" so a phone on the same wifi works. No wildcards in
    // production: Better Auth's `*` also matches dots, so "http://192.168.*" would trust
    // "http://192.168.attacker.com" too.
    TRUSTED_ORIGINS: z
      .string()
      .default("")
      .transform((s) =>
        s
          .split(",")
          .map((o) => o.trim())
          .filter(Boolean),
      ),
    // Header that carries the client's IP, set by the proxy in front of the app. Rate limits
    // count per IP, so this must be a header the proxy sets and a client can't forge.
    // Railway's edge sets X-Real-IP (one IP). Comma-separated list, tried in order.
    CLIENT_IP_HEADERS: z
      .string()
      .default("x-real-ip")
      .transform((s) =>
        s
          .split(",")
          .map((h) => h.trim().toLowerCase())
          .filter(Boolean),
      ),
    // Whose "today" the app uses (IANA name). Server runs in UTC; this keeps days aligned with you.
    APP_TIMEZONE: z.string().default("Europe/London"),
    // Sign-ups are closed unless this is "true". Enforced in auth.ts, for every way a user
    // row can be created. Open them only to add an account, then close them again.
    SIGNUPS_ENABLED: z
      .string()
      .default("false")
      .transform((s) => s.trim().toLowerCase() === "true"),
    // While sign-ups are open, only these emails can create an account. Forgiving on purpose (values get pasted into
    // dashboards): separators can be commas, semicolons or whitespace; quotes are ignored.
    ALLOWED_EMAILS: z.string().transform((s) =>
      s
        .split(/[\s,;]+/)
        .map((e) => e.replace(/["']/g, "").trim().toLowerCase())
        .filter(Boolean),
    ),
    // OPTIONAL
    ANTHROPIC_API_KEY: z.string().optional(),
    // AI observability (src/server/ai.ts). No key → nothing is sent to PostHog.
    POSTHOG_API_KEY: z.string().optional(),
    POSTHOG_HOST: z.url().default("https://eu.i.posthog.com"), // EU cloud
    // How this app is named on PostHog events. Default: the package.json name.
    APP_NAME: z.string().min(1).optional(),
    NOT_BULBUL: z.string().optional(),
    // Security alerts (src/lib/security-alerts.ts): every new sign-in, and repeated failed
    // ones, go to this ntfy topic. Anyone who knows the topic name can read it, so make it
    // long and random (e.g. `evolve-` + openssl rand -hex 16). Unset → no alerts.
    SECURITY_NTFY_TOPIC: z.preprocess(
      (v) => (v === "" ? undefined : v),
      z.string().min(20).optional(),
    ),
    NTFY_BASE_URL: z.url().default("https://ntfy.sh"),
    // The exercise-details Action (docs/exercise-details.md): "owner/repo" whose
    // scheduled workflow may ask which exercises have no details yet, and its numeric
    // id (`gh api repos/<owner>/<repo> --jq .id`). Either unset → the endpoint is 404.
    EXERCISE_DETAILS_REPOSITORY: z.preprocess(
      (v) => (v === "" ? undefined : v),
      z
        .string()
        .regex(/^[\w.-]+\/[\w.-]+$/, "owner/repo")
        .optional(),
    ),
    EXERCISE_DETAILS_REPOSITORY_ID: z.preprocess(
      (v) => (v === "" ? undefined : v),
      z.string().regex(/^\d+$/, "a number").optional(),
    ),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== "production") return;
    if (env.BETTER_AUTH_SECRET.length < 32) {
      ctx.addIssue({
        code: "custom",
        path: ["BETTER_AUTH_SECRET"],
        message: "must be at least 32 characters in production",
      });
    }
    for (const origin of env.TRUSTED_ORIGINS) {
      if (/[*?]/.test(origin)) {
        ctx.addIssue({
          code: "custom",
          path: ["TRUSTED_ORIGINS"],
          message: `no wildcards in production (${origin})`,
        });
      }
    }
  });

export type Env = z.infer<typeof EnvSchema>;

let env: Env;
try {
  env = EnvSchema.parse(process.env);
} catch (e) {
  const error = e as ZodError;
  console.error("Invalid env");
  console.error(error.flatten().fieldErrors);
  process.exit(1);
}

export default env;
