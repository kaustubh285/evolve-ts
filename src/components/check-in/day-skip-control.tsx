import { Badge, Button, Group, Text } from "@mantine/core";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import type { DayStatus } from "#/lib/day-status";
import { skipDays, unskipDay } from "#/server/check-in.functions";

type DaySkipControlProps = {
  date: string;
  status: DayStatus;
};

/**
 * On a past day with nothing logged: "Skip this day". On a skipped day: a badge and
 * "Unskip". Renders nothing for days with data (logging anything un-skips a day anyway).
 */
export function DaySkipControl({ date, status }: DaySkipControlProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (status === "filled") return null;

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await router.invalidate();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Group gap="sm" wrap="nowrap">
      {status === "skipped" ? (
        <>
          <Badge variant="light" color="gray">
            Skipped
          </Badge>
          <Button
            variant="subtle"
            color="gray"
            size="xs"
            loading={busy}
            onClick={() => run(() => unskipDay({ data: { date } }))}
          >
            Unskip
          </Button>
        </>
      ) : (
        <Button
          variant="subtle"
          color="gray"
          size="xs"
          loading={busy}
          onClick={() =>
            run(() => skipDays({ data: { from: date, to: date } }))
          }
        >
          Skip this day
        </Button>
      )}
      {error && (
        <Text size="sm" c="red" role="alert">
          {error}
        </Text>
      )}
    </Group>
  );
}
