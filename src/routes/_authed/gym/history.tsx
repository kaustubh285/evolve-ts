import { Button, Group, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { createFileRoute, linkOptions } from "@tanstack/react-router";
import { CalendarDays, ClipboardPaste, Library } from "lucide-react";
import { useState } from "react";
import { ImportStrongModal } from "#/components/gym/import-strong-modal";
import { SessionCompact } from "#/components/gym/session-compact";
import { LinkButton } from "#/components/links";
import { PageWrapper } from "#/components/page-wrapper";
import { RangeMiniCalendar } from "#/components/range-mini-calendar";
import { RANGE_DAYS, rangeSearch, resolveRange } from "#/lib/date-range";
import { addDays, formatIso, todayIso } from "#/lib/dates";
import { getSessionRange } from "#/server/gym.functions";

export const Route = createFileRoute("/_authed/gym/history")({
  component: RouteComponent,
  // Same ?from= range as the check-in page.
  validateSearch: rangeSearch,
  loaderDeps: ({ search }) => ({ from: search.from }),
  loader: async ({ context, deps }) => {
    const { from, to } = resolveRange(todayIso(context.timeZone), deps.from);
    const { sessions } = await getSessionRange({ data: { from, to } });
    return { from, to, timeZone: context.timeZone, sessions };
  },
});

function RouteComponent() {
  const { from, to, timeZone, sessions } = Route.useLoaderData();
  const navigate = Route.useNavigate();
  const workoutDays = new Set(sessions.map((s) => s.date));
  // null = closed; a string = open with that clipboard text.
  const [importText, setImportText] = useState<string | null>(null);

  // Read in the click handler: browsers only allow clipboard reads right after a user
  // gesture, and only on https/localhost. Refused or unavailable → open with an empty box.
  async function openImport() {
    let text = "";
    try {
      text = (await navigator.clipboard?.readText()) ?? "";
    } catch {
      // permission denied / insecure origin — the modal asks to paste manually
    }
    setImportText(text);
  }

  return (
    <PageWrapper
      title="D-Terra"
      breadcrumbs={[
        { label: "Home", link: linkOptions({ to: "/" }) },
        { label: "D-Terra" },
      ]}
      actions={
        <LinkButton to="/gym" leftSection={<CalendarDays size={16} />}>
          Today
        </LinkButton>
      }
    >
      {/* Under the title, not next to it: three buttons there squeeze the title on a phone. */}
      <Group gap="xs">
        <LinkButton
          to="/gym/library"
          variant="default"
          size="xs"
          leftSection={<Library size={14} />}
        >
          Library
        </LinkButton>
        <Button
          variant="default"
          size="xs"
          leftSection={<ClipboardPaste size={14} />}
          onClick={openImport}
        >
          Import from Strong
        </Button>
      </Group>
      <ImportStrongModal
        opened={importText !== null}
        initialText={importText ?? ""}
        onClose={() => setImportText(null)}
        // Imports are often old (weeks ago). Page the list so the newest imported
        // workout's day is the last day shown — otherwise you'd import and see nothing.
        onImported={(dates) => {
          const newest = dates.reduce((a, b) => (a > b ? a : b)); // ISO sorts like dates
          navigate({
            search: { from: addDays(newest, -(RANGE_DAYS - 1)) },
            resetScroll: false,
          });
        }}
      />
      <Stack gap="sm">
        {/* wrap: on a phone the calendar drops under the title at full width. */}
        <Group justify="space-between" align="center" gap="xs">
          <Title order={2} size="h4">
            Recent
          </Title>
          <RangeMiniCalendar
            from={from}
            marked={workoutDays}
            markLabel="workout"
            onChange={(date) =>
              navigate({
                search: { from: date },
                replace: true, // paging days shouldn't fill the back-button history
                resetScroll: false,
              })
            }
          />
        </Group>

        {sessions.length > 0 ? (
          <SimpleGrid cols={{ base: 1, xs: 2, md: 3 }} spacing="md">
            {sessions.map((s) => (
              <SessionCompact key={s.id} session={s} timeZone={timeZone} />
            ))}
          </SimpleGrid>
        ) : (
          <Text size="sm" c="dimmed">
            No sessions between {formatIso(from)} and {formatIso(to)}.
          </Text>
        )}
      </Stack>
    </PageWrapper>
  );
}
