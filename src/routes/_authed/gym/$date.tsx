import { Alert, Button, Group, Stack, Text, Title } from "@mantine/core";
import {
  createFileRoute,
  linkOptions,
  notFound,
  useNavigate,
} from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Play, Plus, Repeat } from "lucide-react";
import { useState } from "react";
import { SessionCompact } from "#/components/gym/session-compact";
import { LinkActionIcon, LinkButton } from "#/components/links";
import { PageWrapper } from "#/components/page-wrapper";
import { addDays, formatIso, todayIso } from "#/lib/dates";
import { isoDate } from "#/lib/zod-schemas/common";
import { getGymDay, startSession } from "#/server/gym.functions";

// One day in D-Terra: the session still open (continue it), or start one (repeat the last
// one, or empty), plus whatever was already logged that day. Works for past days too:
// that's how a workout from another day gets logged.
export const Route = createFileRoute("/_authed/gym/$date")({
  component: RouteComponent,
  params: {
    parse: ({ date }) => {
      if (!isoDate.safeParse(date).success) throw notFound();
      return { date };
    },
  },
  loader: async ({ params, context }) => {
    const day = await getGymDay({ data: { date: params.date } });
    return {
      ...day,
      today: todayIso(context.timeZone),
      timeZone: context.timeZone,
    };
  },
});

function RouteComponent() {
  const { date } = Route.useParams();
  const { sessions, open, repeatFrom, today, timeZone } = Route.useLoaderData();
  const navigate = useNavigate();
  const [starting, setStarting] = useState<"repeat" | "empty" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = sessions.filter((s) => s.id !== open?.id);

  async function start(mode: "repeat" | "empty") {
    setStarting(mode);
    setError(null);
    try {
      const { id } = await startSession({
        data: { id: crypto.randomUUID(), date, mode },
      });
      navigate({ to: "/gym/session/$id", params: { id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start the session");
      setStarting(null);
    }
  }

  return (
    <PageWrapper
      title={date === today ? "Today" : formatIso(date)}
      description={date === today ? formatIso(date) : undefined}
      size="sm"
      breadcrumbs={[
        { label: "D-Terra", link: linkOptions({ to: "/gym/history" }) },
        { label: formatIso(date) },
      ]}
      actions={<DayArrows date={date} today={today} />}
    >
      <Stack gap="md">
        {error && (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        )}

        {open ? (
          <Stack gap="xs">
            <SessionCompact session={open} timeZone={timeZone} />
            <Button
              size="xl"
              leftSection={<Play size={20} />}
              onClick={() =>
                navigate({ to: "/gym/session/$id", params: { id: open.id } })
              }
            >
              {open.status === "draft" ? "Open session" : "Continue session"}
            </Button>
          </Stack>
        ) : (
          <Stack gap="xs">
            {repeatFrom && (
              <Button
                size="xl"
                leftSection={<Repeat size={20} />}
                loading={starting === "repeat"}
                disabled={starting !== null}
                onClick={() => start("repeat")}
              >
                Repeat last session
              </Button>
            )}
            {repeatFrom && (
              <Text size="sm" c="dimmed" ta="center">
                {repeatFrom.title ?? "Workout"} · {formatIso(repeatFrom.date)},
                with last time's numbers as targets
              </Text>
            )}
            <Button
              size="lg"
              variant={repeatFrom ? "default" : "filled"}
              leftSection={<Plus size={20} />}
              loading={starting === "empty"}
              disabled={starting !== null}
              onClick={() => start("empty")}
            >
              Start empty session
            </Button>
          </Stack>
        )}

        {done.length > 0 && (
          <Stack gap="xs">
            <Title order={2} size="h4">
              {open ? "Also on this day" : "Logged"}
            </Title>
            {done.map((s) => (
              <SessionCompact key={s.id} session={s} timeZone={timeZone} />
            ))}
          </Stack>
        )}
      </Stack>
    </PageWrapper>
  );
}

/** Previous and next day, and back to today from any other day. */
function DayArrows({ date, today }: { date: string; today: string }) {
  return (
    <Group gap={4} wrap="nowrap" mt="md">
      <LinkActionIcon
        to="/gym/$date"
        params={{ date: addDays(date, -1) }}
        variant="subtle"
        color="gray"
        size="lg"
        aria-label="Previous day"
      >
        <ChevronLeft size={20} />
      </LinkActionIcon>
      {date !== today && (
        <LinkButton
          to="/gym/$date"
          params={{ date: today }}
          variant="subtle"
          color="gray"
          size="compact-sm"
        >
          Today
        </LinkButton>
      )}
      <LinkActionIcon
        to="/gym/$date"
        params={{ date: addDays(date, 1) }}
        variant="subtle"
        color="gray"
        size="lg"
        aria-label="Next day"
      >
        <ChevronRight size={20} />
      </LinkActionIcon>
    </Group>
  );
}
