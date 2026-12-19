import {
  Alert,
  Button,
  Center,
  Code,
  Group,
  List,
  Paper,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { hasSession } from "#/lib/auth.functions";
import { authClient } from "#/lib/auth-client";
import { getOAuthClientInfo } from "#/server/oauth.functions";

// T3b: Better Auth's OAuth server sends the browser here after sign-in, when an app
// (Claude's connector) asks for access. The URL carries the signed request; the client
// plugin sends it back with Approve or Deny, and the answer says where to go next.

/** What each scope lets the app do, in plain words. */
const SCOPE_TEXT: Record<string, string> = {
  gym: "Read your D-Terra workouts, exercises, recent sleep and health events, and write workout drafts. It can't change workouts you've started.",
  offline_access:
    "Stay connected without asking again, until you disconnect it on the account page.",
};

export const Route = createFileRoute("/oauth/consent")({
  beforeLoad: async ({ location }) => {
    // Not signed in (expired, or opened directly): sign in first, keeping the request.
    if (!(await hasSession()))
      throw redirect({ href: `/login${location.searchStr}` });
  },
  loader: async ({ location }) => {
    const params = new URLSearchParams(location.searchStr);
    const clientId = params.get("client_id");
    const scopes = (params.get("scope") ?? "").split(" ").filter(Boolean);
    const client = clientId
      ? await getOAuthClientInfo({ data: { clientId } })
      : null;
    return { client, scopes };
  },
  component: ConsentPage,
});

function ConsentPage() {
  const { client, scopes } = Route.useLoaderData();
  const [busy, setBusy] = useState<"approve" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function answer(accept: boolean) {
    setBusy(accept ? "approve" : "deny");
    setError(null);
    const { data, error } = await authClient.oauth2.consent({ accept });
    if (error || !data?.url) {
      setBusy(null);
      setError(
        error?.message ?? "This request has expired. Start again from the app.",
      );
      return;
    }
    window.location.assign(data.url);
  }

  return (
    <Center mih="100vh" px="md" py="xl">
      <Stack w="100%" maw={440} gap="lg">
        <Text ta="center" fw={700} size="lg">
          Evolve
        </Text>
        <Paper withBorder shadow="xs" p="lg">
          {!client ? (
            <Alert color="red" variant="light">
              This request isn't valid any more. Start again from the app.
            </Alert>
          ) : (
            <Stack gap="md">
              {/* The name is whatever the app registered with, so anyone can call
                  themselves "Claude". Where the code goes is the part that can't be
                  faked: that's the headline. */}
              <div>
                <Title order={2} size="h3">
                  Connect an app that sends you back to{" "}
                  {client.redirectHosts.map((h, i) => (
                    <span key={h}>
                      {i > 0 && ", "}
                      <Code fz="inherit">{h}</Code>
                    </span>
                  ))}
                  ?
                </Title>
                <Text size="sm" c="dimmed">
                  It calls itself "{client.name}"
                  {client.host && (
                    <>
                      {" "}
                      and registered from <Code>{client.host}</Code>
                    </>
                  )}
                  . Names can be made up: check the address above.
                </Text>
              </div>
              <Text size="sm">It's asking to:</Text>
              <List size="sm" spacing="xs">
                {scopes.map((s) => (
                  <List.Item key={s}>{SCOPE_TEXT[s] ?? s}</List.Item>
                ))}
              </List>
              <Alert color="yellow" variant="light" p="xs">
                Only approve if you started this from that app just now. If you
                didn't, press Deny.
              </Alert>
              {error && (
                <Alert color="red" variant="light" p="xs">
                  {error}
                </Alert>
              )}
              <Group grow>
                <Button
                  variant="default"
                  loading={busy === "deny"}
                  disabled={busy !== null}
                  onClick={() => answer(false)}
                >
                  Deny
                </Button>
                <Button
                  loading={busy === "approve"}
                  disabled={busy !== null}
                  onClick={() => answer(true)}
                >
                  Approve
                </Button>
              </Group>
            </Stack>
          )}
        </Paper>
      </Stack>
    </Center>
  );
}
