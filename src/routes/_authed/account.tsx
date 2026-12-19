import {
  Alert,
  Button,
  Card,
  Code,
  CopyButton,
  Group,
  Image,
  PasswordInput,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import {
  createFileRoute,
  linkOptions,
  useRouteContext,
  useRouter,
} from "@tanstack/react-router";
import { ShieldCheck, ShieldOff } from "lucide-react";
import { useState } from "react";
import { renderSVG } from "uqr";
import { PageWrapper } from "#/components/page-wrapper";
import { authClient } from "#/lib/auth-client";
import { disconnectApp, getConnections } from "#/server/oauth.functions";

// Same as minPasswordLength in src/lib/auth.ts.
const MIN_PASSWORD = 12;

export const Route = createFileRoute("/_authed/account")({
  loader: async () => ({ connections: await getConnections() }),
  component: AccountPage,
});

function AccountPage() {
  return (
    <PageWrapper
      title="Account and security"
      size="sm"
      breadcrumbs={[
        { label: "Home", link: linkOptions({ to: "/" }) },
        { label: "Account", link: linkOptions({ to: "/account" }) },
      ]}
    >
      <Stack gap="lg">
        <TwoFactorCard />
        <PasswordCard />
        <SessionsCard />
        <ConnectedAppsCard />
      </Stack>
    </PageWrapper>
  );
}

/** "Something went wrong" from Better Auth's { error } shape. */
function messageOf(error: { message?: string; status?: number } | null) {
  if (!error) return null;
  if (error.status === 429) return "Too many tries. Wait a minute.";
  return error.message || "Something went wrong";
}

// ── Two-factor ────────────────────────────────────────────────────────────

type Setup = { totpURI: string; backupCodes: string[] };

function TwoFactorCard() {
  const router = useRouter();
  const { user } = useRouteContext({ from: "/_authed" });
  const enabled = Boolean(
    (user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled,
  );
  const [step, setStep] = useState<
    "idle" | "enable" | "disable" | "codes" | "setup" | "show-codes"
  >("idle");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);

  async function refresh() {
    await router.invalidate();
  }

  return (
    <Card withBorder padding="lg">
      <Stack gap="md">
        <Group gap="xs">
          {enabled ? (
            <ShieldCheck size={20} color="var(--mantine-color-green-7)" />
          ) : (
            <ShieldOff size={20} color="var(--mantine-color-orange-7)" />
          )}
          <Title order={3} size="h4">
            Two-factor sign-in {enabled ? "is on" : "is off"}
          </Title>
        </Group>
        <Text size="sm" c="dimmed">
          {enabled
            ? "Signing in needs your password and a code from your authenticator app."
            : "Add a code from an authenticator app (1Password, Google Authenticator, Authy) to every sign-in, so a password alone isn't enough."}
        </Text>

        {step === "idle" && !enabled && (
          <Group>
            <Button onClick={() => setStep("enable")}>Turn on</Button>
          </Group>
        )}
        {step === "idle" && enabled && (
          <Group>
            <Button variant="default" onClick={() => setStep("codes")}>
              New backup codes
            </Button>
            <Button
              variant="subtle"
              color="red"
              onClick={() => setStep("disable")}
            >
              Turn off
            </Button>
          </Group>
        )}

        {step === "enable" && (
          <PasswordConfirm
            action="Continue"
            onCancel={() => setStep("idle")}
            onConfirm={async (password) => {
              const { data, error } = await authClient.twoFactor.enable({
                password,
              });
              if (error || !data || !("totpURI" in data)) return error;
              setSetup({
                totpURI: data.totpURI,
                backupCodes: data.backupCodes,
              });
              setStep("setup");
              return null;
            }}
          />
        )}

        {step === "setup" && setup && (
          <FinishSetup
            setup={setup}
            onCancel={() => {
              setSetup(null);
              setStep("idle");
            }}
            onDone={async () => {
              setSetup(null);
              setStep("idle");
              await refresh();
            }}
          />
        )}

        {step === "codes" && (
          <PasswordConfirm
            action="Make new codes"
            note="Your old backup codes stop working."
            onCancel={() => setStep("idle")}
            onConfirm={async (password) => {
              const { data, error } =
                await authClient.twoFactor.generateBackupCodes({ password });
              if (error || !data) return error;
              setCodes(data.backupCodes);
              setStep("show-codes");
              return null;
            }}
          />
        )}

        {step === "show-codes" && codes && (
          <Stack gap="sm">
            <BackupCodes codes={codes} />
            <Group>
              <Button
                onClick={() => {
                  setCodes(null);
                  setStep("idle");
                }}
              >
                I've saved them
              </Button>
            </Group>
          </Stack>
        )}

        {step === "disable" && (
          <PasswordConfirm
            action="Turn off two-factor"
            color="red"
            note="Signing in will need only your password."
            onCancel={() => setStep("idle")}
            onConfirm={async (password) => {
              const { error } = await authClient.twoFactor.disable({
                password,
              });
              if (error) return error;
              setStep("idle");
              await refresh();
              return null;
            }}
          />
        )}
      </Stack>
    </Card>
  );
}

/** Scan the QR code, save the backup codes, then prove it works with one code. */
function FinishSetup({
  setup,
  onCancel,
  onDone,
}: {
  setup: Setup;
  onCancel: () => void;
  onDone: () => Promise<void>;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const secret = new URL(setup.totpURI).searchParams.get("secret") ?? "";
  // An <img> of the SVG, so no HTML is injected into the page.
  const qr = `data:image/svg+xml;utf8,${encodeURIComponent(
    renderSVG(setup.totpURI, { border: 2 }),
  )}`;

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await authClient.twoFactor.verifyTotp({
      code: code.replace(/\s/g, ""),
    });
    setBusy(false);
    if (error) {
      setCode("");
      setError(messageOf(error));
      return;
    }
    await onDone();
  }

  return (
    <Stack gap="md">
      <Text size="sm" fw={600}>
        1. Scan this with your authenticator app
      </Text>
      <Image src={qr} alt="QR code for your authenticator app" w={200} />
      <Text size="xs" c="dimmed">
        Can't scan? Enter this key by hand: <Code>{secret}</Code>
      </Text>

      <Text size="sm" fw={600}>
        2. Save these backup codes somewhere safe (a password manager)
      </Text>
      <BackupCodes codes={setup.backupCodes} />

      <form onSubmit={verify} noValidate>
        <Stack gap="sm">
          <Text size="sm" fw={600}>
            3. Enter the code the app shows now
          </Text>
          <TextInput
            aria-label="Code"
            value={code}
            onChange={(e) => setCode(e.currentTarget.value)}
            autoComplete="one-time-code"
            inputMode="numeric"
            maxLength={6}
            w={160}
          />
          {error && (
            <Alert color="red" variant="light" p="xs">
              {error}
            </Alert>
          )}
          <Group>
            <Button type="submit" loading={busy} disabled={code.length < 6}>
              Turn on
            </Button>
            <Button variant="subtle" onClick={onCancel}>
              Cancel
            </Button>
          </Group>
        </Stack>
      </form>
    </Stack>
  );
}

function BackupCodes({ codes }: { codes: string[] }) {
  return (
    <Stack gap="xs">
      <Text size="xs" c="dimmed">
        Each code signs you in once, if you lose your phone. They won't be shown
        again.
      </Text>
      <SimpleGrid cols={2} spacing={4} maw={320}>
        {codes.map((c) => (
          <Code key={c}>{c}</Code>
        ))}
      </SimpleGrid>
      <Group>
        <CopyButton value={codes.join("\n")}>
          {({ copied, copy }) => (
            <Button size="xs" variant="default" onClick={copy}>
              {copied ? "Copied" : "Copy all"}
            </Button>
          )}
        </CopyButton>
      </Group>
    </Stack>
  );
}

/** Asks for the password before a sensitive change. onConfirm returns an error or null. */
function PasswordConfirm({
  action,
  note,
  color,
  onCancel,
  onConfirm,
}: {
  action: string;
  note?: string;
  color?: string;
  onCancel: () => void;
  onConfirm: (
    password: string,
  ) => Promise<{ message?: string; status?: number } | null>;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!password) return;
    setBusy(true);
    setError(null);
    const err = await onConfirm(password);
    setBusy(false);
    if (err) setError(messageOf(err));
  }

  return (
    <form onSubmit={submit} noValidate>
      <Stack gap="sm">
        {note && (
          <Text size="sm" c="dimmed">
            {note}
          </Text>
        )}
        <PasswordInput
          label="Your password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.currentTarget.value)}
          maw={320}
          autoFocus
        />
        {error && (
          <Alert color="red" variant="light" p="xs">
            {error}
          </Alert>
        )}
        <Group>
          <Button type="submit" color={color} loading={busy}>
            {action}
          </Button>
          <Button variant="subtle" onClick={onCancel}>
            Cancel
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

// ── Password ──────────────────────────────────────────────────────────────

function PasswordCard() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setDone(false);
    if (next.length < MIN_PASSWORD) {
      setError(`At least ${MIN_PASSWORD} characters`);
      return;
    }
    if (next !== again) {
      setError("The new passwords don't match");
      return;
    }
    setBusy(true);
    setError(null);
    const { error } = await authClient.changePassword({
      currentPassword: current,
      newPassword: next,
      // Anyone signed in elsewhere with the old password is signed out.
      revokeOtherSessions: true,
    });
    setBusy(false);
    if (error) {
      setError(messageOf(error));
      return;
    }
    setCurrent("");
    setNext("");
    setAgain("");
    setDone(true);
  }

  return (
    <Card withBorder padding="lg">
      <form onSubmit={submit} noValidate>
        <Stack gap="sm">
          <Title order={3} size="h4">
            Password
          </Title>
          <PasswordInput
            label="Current password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.currentTarget.value)}
            maw={320}
          />
          <PasswordInput
            label="New password"
            description={`At least ${MIN_PASSWORD} characters. Changing it signs out every other device.`}
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.currentTarget.value)}
            maw={320}
          />
          <PasswordInput
            label="New password again"
            autoComplete="new-password"
            value={again}
            onChange={(e) => setAgain(e.currentTarget.value)}
            maw={320}
          />
          {error && (
            <Alert color="red" variant="light" p="xs">
              {error}
            </Alert>
          )}
          {done && (
            <Alert color="green" variant="light" p="xs">
              Password changed. Other devices are signed out.
            </Alert>
          )}
          <Group>
            <Button type="submit" loading={busy}>
              Change password
            </Button>
          </Group>
        </Stack>
      </form>
    </Card>
  );
}

// ── Sessions ──────────────────────────────────────────────────────────────

function SessionsCard() {
  const [state, setState] = useState<"idle" | "busy" | "done" | string>("idle");

  async function signOutOthers() {
    setState("busy");
    const { error } = await authClient.revokeOtherSessions();
    setState(error ? (messageOf(error) ?? "Something went wrong") : "done");
  }

  return (
    <Card withBorder padding="lg">
      <Stack gap="sm">
        <Title order={3} size="h4">
          Other devices
        </Title>
        <Text size="sm" c="dimmed">
          Signs out everywhere except this device. Use it if a phone or laptop
          is lost.
        </Text>
        {state === "done" && (
          <Alert color="green" variant="light" p="xs">
            Every other device is signed out.
          </Alert>
        )}
        {state !== "idle" && state !== "busy" && state !== "done" && (
          <Alert color="red" variant="light" p="xs">
            {state}
          </Alert>
        )}
        <Group>
          <Button
            variant="default"
            loading={state === "busy"}
            onClick={signOutOthers}
          >
            Sign out other devices
          </Button>
        </Group>
      </Stack>
    </Card>
  );
}

// ── Connected apps (T3b) ──────────────────────────────────────────────────

/** Apps approved through OAuth (Claude's connector). Disconnecting works at once. */
function ConnectedAppsCard() {
  const { connections } = Route.useLoaderData();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function remove(clientId: string) {
    setBusy(clientId);
    setError(null);
    try {
      await disconnectApp({ data: { clientId } });
      await router.invalidate();
    } catch {
      setError("Couldn't disconnect it. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card withBorder padding="lg">
      <Stack gap="sm">
        <Title order={3} size="h4">
          Connected apps
        </Title>
        <Text size="sm" c="dimmed">
          Apps you approved, like Claude's D-Terra coach. Disconnecting stops
          them straight away; they have to ask again to get back in.
        </Text>
        {error && (
          <Alert color="red" variant="light" p="xs">
            {error}
          </Alert>
        )}
        {connections.length === 0 ? (
          <Text size="sm">None.</Text>
        ) : (
          connections.map((c) => (
            <Group key={c.clientId} justify="space-between" wrap="nowrap">
              <div>
                <Text size="sm" fw={500}>
                  {c.name}
                </Text>
                <Text size="xs" c="dimmed">
                  {c.host ? `${c.host}, ` : ""}since{" "}
                  {new Date(c.connectedAt).toLocaleDateString()}
                </Text>
              </div>
              <Button
                variant="default"
                size="xs"
                loading={busy === c.clientId}
                onClick={() => remove(c.clientId)}
              >
                Disconnect
              </Button>
            </Group>
          ))
        )}
      </Stack>
    </Card>
  );
}
