import {
  ActionIcon,
  Button,
  Group,
  Paper,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { useClickOutside } from "@mantine/hooks";
import { useRouter } from "@tanstack/react-router";
import { BicepsFlexed, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useQuickEntry } from "#/components/quick-entry";
import type { meal as mealTable } from "#/db/schema";
import { timeInZone, zonedDateTime } from "#/lib/dates";
import { type MealSlot, mealSlotLabel } from "#/lib/zod-schemas/meal";
import { deleteMeal, restoreMeal, saveMeal } from "#/server/meal.functions";

export type MealRow = typeof mealTable.$inferSelect;

// Shown in the order a day happens (the DB enum order puts snack last).
const SLOT_ORDER: MealSlot[] = ["breakfast", "lunch", "snack", "dinner"];
// The protein score counts these three, like the old check-in flags did.
const PROTEIN_SLOTS: MealSlot[] = ["breakfast", "lunch", "dinner"];
const UNDO_MS = 6000;

type MealListProps = {
  date: string;
  meals: MealRow[];
  timeZone: string;
};

/**
 * The day's food, grouped by meal. Every row edits in place (tap it), the protein
 * icon toggles with one tap, delete has an undo. New food comes in through the
 * quick-entry spotlight, opened for this day.
 *
 * Lives inside the check-in <form> but never touches its values: each meal saves
 * on its own, so the check-in's whole-row save can't overwrite them.
 */
export function MealList({ date, meals, timeZone }: MealListProps) {
  const { open } = useQuickEntry();
  const [editingId, setEditingId] = useState<string | null>(null);
  // The last deleted meal, kept briefly so it can be undone.
  const [deleted, setDeleted] = useState<MealRow | null>(null);
  const router = useRouter();

  useEffect(() => {
    if (!deleted) return;
    const timer = setTimeout(() => setDeleted(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [deleted]);

  async function undo(m: MealRow) {
    setDeleted(null);
    await restoreMeal({ data: { id: m.id } });
    await router.invalidate();
  }

  const proteinScore = PROTEIN_SLOTS.filter((slot) =>
    meals.some((m) => m.slot === slot && m.hasProtein),
  ).length;

  return (
    <Stack gap="xs">
      <Group justify="space-between" wrap="nowrap">
        <Group gap={6} wrap="nowrap" c="dimmed">
          <BicepsFlexed size={16} aria-hidden />
          <Text size="sm">Protein {proteinScore}/3</Text>
        </Group>
        <Button
          size="xs"
          variant="light"
          leftSection={<Sparkles size={14} />}
          onClick={() => open(date)}
        >
          Log food
        </Button>
      </Group>

      {SLOT_ORDER.map((slot) => {
        const inSlot = meals.filter((m) => m.slot === slot);
        const undoHere = deleted?.slot === slot ? deleted : null;
        return (
          <Stack key={slot} gap={2}>
            <Text size="xs" fw={600} c="dimmed" tt="uppercase">
              {mealSlotLabel(slot)}
            </Text>
            {inSlot.length === 0 && !undoHere && (
              <Text size="sm" c="dimmed" px="xs" py={4}>
                nothing yet
              </Text>
            )}
            {inSlot.map((m) =>
              editingId === m.id ? (
                <MealEditor
                  key={m.id}
                  meal={m}
                  timeZone={timeZone}
                  // Only if still this one: clicking another row saves this one
                  // and opens that one — the late close mustn't shut the new editor.
                  onClose={() =>
                    setEditingId((id) => (id === m.id ? null : id))
                  }
                  onDeleted={() => {
                    setEditingId(null);
                    setDeleted(m);
                  }}
                />
              ) : (
                <MealLine
                  key={m.id}
                  meal={m}
                  timeZone={timeZone}
                  onEdit={() => setEditingId(m.id)}
                />
              ),
            )}
            {undoHere && (
              <Group gap="xs" px="xs" py={2} wrap="nowrap">
                <Text size="sm" c="dimmed" lineClamp={1}>
                  Deleted “{undoHere.description}”
                </Text>
                <Button
                  size="compact-xs"
                  variant="subtle"
                  onClick={() => undo(undoHere)}
                >
                  Undo
                </Button>
              </Group>
            )}
          </Stack>
        );
      })}
    </Stack>
  );
}

/** Everything saveMeal needs, from a row plus the changed fields. */
function toInput(m: MealRow, changes: Partial<MealRow> = {}) {
  const next = { ...m, ...changes };
  return {
    id: next.id,
    date: next.date,
    eatenAt: next.eatenAt,
    slot: next.slot,
    description: next.description,
    hasProtein: next.hasProtein,
  };
}

/** Read mode: time · what · protein toggle. Tap the text to edit. */
function MealLine({
  meal,
  timeZone,
  onEdit,
}: {
  meal: MealRow;
  timeZone: string;
  onEdit: () => void;
}) {
  const router = useRouter();
  // Optimistic: flip at once, the saved value catches up after the refresh.
  const [protein, setProtein] = useState(meal.hasProtein);
  useEffect(() => setProtein(meal.hasProtein), [meal.hasProtein]);

  async function toggleProtein() {
    const next = !protein;
    setProtein(next);
    try {
      await saveMeal({ data: toInput(meal, { hasProtein: next }) });
      await router.invalidate();
    } catch {
      setProtein(meal.hasProtein); // put it back if the save failed
    }
  }

  return (
    <Group gap="xs" wrap="nowrap">
      <UnstyledButton
        onClick={onEdit}
        flex={1}
        miw={0}
        px="xs"
        py={4}
        style={{ borderRadius: "var(--mantine-radius-sm)" }}
        aria-label={`Edit ${meal.description}`}
      >
        <Group gap="sm" wrap="nowrap" align="flex-start">
          <Text size="sm" c="dimmed" w={42} style={{ flexShrink: 0 }}>
            {meal.eatenAt ? timeInZone(meal.eatenAt, timeZone) : "–"}
          </Text>
          <Text size="sm" lineClamp={2}>
            {meal.description}
          </Text>
        </Group>
      </UnstyledButton>
      <ActionIcon
        variant={protein ? "light" : "subtle"}
        color={protein ? undefined : "gray"}
        onClick={toggleProtein}
        aria-pressed={!!protein}
        aria-label={protein ? "Has protein" : "No protein"}
      >
        <BicepsFlexed size={16} strokeWidth={protein ? 2.4 : 1.6} />
      </ActionIcon>
    </Group>
  );
}

/**
 * Edit mode, in place of the row. Saves when you leave it (Done, Enter, or a click
 * elsewhere); Esc throws the changes away.
 */
function MealEditor({
  meal,
  timeZone,
  onClose,
  onDeleted,
}: {
  meal: MealRow;
  timeZone: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const router = useRouter();
  const startTime = meal.eatenAt ? timeInZone(meal.eatenAt, timeZone) : "";
  const [time, setTime] = useState(startTime);
  const [description, setDescription] = useState(meal.description);
  const [slot, setSlot] = useState<MealSlot>(meal.slot);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const panel = useClickOutside(() => commit());

  useEffect(() => input.current?.focus(), []);

  async function commit() {
    if (busy.current) return;
    const text = description.trim();
    if (!text) {
      setError("What did you have? (or delete it)");
      return;
    }
    const unchanged =
      time === startTime && text === meal.description && slot === meal.slot;
    if (unchanged) return onClose();

    busy.current = true;
    try {
      await saveMeal({
        data: toInput(meal, {
          description: text,
          slot,
          // No time → stays untimed. The day stays this meal's day.
          eatenAt: time ? zonedDateTime(meal.date, time, timeZone) : null,
        }),
      });
      await router.invalidate();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      busy.current = false;
    }
  }

  async function remove() {
    busy.current = true; // no save-on-click-outside while deleting
    try {
      await deleteMeal({ data: { id: meal.id } });
      onDeleted();
      await router.invalidate();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't delete");
    } finally {
      busy.current = false;
    }
  }

  return (
    <Paper ref={panel} withBorder p="xs" radius="md">
      <Stack gap="xs">
        <Group gap="xs" wrap="nowrap" align="flex-start">
          <TextInput
            type="time"
            size="sm"
            w={110}
            value={time}
            onChange={(e) => setTime(e.currentTarget.value)}
            aria-label="Time"
          />
          <TextInput
            ref={input}
            size="sm"
            flex={1}
            value={description}
            onChange={(e) => setDescription(e.currentTarget.value)}
            aria-label="What you had"
            error={!!error}
            onKeyDown={(e) => {
              // Inside the check-in <form>: Enter must not submit it.
              if (e.key === "Enter") {
                e.preventDefault();
                commit();
              }
              if (e.key === "Escape") onClose();
            }}
          />
        </Group>
        <SegmentedControl
          size="xs"
          fullWidth
          value={slot}
          onChange={(v) => setSlot(v as MealSlot)}
          data={SLOT_ORDER.map((s) => ({ value: s, label: mealSlotLabel(s) }))}
        />
        {error && (
          <Text size="xs" c="red">
            {error}
          </Text>
        )}
        <Group justify="space-between">
          <Button
            size="compact-sm"
            variant="subtle"
            color="red"
            leftSection={<Trash2 size={14} />}
            onClick={remove}
          >
            Delete
          </Button>
          <Button size="compact-sm" onClick={commit}>
            Done
          </Button>
        </Group>
      </Stack>
    </Paper>
  );
}
