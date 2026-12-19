import { Alert, Button, Card, Chip, Group, Stack, Text } from "@mantine/core";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { reviewAnswers } from "#/lib/gym/logger";
import {
  GYM_SKIP_REASON_CHIPS,
  type GymSkipReason,
  skipReasonLabel,
} from "#/lib/zod-schemas/gym";
import { saveSkipReasons } from "#/server/gym.functions";

// D-Terra's review after "Finish workout" (T5): why each skipped exercise was skipped.
// Tap chips, one screen. "Done" saves the picks (carry over for any left unpicked);
// "Skip review" marks them all carry over. Either way, then the day page.

type SkipReviewProps = {
  sessionId: string;
  date: string;
  items: { id: string; name: string }[];
};

export function SkipReview({ sessionId, date, items }: SkipReviewProps) {
  const navigate = useNavigate();
  const [picked, setPicked] = useState<Partial<Record<string, GymSkipReason>>>(
    {},
  );
  const [saving, setSaving] = useState<"done" | "skip" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggle = (itemId: string, reason: GymSkipReason) =>
    setPicked((p) => ({
      ...p,
      [itemId]: p[itemId] === reason ? undefined : reason,
    }));

  async function save(mode: "done" | "skip") {
    setSaving(mode);
    setError(null);
    try {
      const reasons = reviewAnswers(
        items.map((i) => i.id),
        mode === "done" ? picked : {},
      );
      await saveSkipReasons({ data: { sessionId, reasons } });
      navigate({ to: "/gym/$date", params: { date } });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save that");
      setSaving(null);
    }
  }

  return (
    <Stack gap="md">
      <div>
        <Text fw={700} size="xl">
          Skipped today
        </Text>
        <Text size="sm" c="dimmed">
          What got in the way? Anything left blank carries over to next time.
        </Text>
      </div>

      {error && (
        <Alert
          color="red"
          variant="light"
          withCloseButton
          onClose={() => setError(null)}
        >
          {error}
        </Alert>
      )}

      {items.map((item) => (
        <Card key={item.id} withBorder padding="sm" radius="md">
          <Stack gap="sm">
            <Text fw={600}>{item.name}</Text>
            {/* One pick at most. Tapping the picked chip again clears it (blank = carry
                over), which Mantine's single-select Chip.Group can't do. */}
            <Group gap="xs" role="group" aria-label={`Why ${item.name}`}>
              {GYM_SKIP_REASON_CHIPS.map((r) => (
                <Chip
                  key={r}
                  size="md"
                  checked={picked[item.id] === r}
                  onChange={() => toggle(item.id, r)}
                >
                  {skipReasonLabel(r)}
                </Chip>
              ))}
            </Group>
          </Stack>
        </Card>
      ))}

      <Button
        size="xl"
        onClick={() => save("done")}
        loading={saving === "done"}
        disabled={saving !== null}
      >
        Done
      </Button>
      <Button
        variant="subtle"
        size="md"
        onClick={() => save("skip")}
        loading={saving === "skip"}
        disabled={saving !== null}
      >
        Skip review
      </Button>
    </Stack>
  );
}
