import {
  Alert,
  Anchor,
  Button,
  Center,
  Paper,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { schemaResolver, useForm } from "@mantine/form";
import {
  createFileRoute,
  redirect,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { hasSession, signupsOpen } from "#/lib/auth.functions";
import { authClient } from "#/lib/auth-client";

export const Route = createFileRoute("/login")({
  // Already signed in? Skip the form. Runs before render, on server and client.
  beforeLoad: async ({ location }) => {
    // An OAuth sign-in (Claude's connector, T3b) asked to sign in again: show the form.
    if (isOAuthSignIn(location.searchStr)) return;
    if (await hasSession()) {
      throw redirect({ to: "/" });
    }
  },
  // Sign-ups are closed by default: then the page doesn't offer them.
  loader: async () => ({ canSignUp: await signupsOpen() }),
  component: LoginPage,
});

/**
 * True when Better Auth's OAuth server sent the browser here: the URL carries its
 * signed request. The client plugin (src/lib/auth-client.ts) sends it along with the
 * sign-in, so signing in continues to the consent page instead of the app.
 */
function isOAuthSignIn(search: string) {
  const params = new URLSearchParams(search);
  return params.has("client_id") && params.has("sig");
}

/** Where an OAuth sign-in continues: the consent page, or back to the app (Claude). */
function oauthNext(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const { redirect, url } = data as { redirect?: unknown; url?: unknown };
  return redirect === true && typeof url === "string" ? url : null;
}

// Same as minPasswordLength in src/lib/auth.ts; anything shorter fails server-side.
const MIN_PASSWORD = 12;

// `mode` lives in the form values, so one schema can switch rules:
// sign-up needs a name and a longer password, sign-in doesn't.
const loginSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("sign-in"),
    email: z.email("Enter a valid email"),
    password: z.string().min(1, "Password is required"),
    name: z.string(),
  }),
  z.object({
    mode: z.literal("sign-up"),
    email: z.email("Enter a valid email"),
    password: z
      .string()
      .min(MIN_PASSWORD, `At least ${MIN_PASSWORD} characters`),
    name: z.string().trim().min(1, "Name is required"),
  }),
]);

type LoginValues = z.infer<typeof loginSchema>;

function LoginPage() {
  const router = useRouter();
  const navigate = useNavigate();
  const { canSignUp } = Route.useLoaderData();
  const [serverError, setServerError] = useState<string | null>(null);
  // Password accepted, two-factor is on: ask for the code next.
  const [needsCode, setNeedsCode] = useState(false);

  const form = useForm<LoginValues>({
    initialValues: { mode: "sign-in", email: "", password: "", name: "" },
    // Same zod schema style as everywhere else; Mantine maps issues to fields.
    validate: schemaResolver(loginSchema, { sync: true }),
    validateInputOnBlur: true,
  });

  const isSignUp = form.values.mode === "sign-up";

  async function handleSubmit(values: LoginValues) {
    setServerError(null);
    // Better Auth returns { data, error } instead of throwing.
    const { email, password, name } = values;
    const { data, error } =
      values.mode === "sign-up"
        ? await authClient.signUp.email({ email, password, name })
        : await authClient.signIn.email({ email, password });

    if (error) {
      setServerError(error.message ?? "Something went wrong");
      return;
    }
    if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
      setNeedsCode(true);
      return;
    }
    await signedIn(data);
  }

  async function signedIn(data: unknown) {
    const next = oauthNext(data);
    if (next) {
      window.location.assign(next);
      return;
    }
    // Re-run loaders/beforeLoad so they see the new session cookie.
    await router.invalidate();
    await navigate({ to: "/" });
  }

  if (needsCode) {
    return (
      <TwoFactorStep
        onDone={signedIn}
        onRestart={(message) => {
          setNeedsCode(false);
          form.setFieldValue("password", "");
          setServerError(message);
        }}
      />
    );
  }

  return (
    <Center mih="100vh" px="md" py="xl">
      <Stack w="100%" maw={384} gap="lg">
        <Text ta="center" fw={700} size="lg">
          Evolve
        </Text>

        <Paper withBorder shadow="xs" p="lg">
          {/* form.onSubmit validates first; handleSubmit only runs if valid. */}
          <form onSubmit={form.onSubmit(handleSubmit)} noValidate>
            <Stack gap="md">
              <div>
                <Title order={2} size="h3">
                  {isSignUp ? "Create an account" : "Welcome back"}
                </Title>
                <Text size="sm" c="dimmed">
                  {isSignUp
                    ? "Sign up with your email and a password."
                    : "Sign in to continue."}
                </Text>
              </div>

              {isSignUp && (
                <TextInput
                  label="Name"
                  autoComplete="name"
                  {...form.getInputProps("name")}
                />
              )}
              <TextInput
                label="Email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                {...form.getInputProps("email")}
              />
              <PasswordInput
                label="Password"
                autoComplete={isSignUp ? "new-password" : "current-password"}
                {...form.getInputProps("password")}
              />

              {serverError && (
                <Alert color="red" variant="light" p="xs">
                  {serverError}
                </Alert>
              )}

              <Button type="submit" fullWidth loading={form.submitting}>
                {isSignUp ? "Create account" : "Sign in"}
              </Button>

              {(canSignUp || isSignUp) && (
                <Text size="sm" c="dimmed" ta="center">
                  {isSignUp
                    ? "Already have an account?"
                    : "Don't have an account?"}{" "}
                  <Anchor
                    component="button"
                    type="button"
                    fw={600}
                    onClick={() => {
                      form.setFieldValue(
                        "mode",
                        isSignUp ? "sign-in" : "sign-up",
                      );
                      form.clearErrors();
                      setServerError(null);
                    }}
                  >
                    {isSignUp ? "Sign in" : "Sign up"}
                  </Anchor>
                </Text>
              )}
            </Stack>
          </form>
        </Paper>
      </Stack>
    </Center>
  );
}

/** Second sign-in step: a 6-digit authenticator code, or a backup code. */
function TwoFactorStep({
  onDone,
  onRestart,
}: {
  onDone: (data: unknown) => Promise<void>;
  onRestart: (message: string) => void;
}) {
  const [useBackup, setUseBackup] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = code.replace(/\s/g, "");
    if (!trimmed) return;
    setBusy(true);
    setError(null);
    const { data, error } = useBackup
      ? await authClient.twoFactor.verifyBackupCode({ code: trimmed })
      : await authClient.twoFactor.verifyTotp({ code: trimmed });
    setBusy(false);
    if (!error) {
      await onDone(data);
      return;
    }
    setCode("");
    // The challenge is gone (expired after 10 minutes, or 5 wrong codes): start over.
    if (
      error.code === "INVALID_TWO_FACTOR_COOKIE" ||
      error.code === "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE"
    ) {
      onRestart("Sign in again to get a new chance at the code.");
      return;
    }
    setError(
      error.status === 429
        ? "Too many tries. Wait a few minutes, then try again."
        : "That code didn't work. Try again.",
    );
  }

  return (
    <Center mih="100vh" px="md" py="xl">
      <Stack w="100%" maw={384} gap="lg">
        <Text ta="center" fw={700} size="lg">
          Evolve
        </Text>
        <Paper withBorder shadow="xs" p="lg">
          <form onSubmit={submit} noValidate>
            <Stack gap="md">
              <div>
                <Title order={2} size="h3">
                  {useBackup ? "Backup code" : "Authenticator code"}
                </Title>
                <Text size="sm" c="dimmed">
                  {useBackup
                    ? "Enter one of the backup codes you saved. Each works once."
                    : "Enter the 6-digit code from your authenticator app."}
                </Text>
              </div>
              <TextInput
                label={useBackup ? "Backup code" : "Code"}
                value={code}
                onChange={(e) => setCode(e.currentTarget.value)}
                autoComplete="one-time-code"
                inputMode={useBackup ? "text" : "numeric"}
                maxLength={useBackup ? 32 : 6}
                autoFocus
                data-autofocus
              />
              {error && (
                <Alert color="red" variant="light" p="xs">
                  {error}
                </Alert>
              )}
              <Button type="submit" fullWidth loading={busy}>
                Verify
              </Button>
              <Anchor
                component="button"
                type="button"
                size="sm"
                ta="center"
                onClick={() => {
                  setUseBackup(!useBackup);
                  setCode("");
                  setError(null);
                }}
              >
                {useBackup
                  ? "Use the authenticator app instead"
                  : "Lost your phone? Use a backup code"}
              </Anchor>
            </Stack>
          </form>
        </Paper>
      </Stack>
    </Center>
  );
}
