import { Badge, Card, Group, Stack, Text } from "@mantine/core";
import { LinkCard } from "#/components/links";
import { formatIso, timeInZone } from "#/lib/dates";
import { formatMinutes } from "#/lib/format";
import { summarizeSets } from "#/lib/gym/logger";
import { skipReasonLabel } from "#/lib/zod-schemas/gym";
import type { SessionFull } from "#/server/gym-session.db";

// A D-Terra session at a glance. Used by D-Sol, Home, the history and the day page.

export type SessionWithItems = SessionFull;

const STATUS_LABEL = {
  draft: "Planned",
  in_progress: "In progress",
  submitted: null,
} as const;

/** "Lat Pulldown (Cable)" + "3 sets · top 25 kg", or "skipped · pain" / "swapped". */
export function itemLines(session: SessionWithItems) {
  return session.items.map((item) => {
    const finished = item.sets.filter((s) => s.completedAt);
    let detail: string;
    if (item.status === "skipped")
      detail = item.skipReason
        ? `skipped · ${skipReasonLabel(item.skipReason).toLowerCase()}`
        : "skipped";
    else if (item.status === "swapped") detail = "swapped";
    else if (finished.length)
      detail = summarizeSets(item.exercise.trackingType, finished);
    else
      detail = `${item.sets.length} ${item.sets.length === 1 ? "set" : "sets"} planned`;
    return {
      id: item.id,
      name: item.exercise.name,
      detail,
      muted: item.status === "skipped" || item.status === "swapped",
    };
  });
}

type SessionCompactProps = {
  session: SessionWithItems;
  /** Zone to show the start time in (from router context). */
  timeZone: string;
  /** Card opens the session in the logger. Default true. */
  link?: boolean;
  /** How many exercises before "+N more". Default 4. */
  maxExercises?: number;
};

export function SessionCompact({
  session: s,
  timeZone,
  link = true,
  maxExercises = 4,
}: SessionCompactProps) {
  const lines = itemLines(s);
  const hidden = lines.length - maxExercises;
  const status = STATUS_LABEL[s.status];

  const body = (
    <Stack gap="xs">
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <div>
          <Text fw={600} lineClamp={1}>
            {s.title ?? "Workout"}
          </Text>
          <Text size="sm" c="dimmed">
            {formatIso(s.date)}
            {s.startedAt && ` · ${timeInZone(s.startedAt, timeZone)}`}
            {s.durationMin && ` · ${formatMinutes(s.durationMin)}`}
          </Text>
        </div>
        {status && (
          <Badge variant="light" size="sm">
            {status}
          </Badge>
        )}
      </Group>

      {lines.length > 0 ? (
        <Stack gap={2}>
          {lines.slice(0, maxExercises).map((l) => (
            <Group key={l.id} justify="space-between" wrap="nowrap" gap="xs">
              <Text
                size="sm"
                lineClamp={1}
                c={l.muted ? "dimmed" : undefined}
                td={l.muted ? "line-through" : undefined}
              >
                {l.name}
              </Text>
              <Text size="sm" c="dimmed" style={{ whiteSpace: "nowrap" }}>
                {l.detail}
              </Text>
            </Group>
          ))}
          {hidden > 0 && (
            <Text size="xs" c="dimmed">
              +{hidden} more
            </Text>
          )}
        </Stack>
      ) : (
        <Text size="sm" c="dimmed">
          No exercises
        </Text>
      )}
    </Stack>
  );

  return link ? (
    <LinkCard
      to="/gym/session/$id"
      params={{ id: s.id }}
      withBorder
      padding="md"
      radius="md"
    >
      {body}
    </LinkCard>
  ) : (
    <Card withBorder padding="md" radius="md">
      {body}
    </Card>
  );
}
