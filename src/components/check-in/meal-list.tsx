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
import { BicepsFlexed, Plus, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useQuickEntry } from "#/components/quick-entry";
import type { meal as mealTable } from "#/db/schema";
import { timeInZone, todayIso, zonedDateTime } from "#/lib/dates";
import { proteinScore } from "#/lib/insights";
import { type MealSlot, mealSlotLabel } from "#/lib/zod-schemas/meal";
import { deleteMeal, restoreMeal, saveMeal } from "#/server/meal.functions";

export type MealRow = typeof mealTable.$inferSelect;
/** What the editor works on: a saved meal, or a new one (no id) not saved yet. */
type MealDraft = Pick<
  MealRow,
  "date" | "eatenAt" | "slot" | "description" | "hasProtein"
> & { id?: string };

// Shown in the order a day happens (the DB enum order puts snack last).
const SLOT_ORDER: MealSlot[] = ["breakfast", "lunch", "snack", "dinner"];
const UNDO_MS = 6000;

type MealListProps = {
  date: string;
  meals: MealRow[];
  timeZone: string;
};

/**
 * The day's food, grouped by meal. Every row edits in place (tap it), the protein
 * icon toggles with one tap, delete has an undo. New food comes in through the
 * quick-entry spotlight (opened for this day), or by hand with a slot's "+",
 * which opens the same editor empty — no AI call.
 *
 * Lives inside the check-in <form> but never touches its values: each meal saves
 * on its own, so the check-in's whole-row save can't overwrite them.
 */
export function MealList({ date, meals, timeZone }: MealListProps) {
  const { open } = useQuickEntry();
  const [editingId, setEditingId] = useState<string | null>(null);
  // Slot with an empty "new meal" editor open (added by hand, no AI).
  const [adding, setAdding] = useState<MealSlot | null>(null);
  // The last deleted meal, kept briefly so it can be undone.
  const [deleted, setDeleted] = useState<MealRow | null>(null);
  // A save that failed after its editor had already closed (see MealEditor's commit).
  const [lostSave, setLostSave] = useState<string | null>(null);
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

  return (
    <Stack gap="xs">
      <Group justify="space-between" wrap="nowrap">
        <Group gap={6} wrap="nowrap" c="dimmed">
          <BicepsFlexed size={16} aria-hidden />
          <Text size="sm">Protein {proteinScore(meals)}/3</Text>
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

      {lostSave && (
        <Group gap="xs" wrap="nowrap" role="alert">
          <Text size="sm" c="red" flex={1}>
            {lostSave}
          </Text>
          <Button
            size="compact-xs"
            variant="subtle"
            onClick={() => setLostSave(null)}
          >
            Dismiss
          </Button>
        </Group>
      )}

      {SLOT_ORDER.map((slot) => {
        const inSlot = meals.filter((m) => m.slot === slot);
        const undoHere = deleted?.slot === slot ? deleted : null;
        return (
          <Stack key={slot} gap={2}>
            <Group gap={4}>
              <Text size="xs" fw={600} c="dimmed" tt="uppercase">
                {mealSlotLabel(slot)}
              </Text>
              <ActionIcon
                size="xs"
                variant="subtle"
                color="gray"
                onClick={() => {
                  setEditingId(null);
                  setAdding(slot);
                }}
                aria-label={`Add to ${mealSlotLabel(slot)}`}
              >
                <Plus size={12} />
              </ActionIcon>
            </Group>
            {inSlot.length === 0 && !undoHere && adding !== slot && (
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
                  onLostSave={setLostSave}
                />
              ) : (
                <MealLine
                  key={m.id}
                  meal={m}
                  timeZone={timeZone}
                  onEdit={() => {
                    setAdding(null);
                    setEditingId(m.id);
                  }}
                />
              ),
            )}
            {adding === slot && (
              <MealEditor
                meal={{
                  date,
                  slot,
                  description: "",
                  // Logging today → probably just now. Another day → leave it blank.
                  eatenAt: date === todayIso(timeZone) ? new Date() : null,
                  hasProtein: null,
                }}
                timeZone={timeZone}
                onClose={() => setAdding((s) => (s === slot ? null : s))}
                onDeleted={() => setAdding(null)}
                onLostSave={setLostSave}
              />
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

/** Everything saveMeal needs, from a meal plus the changed fields. No id → creates. */
function toInput(m: MealDraft, changes: Partial<MealDraft> = {}) {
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
 * Edit mode, in place of the row — also used empty to add a meal by hand.
 * Saves when you leave it (Done, Enter, or a click elsewhere); Esc throws the
 * changes away. A new meal left empty is simply dropped.
 */
function MealEditor({
  meal,
  timeZone,
  onClose,
  onDeleted,
  onLostSave,
}: {
  meal: MealDraft;
  timeZone: string;
  onClose: () => void;
  onDeleted: () => void;
  /** A save failed after this editor was gone: the list shows it instead. */
  onLostSave: (message: string) => void;
}) {
  const router = useRouter();
  const isNew = !meal.id;
  const startTime = meal.eatenAt ? timeInZone(meal.eatenAt, timeZone) : "";
  const [time, setTime] = useState(startTime);
  const [description, setDescription] = useState(meal.description);
  const [slot, setSlot] = useState<MealSlot>(meal.slot);
  const [protein, setProtein] = useState(meal.hasProtein);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const panel = useClickOutside(() => commit());
  // A click elsewhere saves AND (on another row or "+") replaces this editor, so a
  // save can fail after it's gone. Its error then has to show somewhere else.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true; // again after StrictMode's test unmount
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => input.current?.focus(), []);

  async function commit() {
    if (busy.current) return;
    const text = description.trim();
    if (!text) {
      if (isNew) return onClose(); // nothing typed → nothing to add
      setError("What did you have? (or delete it)");
      return;
    }
    const unchanged =
      !isNew &&
      time === startTime &&
      text === meal.description &&
      slot === meal.slot &&
      protein === meal.hasProtein;
    if (unchanged) return onClose();

    busy.current = true;
    try {
      await saveMeal({
        data: toInput(meal, {
          description: text,
          slot,
          hasProtein: protein,
          // No time → stays untimed. The day stays this meal's day.
          eatenAt: time ? zonedDateTime(meal.date, time, timeZone) : null,
        }),
      });
      await router.invalidate();
      onClose();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Couldn't save";
      if (mounted.current) setError(message);
      else onLostSave(`Couldn't save “${text}”: ${message}`);
    } finally {
      busy.current = false;
    }
  }

  async function remove() {
    if (!meal.id) return onClose(); // a new meal: just discard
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

  // Inside the check-in <form>: Enter must not submit it.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commit();
    }
    if (e.key === "Escape") onClose();
  };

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
            onKeyDown={onKeyDown}
            aria-label="Time"
          />
          <TextInput
            ref={input}
            size="sm"
            flex={1}
            value={description}
            onChange={(e) => setDescription(e.currentTarget.value)}
            placeholder="What did you have?"
            aria-label="What you had"
            error={!!error}
            onKeyDown={onKeyDown}
          />
          <ActionIcon
            mt={4}
            variant={protein ? "light" : "subtle"}
            color={protein ? undefined : "gray"}
            onClick={() => setProtein((p) => !p)}
            aria-pressed={!!protein}
            aria-label={protein ? "Has protein" : "No protein"}
          >
            <BicepsFlexed size={16} strokeWidth={protein ? 2.4 : 1.6} />
          </ActionIcon>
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
            leftSection={isNew ? undefined : <Trash2 size={14} />}
            onClick={remove}
          >
            {isNew ? "Cancel" : "Delete"}
          </Button>
          <Button size="compact-sm" onClick={commit}>
            Done
          </Button>
        </Group>
      </Stack>
    </Paper>
  );
}
