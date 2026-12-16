import {
  ActionIcon,
  Button,
  Group,
  Modal,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { Calendar } from "@mantine/dates";
import { useDisclosure } from "@mantine/hooks";
import { createFileRoute, linkOptions } from "@tanstack/react-router";
import { Calendar1Icon, CalendarOff } from "lucide-react";
import { DayCard } from "#/components/check-in/day-card";
import { SkipDaysForm } from "#/components/check-in/skip-days-form";
import { PageWrapper } from "#/components/page-wrapper";
import { RangeMiniCalendar } from "#/components/range-mini-calendar";
import { rangeSearch, resolveRange } from "#/lib/date-range";
import { todayIso } from "#/lib/dates";
import { getDays } from "#/server/check-in.functions";

export const Route = createFileRoute("/_authed/check-in/")({
  component: RouteComponent,
  validateSearch: rangeSearch,
  // Loader re-runs whenever `from` changes.
  loaderDeps: ({ search }) => ({ from: search.from }),
  loader: async ({ context, deps }) => {
    const today = todayIso(context.timeZone);
    const { from, to, includesToday } = resolveRange(today, deps.from);

    // Today's box doesn't depend on the range. Usually today IS in the range, so one call;
    // only when you've paged elsewhere do we fetch today on its own (in parallel).
    const [range, todayOnly] = await Promise.all([
      getDays({ data: { from, to } }),
      includesToday ? null : getDays({ data: { from: today, to: today } }),
    ]);
    const todayDay = (todayOnly ?? range).days.find((d) => d.date === today);
    if (!todayDay) throw new Error("today missing from getDays"); // always returned

    return {
      today,
      from,
      timeZone: context.timeZone,
      todayDay,
      // Every past day in the range, newest first, plus future days that already have
      // something logged. Today has its own box above; empty future days have nothing to show.
      recent: range.days.filter(
        (d) => d.date < today || (d.date > today && d.status === "filled"),
      ),
    };
  },
});

function RouteComponent() {
  const { today, from, timeZone, todayDay, recent } = Route.useLoaderData();
  const navigate = Route.useNavigate();
  // Dots on the mini-calendar: days with something logged (today lives outside `recent`).
  const filled = new Set(
    [todayDay, ...recent]
      .filter((d) => d.status === "filled")
      .map((d) => d.date),
  );
  const [calOpened, { open: calOpen, close: calClose }] = useDisclosure(false);
  const [skipOpened, { open: skipOpen, close: skipClose }] =
    useDisclosure(false);
  return (
    <PageWrapper
      title="D-Sol"
      breadcrumbs={[
        { label: "Home", link: linkOptions({ to: "/" }) },
        { label: "D-Sol" },
      ]}
      actions={
        <Group gap="xs" wrap="nowrap">
          <Button
            variant="subtle"
            color="gray"
            size="xs"
            leftSection={<CalendarOff size={14} />}
            onClick={skipOpen}
          >
            Skip days
          </Button>
          <ActionIcon onClick={calOpen}>
            <Calendar1Icon />
          </ActionIcon>
        </Group>
      }
    >
      <Modal opened={calOpened} onClose={calClose} withCloseButton={false}>
        <Calendar
          withCellSpacing
          withWeekNumbers
          fullWidth
          withNativeLevelSelect
        />
      </Modal>
      <Modal opened={skipOpened} onClose={skipClose} title="Skip days">
        {/* Rendered only while open, so each opening starts with nothing picked. */}
        {skipOpened && <SkipDaysForm today={today} onDone={skipClose} />}
      </Modal>
      <SimpleGrid cols={{ base: 1, xs: 2, md: 3 }} spacing="md">
        <DayCard day={todayDay} timeZone={timeZone} isToday />
      </SimpleGrid>

      <Stack gap="sm">
        {/* wrap: on a phone the calendar drops under the title at full width. */}
        <Group justify="space-between" align="center" gap="xs">
          <Title order={2} size="h4">
            Recent
          </Title>
          <RangeMiniCalendar
            from={from}
            marked={filled}
            markLabel="logged"
            // Controlled by the URL: arrows → new ?from → loader fetches that range.
            onChange={(date) =>
              navigate({
                search: { from: date },
                replace: true, // paging days shouldn't fill the back-button history
                resetScroll: false,
              })
            }
          />
        </Group>
        {recent.length > 0 ? (
          <SimpleGrid cols={{ base: 1, xs: 2, md: 3 }} spacing="md">
            {recent.map((day) => (
              <DayCard key={day.date} day={day} timeZone={timeZone} />
            ))}
          </SimpleGrid>
        ) : (
          <Text size="sm" c="dimmed">
            Nothing to show for these days yet.
          </Text>
        )}
      </Stack>
    </PageWrapper>
  );
}
