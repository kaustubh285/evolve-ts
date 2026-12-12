import {
  Button,
  Group,
  Paper,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { useClickOutside } from "@mantine/hooks";
import { useRouter } from "@tanstack/react-router";
import { Plus, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useQuickEntry } from "#/components/quick-entry";
import type { medication as medicationTable } from "#/db/schema";
import { timeInZone, todayIso, zonedDateTime } from "#/lib/dates";
import {
  deleteMedication,
  restoreMedication,
  saveMedication,
} from "#/server/medication.functions";

export type MedicationRow = typeof medicationTable.$inferSelect;
/** What the editor works on: a saved dose, or a new one (no id) not saved yet. */
type MedicationDraft = Pick<
  MedicationRow,
  "date" | "takenAt" | "name" | "dose" | "notes"
> & { id?: string };

const UNDO_MS = 6000;

type MedicationListProps = {
  date: string;
  medications: MedicationRow[];
  timeZone: string;
};

/**
 * The day's medications, in time order. Same behaviour as the meal list: tap a row
 * to edit it in place, delete has an undo. New ones come in through the spotlight,
 * or by hand with "Add" (the same editor, empty — no AI call).
 * Saves on its own — never through the check-in form.
 */
export function MedicationList({
  date,
  medications,
  timeZone,
}: MedicationListProps) {
  const { open } = useQuickEntry();
  const [editingId, setEditingId] = useState<string | null>(null);
  // An empty "new dose" editor is open (added by hand, no AI).
  const [adding, setAdding] = useState(false);
  // The last deleted dose, kept briefly so it can be undone.
  const [deleted, setDeleted] = useState<MedicationRow | null>(null);
  // A save that failed after its editor had already closed (see MealList).
  const [lostSave, setLostSave] = useState<string | null>(null);
  const router = useRouter();

  useEffect(() => {
    if (!deleted) return;
    const timer = setTimeout(() => setDeleted(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [deleted]);

  async function undo(m: MedicationRow) {
    setDeleted(null);
    await restoreMedication({ data: { id: m.id } });
    await router.invalidate();
  }

  return (
    <Stack gap="xs">
      <Group justify="flex-end" gap="xs">
        <Button
          size="xs"
          variant="subtle"
          leftSection={<Plus size={14} />}
          onClick={() => {
            setEditingId(null);
            setAdding(true);
          }}
        >
          Add
        </Button>
        <Button
          size="xs"
          variant="light"
          leftSection={<Sparkles size={14} />}
          onClick={() => open(date)}
        >
          Log medication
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

      {medications.length === 0 && !deleted && !adding && (
        <Text size="sm" c="dimmed" px="xs" py={4}>
          nothing taken
        </Text>
      )}
      <Stack gap={2}>
        {medications.map((m) =>
          editingId === m.id ? (
            <MedicationEditor
              key={m.id}
              medication={m}
              timeZone={timeZone}
              // Only if still this one (see MealList).
              onClose={() => setEditingId((id) => (id === m.id ? null : id))}
              onDeleted={() => {
                setEditingId(null);
                setDeleted(m);
              }}
              onLostSave={setLostSave}
            />
          ) : (
            <UnstyledButton
              key={m.id}
              onClick={() => {
                setAdding(false);
                setEditingId(m.id);
              }}
              px="xs"
              py={4}
              style={{ borderRadius: "var(--mantine-radius-sm)" }}
              aria-label={`Edit ${m.name}`}
            >
              <Group gap="sm" wrap="nowrap" align="flex-start">
                <Text size="sm" c="dimmed" w={42} style={{ flexShrink: 0 }}>
                  {m.takenAt ? timeInZone(m.takenAt, timeZone) : "–"}
                </Text>
                <Text size="sm" lineClamp={2}>
                  {m.name}
                  {m.dose && (
                    <Text span size="sm" c="dimmed">
                      {" "}
                      {m.dose}
                    </Text>
                  )}
                </Text>
              </Group>
            </UnstyledButton>
          ),
        )}
        {adding && (
          <MedicationEditor
            medication={{
              date,
              name: "",
              dose: null,
              notes: null,
              // Logging today → probably just now. Another day → leave it blank.
              takenAt: date === todayIso(timeZone) ? new Date() : null,
            }}
            timeZone={timeZone}
            onClose={() => setAdding(false)}
            onDeleted={() => setAdding(false)}
            onLostSave={setLostSave}
          />
        )}
        {deleted && (
          <Group gap="xs" px="xs" py={2} wrap="nowrap">
            <Text size="sm" c="dimmed" lineClamp={1}>
              Deleted “{deleted.name}”
            </Text>
            <Button
              size="compact-xs"
              variant="subtle"
              onClick={() => undo(deleted)}
            >
              Undo
            </Button>
          </Group>
        )}
      </Stack>
    </Stack>
  );
}

/**
 * Edit mode, in place of the row — also used empty to add a dose by hand.
 * Saves on Done / Enter / click elsewhere; Esc discards. A new one left empty is dropped.
 */
function MedicationEditor({
  medication,
  timeZone,
  onClose,
  onDeleted,
  onLostSave,
}: {
  medication: MedicationDraft;
  timeZone: string;
  onClose: () => void;
  onDeleted: () => void;
  /** A save failed after this editor was gone: the list shows it instead. */
  onLostSave: (message: string) => void;
}) {
  const router = useRouter();
  const m = medication;
  const isNew = !m.id;
  const startTime = m.takenAt ? timeInZone(m.takenAt, timeZone) : "";
  const [time, setTime] = useState(startTime);
  const [name, setName] = useState(m.name);
  const [dose, setDose] = useState(m.dose ?? "");
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const panel = useClickOutside(() => commit());
  // See MealEditor: a save can fail after this editor is gone.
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
    if (!name.trim()) {
      if (isNew) return onClose(); // nothing typed → nothing to add
      setError("Which medication? (or delete it)");
      return;
    }
    const unchanged =
      !isNew &&
      time === startTime &&
      name.trim() === m.name &&
      dose.trim() === (m.dose ?? "");
    if (unchanged) return onClose();

    busy.current = true;
    try {
      await saveMedication({
        data: {
          id: m.id,
          date: m.date,
          // No time → stays untimed. The day stays this dose's day.
          takenAt: time ? zonedDateTime(m.date, time, timeZone) : null,
          name,
          dose,
          notes: m.notes,
        },
      });
      await router.invalidate();
      onClose();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Couldn't save";
      if (mounted.current) setError(message);
      else onLostSave(`Couldn't save “${name.trim()}”: ${message}`);
    } finally {
      busy.current = false;
    }
  }

  async function remove() {
    if (!m.id) return onClose(); // a new one: just discard
    busy.current = true; // no save-on-click-outside while deleting
    try {
      await deleteMedication({ data: { id: m.id } });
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
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
            onKeyDown={onKeyDown}
            placeholder="Medication"
            aria-label="Medication"
            error={!!error}
          />
          <TextInput
            size="sm"
            w={90}
            value={dose}
            onChange={(e) => setDose(e.currentTarget.value)}
            onKeyDown={onKeyDown}
            placeholder="Dose"
            aria-label="Dose"
          />
        </Group>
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
