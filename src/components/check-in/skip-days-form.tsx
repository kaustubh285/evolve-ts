import { Button, Group, Stack, Text } from "@mantine/core";
import { DatePicker, type DatesRangeValue } from "@mantine/dates";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { addDays, formatIso } from "#/lib/dates";
import { datesBetween } from "#/lib/day-status";
import { skipDays } from "#/server/check-in.functions";

type SkipDaysFormProps = {
  today: string;
  onDone: () => void;
};

/** How far back the picker goes (the server accepts at most 62 days per call). */
const MAX_DAYS = 62;

/**
 * Pick a range of past days and mark them all skipped in one go. Days that already
 * have something logged are left as they are (the server checks).
 */
export function SkipDaysForm({ today, onDone }: SkipDaysFormProps) {
  const router = useRouter();
  const yesterday = addDays(today, -1);
  const [range, setRange] = useState<DatesRangeValue<string>>([null, null]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // One tap picks a single day; a second tap makes it a range.
  const [from, to] = range;
  const end = to ?? from;
  const count = from && end ? datesBetween(from, end).length : 0;

  async function handleSkip() {
    if (!from || !end) return;
    setSaving(true);
    setError(null);
    try {
      await skipDays({ data: { from, to: end } });
      await router.invalidate();
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't skip those days");
      setSaving(false);
    }
  }

  return (
    <Stack gap="md">
      <Text size="sm" c="dimmed">
        Days you pick that already have something logged stay as they are.
      </Text>
      <Group justify="center">
        <DatePicker
          type="range"
          allowSingleDateInRange
          value={range}
          onChange={setRange}
          maxDate={yesterday}
          minDate={addDays(yesterday, -(MAX_DAYS - 1))}
          defaultDate={yesterday}
        />
      </Group>
      {error && (
        <Text size="sm" c="red" role="alert">
          {error}
        </Text>
      )}
      <Group justify="space-between" wrap="nowrap">
        <Text size="sm" c="dimmed">
          {from && end
            ? from === end
              ? formatIso(from)
              : `${formatIso(from)} – ${formatIso(end)}`
            : "Pick a day or a range"}
        </Text>
        <Button onClick={handleSkip} disabled={count === 0} loading={saving}>
          {count > 1 ? `Skip ${count} days` : "Skip day"}
        </Button>
      </Group>
    </Stack>
  );
}
