import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Card,
  Group,
  NumberInput,
  Stack,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeftRight,
  Check,
  Minus,
  Play,
  Plus,
  SkipForward,
  Undo2,
} from "lucide-react";
import { useRef, useState } from "react";
import { ExerciseImages } from "#/components/gym/exercise-images";
import {
  ExercisePicker,
  type PickerExercise,
} from "#/components/gym/exercise-picker";
import type { SessionWithItems } from "#/components/gym/session-compact";
import { formatIso } from "#/lib/dates";
import {
  acceptTarget,
  canComplete,
  formatSet,
  inputsToValues,
  isActive,
  type LastTime,
  MEASURES,
  type SetInputs,
  type SetValues,
  type Target,
  valuesToInputs,
} from "#/lib/gym/logger";
import { type GymTrackingType, skipReasonLabel } from "#/lib/zod-schemas/gym";
import {
  addItem,
  addSet,
  beginSession,
  deleteSession,
  getSession,
  removeSet,
  saveSet,
  skipItem,
  submitSession,
  updateSession,
} from "#/server/gym.functions";

// D-Terra's logger (T2). Online first: every tap updates the screen at once, then sends
// one small call. Calls go out one at a time, in order (the same order T4's offline queue
// will keep). If one fails, the screen reloads from the server and shows the error.

type Item = SessionWithItems["items"][number];
type GymSetRow = Item["sets"][number];

const targetOf = (s: GymSetRow): Target => ({
  weightKg: s.targetWeightKg,
  reps: s.targetReps,
  distanceM: s.targetDistanceM,
  durationSec: s.targetDurationSec,
});

const actualsOf = (s: GymSetRow): SetValues => ({
  weightKg: s.weightKg,
  reps: s.reps,
  distanceM: s.distanceM,
  durationSec: s.durationSec,
  rpe: s.rpe,
});

type SessionLoggerProps = {
  session: SessionWithItems;
  lastTime: Record<string, LastTime>;
  exercises: PickerExercise[];
};

type PickerState =
  | null
  | { mode: "add" }
  | { mode: "swap"; itemId: string; exerciseId: string; name: string };

export function SessionLogger(props: SessionLoggerProps) {
  const navigate = useNavigate();
  const [session, setSession] = useState(props.session);
  const [lastTime, setLastTime] = useState(props.lastTime);
  const [exercises, setExercises] = useState(props.exercises);
  // What's typed in the boxes of sets that aren't checked yet, by set id.
  const [typed, setTyped] = useState<Record<string, SetInputs>>({});
  const [error, setError] = useState<string | null>(null);
  const [picker, setPicker] = useState<PickerState>(null);
  const [pending, setPending] = useState(0);
  const [finishing, setFinishing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // ── The call queue ─────────────────────────────────────────────────────────
  const queue = useRef<Promise<void>>(Promise.resolve());
  const inFlight = useRef(0);
  const needsReload = useRef(false);

  async function reload() {
    const fresh = await getSession({ data: { id: session.id } });
    // Something was queued meanwhile: its change is on screen but not in `fresh` yet.
    if (inFlight.current > 0) {
      needsReload.current = true;
      return;
    }
    setSession(fresh.session);
    setLastTime(fresh.lastTime);
  }

  /** Queue one call. `reload`: fetch the session once the queue is empty (new rows made on the server). */
  function send(call: () => Promise<unknown>, opts: { reload?: boolean } = {}) {
    inFlight.current++;
    setPending((n) => n + 1);
    if (opts.reload) needsReload.current = true;
    queue.current = queue.current
      .then(call)
      .then(
        () => undefined,
        (e: unknown) => {
          setError(e instanceof Error ? e.message : "Couldn't save that");
          needsReload.current = true;
        },
      )
      .then(async () => {
        inFlight.current--;
        setPending((n) => n - 1);
        if (inFlight.current === 0 && needsReload.current) {
          needsReload.current = false;
          await reload().catch(() => setError("Couldn't reload the session"));
        }
      });
  }

  /** Waits until every queued call is done. */
  const drain = () => queue.current;

  // ── Local updates ──────────────────────────────────────────────────────────
  const editItem = (itemId: string, fn: (i: Item) => Item) =>
    setSession((s) => ({
      ...s,
      items: s.items.map((i) => (i.id === itemId ? fn(i) : i)),
    }));

  const editSet = (
    itemId: string,
    setId: string,
    fn: (s: GymSetRow) => GymSetRow,
  ) =>
    editItem(itemId, (i) => ({
      ...i,
      sets: i.sets.map((s) => (s.id === setId ? fn(s) : s)),
    }));

  // ── Actions ────────────────────────────────────────────────────────────────
  function toggleSet(item: Item, set: GymSetRow) {
    const type = item.exercise.trackingType;
    if (set.completedAt) {
      // Uncheck: the boxes become editable again, holding what was saved.
      const values = actualsOf(set);
      setTyped((t) => ({ ...t, [set.id]: valuesToInputs(values) }));
      editSet(item.id, set.id, (s) => ({ ...s, completedAt: null }));
      send(() =>
        saveSet({ data: { id: set.id, itemId: item.id, values, done: false } }),
      );
      return;
    }
    const values = acceptTarget(
      type,
      inputsToValues(typed[set.id] ?? {}),
      targetOf(set),
    );
    editSet(item.id, set.id, (s) => ({
      ...s,
      ...values,
      completedAt: new Date(),
    }));
    if (session.status === "draft")
      setSession((s) => ({
        ...s,
        status: "in_progress",
        startedAt: new Date(),
      }));
    setTyped(({ [set.id]: _done, ...rest }) => rest);
    send(() =>
      saveSet({ data: { id: set.id, itemId: item.id, values, done: true } }),
    );
  }

  function begin() {
    setSession((s) => ({ ...s, status: "in_progress", startedAt: new Date() }));
    send(() => beginSession({ data: { id: session.id } }));
  }

  function setSkipped(item: Item, skipped: boolean) {
    editItem(item.id, (i) => ({
      ...i,
      status: skipped ? "skipped" : "planned",
    }));
    send(() => skipItem({ data: { itemId: item.id, skipped } }));
  }

  function addOneSet(item: Item) {
    const id = crypto.randomUUID();
    const last = item.sets.at(-1);
    // Same rule as the server: aim at what the last set did, or at its target.
    const t = last?.completedAt
      ? actualsOf(last)
      : last
        ? targetOf(last)
        : null;
    const now = new Date();
    editItem(item.id, (i) => ({
      ...i,
      sets: [
        ...i.sets,
        {
          id,
          itemId: item.id,
          position: (last?.position ?? -1) + 1,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          targetWeightKg: t?.weightKg ?? null,
          targetReps: t?.reps ?? null,
          targetDistanceM: t?.distanceM ?? null,
          targetDurationSec: t?.durationSec ?? null,
          weightKg: null,
          reps: null,
          distanceM: null,
          durationSec: null,
          rpe: null,
          completedAt: null,
        },
      ],
    }));
    send(() => addSet({ data: { id, itemId: item.id } }));
  }

  function removeLastOpenSet(item: Item) {
    const open = item.sets.filter((s) => !s.completedAt).at(-1);
    if (!open) return;
    editItem(item.id, (i) => ({
      ...i,
      sets: i.sets.filter((s) => s.id !== open.id),
    }));
    send(() => removeSet({ data: { id: open.id } }));
  }

  function picked(exerciseId: string) {
    const id = crypto.randomUUID();
    if (picker?.mode === "swap") {
      const replacesItemId = picker.itemId;
      editItem(replacesItemId, (i) => ({ ...i, status: "swapped" }));
      send(
        () =>
          addItem({
            data: { id, sessionId: session.id, exerciseId, replacesItemId },
          }),
        { reload: true },
      );
    } else {
      send(
        () =>
          addItem({
            data: {
              id,
              sessionId: session.id,
              exerciseId,
              replacesItemId: null,
            },
          }),
        { reload: true },
      );
    }
  }

  function saveField(field: "title" | "notes", value: string) {
    const v = value.trim() || null;
    if (v === (session[field] ?? null)) return;
    setSession((s) => ({ ...s, [field]: v }));
    send(() => updateSession({ data: { id: session.id, [field]: v } }));
  }

  async function finish() {
    setFinishing(true);
    try {
      await drain();
      const { needsReason } = await submitSession({ data: { id: session.id } });
      // Skipped exercises with no reason yet: ask why (T5) before the day page.
      if (needsReason.length)
        navigate({ to: "/gym/session/$id/review", params: { id: session.id } });
      else navigate({ to: "/gym/$date", params: { date: session.date } });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't finish the session");
      setFinishing(false);
    }
  }

  async function remove() {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    try {
      await drain();
      await deleteSession({ data: { id: session.id } });
      navigate({ to: "/gym/$date", params: { date: session.date } });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't delete the session");
      setConfirmDelete(false);
    }
  }

  const submitted = session.status === "submitted";

  return (
    <Stack gap="md">
      <div>
        <TextInput
          key={`title-${session.title ?? ""}`}
          defaultValue={session.title ?? ""}
          placeholder="Workout"
          aria-label="Session title"
          size="lg"
          variant="unstyled"
          styles={{ input: { fontWeight: 700, fontSize: "1.5rem" } }}
          onBlur={(e) => saveField("title", e.currentTarget.value)}
        />
        <Group gap="xs">
          <Text size="sm" c="dimmed">
            {formatIso(session.date)}
          </Text>
          <Badge variant="light" size="sm">
            {session.status === "draft"
              ? "Not started"
              : session.status === "in_progress"
                ? "In progress"
                : "Finished"}
          </Badge>
          {pending > 0 && (
            <Text size="xs" c="dimmed">
              Saving…
            </Text>
          )}
        </Group>
      </div>

      {session.coachNote && (
        <Alert variant="light" color="gray" title="Coach's reasoning">
          <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
            {session.coachNote}
          </Text>
        </Alert>
      )}

      {session.status === "draft" && (
        <Button size="xl" leftSection={<Play size={20} />} onClick={begin}>
          Start workout
        </Button>
      )}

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

      {session.items.length === 0 && (
        <Text c="dimmed">No exercises yet. Add the first one below.</Text>
      )}

      {session.items.map((item) => (
        <ItemCard
          key={item.id}
          item={item}
          replacedBy={session.items.find((i) => i.replacesItemId === item.id)}
          last={lastTime[item.exerciseId]}
          typed={typed}
          onType={(setId, inputs) =>
            setTyped((t) => ({ ...t, [setId]: inputs }))
          }
          onToggle={(set) => toggleSet(item, set)}
          onSkip={(skipped) => setSkipped(item, skipped)}
          onSwap={() =>
            setPicker({
              mode: "swap",
              itemId: item.id,
              exerciseId: item.exerciseId,
              name: item.exercise.name,
            })
          }
          onAddSet={() => addOneSet(item)}
          onRemoveSet={() => removeLastOpenSet(item)}
        />
      ))}

      <Button
        variant="light"
        size="lg"
        leftSection={<Plus size={20} />}
        onClick={() => setPicker({ mode: "add" })}
      >
        Add exercise
      </Button>

      <Textarea
        key={`notes-${session.notes ?? ""}`}
        label="Notes"
        defaultValue={session.notes ?? ""}
        autosize
        minRows={2}
        onBlur={(e) => saveField("notes", e.currentTarget.value)}
      />

      <Button size="xl" onClick={finish} loading={finishing}>
        {submitted ? "Done editing" : "Finish workout"}
      </Button>

      <Button
        variant="subtle"
        color="red"
        onClick={remove}
        onBlur={() => setConfirmDelete(false)}
      >
        {confirmDelete ? "Tap again to delete this session" : "Delete session"}
      </Button>

      <ExercisePicker
        opened={picker !== null}
        title={picker?.mode === "swap" ? `Swap ${picker.name}` : "Add exercise"}
        exercises={exercises}
        excludeId={picker?.mode === "swap" ? picker.exerciseId : undefined}
        onClose={() => setPicker(null)}
        onPick={picked}
        onCreated={(ex) => setExercises((list) => [...list, ex])}
      />
    </Stack>
  );
}

// ── One exercise ─────────────────────────────────────────────────────────────

type ItemCardProps = {
  item: Item;
  replacedBy: Item | undefined;
  last: LastTime | undefined;
  typed: Record<string, SetInputs>;
  onType: (setId: string, inputs: SetInputs) => void;
  onToggle: (set: GymSetRow) => void;
  onSkip: (skipped: boolean) => void;
  onSwap: () => void;
  onAddSet: () => void;
  onRemoveSet: () => void;
};

function ItemCard({
  item,
  replacedBy,
  last,
  typed,
  onType,
  onToggle,
  onSkip,
  onSwap,
  onAddSet,
  onRemoveSet,
}: ItemCardProps) {
  const type = item.exercise.trackingType;

  if (!isActive(item.status)) {
    return (
      <Card withBorder padding="sm" radius="md" style={{ opacity: 0.6 }}>
        <Group justify="space-between" wrap="nowrap">
          <div>
            <Text fw={600} td="line-through" lineClamp={1}>
              {item.exercise.name}
            </Text>
            <Text size="sm" c="dimmed">
              {item.status === "skipped"
                ? `Skipped${item.skipReason ? ` · ${skipReasonLabel(item.skipReason)}` : ""}`
                : `Swapped${replacedBy ? ` for ${replacedBy.exercise.name}` : ""}`}
            </Text>
          </div>
          {item.status === "skipped" && (
            <Button
              variant="default"
              size="md"
              leftSection={<Undo2 size={16} />}
              onClick={() => onSkip(false)}
            >
              Undo
            </Button>
          )}
        </Group>
      </Card>
    );
  }

  const hasOpenSet = item.sets.some((s) => !s.completedAt);

  return (
    <Card withBorder padding="sm" radius="md">
      <Stack gap="sm">
        <Group justify="space-between" wrap="nowrap" align="flex-start">
          <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
            <div
              style={{
                width: 48,
                flexShrink: 0,
                borderRadius: 6,
                overflow: "hidden",
              }}
            >
              <ExerciseImages
                name={item.exercise.name}
                images={item.exercise.images}
                animate={false}
                h={48}
              />
            </div>
            <div style={{ minWidth: 0 }}>
              <Text fw={600} lineClamp={2}>
                {item.exercise.name}
              </Text>
              {item.status === "added" && (
                <Text size="xs" c="dimmed">
                  Added
                </Text>
              )}
            </div>
          </Group>
          <Group gap={6} wrap="nowrap">
            <ActionIcon
              variant="default"
              size={44}
              onClick={onSwap}
              aria-label={`Swap ${item.exercise.name}`}
            >
              <ArrowLeftRight size={20} />
            </ActionIcon>
            <ActionIcon
              variant="default"
              size={44}
              onClick={() => onSkip(true)}
              aria-label={`Skip ${item.exercise.name}`}
            >
              <SkipForward size={20} />
            </ActionIcon>
          </Group>
        </Group>

        {item.coachNote && (
          <Text size="sm" c="dimmed">
            Coach: {item.coachNote}
          </Text>
        )}

        <SetHeader type={type} />
        {item.sets.map((set, index) => (
          <SetRow
            key={set.id}
            index={index}
            type={type}
            set={set}
            inputs={
              set.completedAt
                ? valuesToInputs(actualsOf(set))
                : (typed[set.id] ?? {})
            }
            lastLine={
              last?.sets[index]
                ? `Last time: ${formatSet(type, last.sets[index])}`
                : null
            }
            onChange={(inputs) => onType(set.id, inputs)}
            onToggle={() => onToggle(set)}
          />
        ))}

        <Group grow>
          <Button
            variant="default"
            size="md"
            leftSection={<Plus size={16} />}
            onClick={onAddSet}
          >
            Set
          </Button>
          <Button
            variant="default"
            size="md"
            leftSection={<Minus size={16} />}
            onClick={onRemoveSet}
            disabled={!hasOpenSet}
          >
            Set
          </Button>
        </Group>
      </Stack>
    </Card>
  );
}

// ── One set ──────────────────────────────────────────────────────────────────

type Box = {
  key: keyof SetInputs;
  label: string;
  decimals: boolean;
  negative?: boolean;
};

/** The boxes of each tracking type, then RPE. */
function boxesFor(type: GymTrackingType): Box[] {
  const boxes: Box[] = [];
  for (const m of MEASURES[type]) {
    if (m === "weightKg")
      boxes.push({
        key: "weightKg",
        label: "kg",
        decimals: true,
        negative: true,
      });
    if (m === "reps")
      boxes.push({ key: "reps", label: "reps", decimals: false });
    if (m === "distanceM")
      boxes.push({ key: "km", label: "km", decimals: true });
    if (m === "durationSec") {
      boxes.push({ key: "min", label: "min", decimals: false });
      boxes.push({ key: "sec", label: "sec", decimals: false });
    }
  }
  boxes.push({ key: "rpe", label: "RPE", decimals: false });
  return boxes;
}

const columns = (type: GymTrackingType) =>
  `28px repeat(${boxesFor(type).length}, minmax(0, 1fr)) 48px`;

function SetHeader({ type }: { type: GymTrackingType }) {
  return (
    <div
      style={{ display: "grid", gridTemplateColumns: columns(type), gap: 6 }}
    >
      <Text size="xs" c="dimmed">
        Set
      </Text>
      {boxesFor(type).map((b) => (
        <Text key={b.key} size="xs" c="dimmed" ta="center">
          {b.label}
        </Text>
      ))}
      <span />
    </div>
  );
}

type SetRowProps = {
  index: number;
  type: GymTrackingType;
  set: GymSetRow;
  inputs: SetInputs;
  lastLine: string | null;
  onChange: (inputs: SetInputs) => void;
  onToggle: () => void;
};

function SetRow({
  index,
  type,
  set,
  inputs,
  lastLine,
  onChange,
  onToggle,
}: SetRowProps) {
  const done = !!set.completedAt;
  const target = targetOf(set);
  const placeholders = valuesToInputs(target);
  const checkable = done || canComplete(type, inputsToValues(inputs), target);

  return (
    <div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: columns(type),
          gap: 6,
          alignItems: "center",
        }}
      >
        <Text fw={600} c="dimmed">
          {index + 1}
        </Text>
        {boxesFor(type).map((b) => (
          <NumberInput
            key={b.key}
            aria-label={`Set ${index + 1} ${b.label}`}
            size="md"
            hideControls
            disabled={done}
            allowDecimal={b.decimals}
            allowNegative={!!b.negative}
            decimalScale={b.decimals ? 2 : 0}
            inputMode={b.decimals ? "decimal" : "numeric"}
            placeholder={
              placeholders[b.key] != null ? String(placeholders[b.key]) : ""
            }
            value={inputs[b.key] ?? ""}
            onChange={(v) => {
              const { [b.key]: _old, ...rest } = inputs;
              onChange(typeof v === "number" ? { ...rest, [b.key]: v } : rest);
            }}
            styles={{ input: { textAlign: "center", paddingInline: 4 } }}
          />
        ))}
        <ActionIcon
          size={48}
          radius="md"
          variant={done ? "filled" : "default"}
          color={done ? "green" : undefined}
          disabled={!checkable}
          onClick={onToggle}
          aria-label={
            done ? `Uncheck set ${index + 1}` : `Check set ${index + 1}`
          }
          aria-pressed={done}
        >
          <Check size={24} />
        </ActionIcon>
      </div>
      {lastLine && (
        <Text size="xs" c="dimmed" mt={2} pl={34}>
          {lastLine}
        </Text>
      )}
    </div>
  );
}
