import {
  Alert,
  Badge,
  Button,
  Group,
  Modal,
  ScrollArea,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { Plus, Search } from "lucide-react";
import { useState } from "react";
import {
  GYM_TRACKING_TYPES,
  type GymTrackingType,
  trackingTypeLabel,
} from "#/lib/zod-schemas/gym";
import { createExercise } from "#/server/gym.functions";

export type PickerExercise = {
  id: string;
  name: string;
  trackingType: GymTrackingType;
  lastUsed: string | null;
};

/** Recently used first (newest date first), then never-used ones A to Z. */
export function pickerOrder(exercises: PickerExercise[]) {
  return [...exercises].sort((a, b) => {
    if (a.lastUsed && b.lastUsed && a.lastUsed !== b.lastUsed)
      return a.lastUsed < b.lastUsed ? 1 : -1;
    if (!!a.lastUsed !== !!b.lastUsed) return a.lastUsed ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

type ExercisePickerProps = {
  opened: boolean;
  title: string;
  exercises: PickerExercise[];
  /** Left out of the list (e.g. the busy exercise being swapped). */
  excludeId?: string;
  onClose: () => void;
  /** Called with the chosen (or just created) exercise. */
  onPick: (exerciseId: string) => void;
  /** A new exercise was made (before onPick), so the caller can add it to its list. */
  onCreated?: (exercise: PickerExercise) => void;
};

/**
 * D-Terra's exercise picker, for Swap and Add: the library, recently used first, with
 * search. "New exercise" makes one on the spot from a name and a tracking type; its
 * details get filled in later (T5).
 */
export function ExercisePicker({
  opened,
  title,
  exercises,
  excludeId,
  onClose,
  onPick,
  onCreated,
}: ExercisePickerProps) {
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [trackingType, setTrackingType] =
    useState<GymTrackingType>("weight_reps");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const shown = pickerOrder(exercises).filter(
    (e) => e.id !== excludeId && (!q || e.name.toLowerCase().includes(q)),
  );

  function close() {
    setQuery("");
    setCreating(false);
    setError(null);
    onClose();
  }

  function pick(id: string) {
    onPick(id);
    close();
  }

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const ex = await createExercise({
        data: { id: crypto.randomUUID(), name: query, trackingType },
      });
      onCreated?.({ ...ex, lastUsed: null });
      pick(ex.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create it");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal opened={opened} onClose={close} title={title} size="md">
      <Stack gap="sm">
        <TextInput
          placeholder="Search or name a new exercise"
          leftSection={<Search size={16} />}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          aria-label="Search exercises"
          size="md"
        />

        {creating ? (
          <Stack gap="sm">
            <Text fw={600}>New exercise: {query.trim() || "…"}</Text>
            <SegmentedControl
              fullWidth
              orientation="vertical"
              value={trackingType}
              onChange={(v) => setTrackingType(v as GymTrackingType)}
              data={GYM_TRACKING_TYPES.map((t) => ({
                value: t,
                label: trackingTypeLabel(t),
              }))}
            />
            {error && (
              <Alert color="red" variant="light">
                {error}
              </Alert>
            )}
            <Group grow>
              <Button variant="default" onClick={() => setCreating(false)}>
                Back
              </Button>
              <Button onClick={create} loading={busy} disabled={!query.trim()}>
                Create
              </Button>
            </Group>
          </Stack>
        ) : (
          <>
            <ScrollArea.Autosize mah="55vh">
              <Stack gap={4}>
                {shown.map((e) => (
                  <UnstyledButton
                    key={e.id}
                    onClick={() => pick(e.id)}
                    p="sm"
                    style={{
                      borderRadius: "var(--mantine-radius-md)",
                      border: "1px solid var(--mantine-color-default-border)",
                    }}
                  >
                    <Group justify="space-between" wrap="nowrap">
                      <Text fw={500} lineClamp={1}>
                        {e.name}
                      </Text>
                      <Badge
                        variant="light"
                        size="sm"
                        style={{ flexShrink: 0 }}
                      >
                        {trackingTypeLabel(e.trackingType)}
                      </Badge>
                    </Group>
                  </UnstyledButton>
                ))}
                {shown.length === 0 && (
                  <Text size="sm" c="dimmed">
                    No exercise matches "{query.trim()}".
                  </Text>
                )}
              </Stack>
            </ScrollArea.Autosize>
            <Button
              variant="light"
              leftSection={<Plus size={16} />}
              onClick={() => setCreating(true)}
              size="md"
            >
              New exercise{q ? `: ${query.trim()}` : ""}
            </Button>
          </>
        )}
      </Stack>
    </Modal>
  );
}
