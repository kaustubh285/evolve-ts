import { Badge, Card, Group, Stack, Text } from "@mantine/core";
import { LinkButton, LinkCard } from "#/components/links";
import { formatIso } from "#/lib/dates";
import type { Day } from "#/server/check-in.db";
import { CheckInCompact } from "./check-in-compact";

type DayCardProps = {
  day: Day;
  /** Zone to show times in (from router context). */
  timeZone: string;
  /** Today gets the "Today" tag and, when nothing is logged yet, a start button. */
  isToday?: boolean;
};

/**
 * One day in D-Sol, whatever state it's in. Days with nothing logged look neutral
 * (gray, no warning colours, no counts): coming back after a gap should feel normal.
 */
export function DayCard({ day, timeZone, isToday = false }: DayCardProps) {
  if (day.status === "filled") {
    return (
      <CheckInCompact
        day={day}
        timeZone={timeZone}
        tag={isToday ? "Today" : undefined}
      />
    );
  }

  if (isToday) {
    // Same footprint as a card, dashed so it reads as "not filled yet".
    return (
      <Card
        withBorder
        radius="md"
        padding="md"
        style={{ borderStyle: "dashed" }}
      >
        <Stack gap="xs" h="100%" justify="space-between">
          <div>
            <Text fw={600}>{formatIso(day.date)}</Text>
            <Text size="sm" c="dimmed">
              Nothing logged yet today
            </Text>
          </div>
          <Group>
            <LinkButton
              to="/check-in/$date"
              params={{ date: day.date }}
              size="xs"
            >
              Start today
            </LinkButton>
          </Group>
        </Stack>
      </Card>
    );
  }

  // Past day, skipped or empty: quiet, and still a link in case you want to fill it in.
  const skipped = day.status === "skipped";
  return (
    <LinkCard
      to="/check-in/$date"
      params={{ date: day.date }}
      withBorder
      padding="md"
      radius="md"
      style={skipped ? undefined : { borderStyle: "dashed" }}
    >
      <Group justify="space-between" wrap="nowrap">
        <Text fw={600} c="dimmed">
          {formatIso(day.date)}
        </Text>
        {skipped ? (
          <Badge size="sm" variant="light" color="gray">
            Skipped
          </Badge>
        ) : (
          <Text size="sm" c="dimmed">
            Nothing logged
          </Text>
        )}
      </Group>
    </LinkCard>
  );
}
