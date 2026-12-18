import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Divider,
  Group,
  Kbd,
  Loader,
  Modal,
  ScrollArea,
  Stack,
  Text,
  Textarea,
  UnstyledButton,
} from "@mantine/core";
import { useHotkeys } from "@mantine/hooks";
import { useRouteContext, useRouter } from "@tanstack/react-router";
import {
  Check,
  Dumbbell,
  Footprints,
  type LucideIcon,
  Moon,
  NotebookPen,
  Pill,
  Scale,
  SendHorizontal,
  Sparkles,
  Utensils,
  X,
} from "lucide-react";
import { createContext, useContext, useRef, useState } from "react";
import { formatIso, timeInZone, todayIso } from "#/lib/dates";
import type { ResolvedQuickEntry } from "#/lib/quick-entry";
import { type ParsedWorkout, strongWorkoutsIn } from "#/lib/strong-import";
import { mealSlotLabel } from "#/lib/zod-schemas/meal";
import { importStrongWorkouts } from "#/server/gym.functions";
import {
  applyQuickEntry,
  previewQuickEntry,
} from "#/server/quick-entry.functions";

// Quick entry = a spotlight: type a sentence, see what it would change, ✓ each one.
//  - <QuickEntryProvider> (in the _authed layout) owns the state, the spotlight and `/` + ⌘K.
//  - <QuickEntryTrigger> is the "What just happened?" line in the navigation that opens it.
// One provider, so the side nav and phone tab bar triggers share the same text and cards.

type Card = {
  id: number;
  entry: ResolvedQuickEntry;
  status: "pending" | "saving" | "saved" | "error";
  error?: string;
};

/** A pasted Strong export: goes to D-Terra's importer, not to the AI. */
type StrongPaste = {
  text: string;
  workouts: ParsedWorkout[];
  status: "pending" | "saving" | "saved" | "error";
  message?: string;
};

const QuickEntryContext = createContext<{
  /** Open the spotlight. `date`: log for that day (a past day's page); omit for today. */
  open: (date?: string) => void;
  /** Cards still waiting for ✓ — shown on the trigger after closing. */
  pendingCount: number;
} | null>(null);

export function useQuickEntry() {
  const ctx = useContext(QuickEntryContext);
  if (!ctx) throw new Error("useQuickEntry needs <QuickEntryProvider>");
  return ctx;
}

export function QuickEntryProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { timeZone } = useRouteContext({ from: "/_authed" });
  const [opened, setOpened] = useState(false);
  const [text, setText] = useState("");
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [strong, setStrong] = useState<StrongPaste | null>(null);
  // The day being logged; undefined = today.
  const [day, setDay] = useState<string>();
  const nextId = useRef(0);

  const open = (date?: string) => {
    setDay(date);
    setOpened(true);
  };
  // Closing keeps the text and cards — reopening picks up where you left off.
  const close = () => setOpened(false);
  // Ignored while typing in an input (Mantine's default), so `/` still types a slash.
  useHotkeys([
    ["/", () => open()],
    ["mod+K", () => open()],
  ]);

  const pending = cards.filter((c) => c.status !== "saved");
  const update = (id: number, patch: Partial<Card>) =>
    setCards((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  async function send() {
    const value = text.trim();
    if (!value || thinking) return;
    setError(null);
    // A pasted Strong workout: no AI needed, and the AI would only save it as a note.
    const workouts = strongWorkoutsIn(value);
    if (workouts.length > 0) {
      setStrong({ text: value, workouts, status: "pending" });
      setText("");
      return;
    }
    setThinking(true);
    try {
      const entries = await previewQuickEntry({
        data: { text: value, date: day },
      });
      if (entries.length === 0) {
        setError("Found nothing to log in that.");
        return;
      }
      setCards((cs) => [
        ...cs.filter((c) => c.status !== "saved"), // done ones make room
        ...entries.map((entry) => ({
          id: nextId.current++,
          entry,
          status: "pending" as const,
        })),
      ]);
      setText("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't understand that");
    } finally {
      setThinking(false);
    }
  }

  /** Resolves true when the entry was saved. */
  async function save(card: Card): Promise<boolean> {
    update(card.id, { status: "saving", error: undefined });
    try {
      await applyQuickEntry({ data: card.entry });
      update(card.id, { status: "saved" });
      router.invalidate(); // pages showing this day pick up the change
      return true;
    } catch (e) {
      update(card.id, {
        status: "error",
        error: e instanceof Error ? e.message : "Couldn't save",
      });
      return false;
    }
  }

  async function importStrong() {
    if (!strong || strong.status === "saving") return;
    const paste = strong;
    setStrong({ ...paste, status: "saving", message: undefined });
    try {
      const { imported, skipped, failed } = await importStrongWorkouts({
        data: { text: paste.text },
      });
      const parts = [
        imported.length > 0 && `Imported ${imported.length} into D-Terra`,
        skipped.length > 0 && `${skipped.length} already in D-Terra`,
        failed.length > 0 &&
          `${failed.length} not imported: ${failed[0]?.reason}`,
      ].filter(Boolean);
      const ok = imported.length + skipped.length > 0;
      setStrong({
        ...paste,
        status: ok ? "saved" : "error",
        message: parts.join(". "),
      });
      if (imported.length > 0) router.invalidate(); // history, D-Sol and Home show it
    } catch (e) {
      setStrong({
        ...paste,
        status: "error",
        message: e instanceof Error ? e.message : "Couldn't import",
      });
    }
  }

  async function saveAll() {
    if (pending.length === 0) return;
    // One at a time: they usually hit the same day's check-in.
    let allSaved = true;
    for (const card of pending) allSaved = (await save(card)) && allSaved;
    // Done → close with a clean slate. Any failure → stay open to show it.
    if (allSaved) {
      setCards([]);
      close();
    }
  }

  return (
    <QuickEntryContext.Provider value={{ open, pendingCount: pending.length }}>
      {children}
      <Modal
        opened={opened}
        onClose={close}
        withCloseButton={false}
        size="lg"
        radius="lg"
        padding={0}
        yOffset="12vh"
        overlayProps={{ backgroundOpacity: 0.35, blur: 3 }}
        transitionProps={{ transition: "pop", duration: 150 }}
        aria-label="Quick entry"
      >
        {/* Opened from a past day's page: say so, so nothing lands on the wrong day. */}
        {day && day !== todayIso(timeZone) && (
          <Text size="xs" c="dimmed" px="md" pt="sm">
            Logging for {formatIso(day)}
          </Text>
        )}
        {/* The input: big, borderless, first thing focused. */}
        <Group gap="sm" px="md" py="sm" wrap="nowrap" align="flex-start">
          <Box pt={8} c="dimmed">
            {thinking ? (
              <Loader size={18} />
            ) : (
              <Sparkles size={18} aria-hidden />
            )}
          </Box>
          <Textarea
            data-autofocus
            flex={1}
            variant="unstyled"
            size="lg"
            value={text}
            onChange={(e) => setText(e.currentTarget.value)}
            placeholder="What just happened?"
            aria-label="What just happened?"
            autosize
            minRows={1}
            maxRows={6}
            enterKeyHint="send"
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return; // mid-IME (Hindi keyboards compose)
              if (e.metaKey || e.ctrlKey) {
                e.preventDefault();
                saveAll(); // ⌘↵ saves every card
              } else if (!e.shiftKey) {
                e.preventDefault();
                send(); // ↵ sends, ⇧↵ is a new line
              }
            }}
          />
          <ActionIcon
            mt={6}
            variant="subtle"
            onClick={send}
            disabled={!text.trim() || thinking}
            aria-label="Send"
          >
            <SendHorizontal size={18} />
          </ActionIcon>
        </Group>

        <Divider />

        {/* Results, or examples while there are none. */}
        <ScrollArea.Autosize mah="45vh">
          <Stack gap={0} p="xs">
            {error && (
              <Text size="sm" c="red" px="sm" py="xs">
                {error}
              </Text>
            )}
            {strong && (
              <StrongRow
                paste={strong}
                onImport={importStrong}
                onDismiss={() => setStrong(null)}
              />
            )}
            {cards.length === 0 && !error && !strong && (
              <Text size="sm" c="dimmed" px="sm" py="xs">
                Try “slept at 11:30, up at 6:45”, “poha for breakfast” or
                “walked 8k steps”. Hinglish works.
              </Text>
            )}
            {cards.map((card) => (
              <EntryRow
                key={card.id}
                card={card}
                timeZone={timeZone}
                onSave={() => save(card)}
                onDismiss={() =>
                  setCards((cs) => cs.filter((c) => c.id !== card.id))
                }
              />
            ))}
          </Stack>
        </ScrollArea.Autosize>

        {/* Footer: shortcuts (desktop) + save all. */}
        <Group
          justify="space-between"
          px="md"
          py={8}
          bg="var(--mantine-color-default-hover)"
        >
          <Group gap="md" visibleFrom="sm">
            <Hint keys={["↵"]} label="send" />
            <Hint keys={["⇧", "↵"]} label="new line" />
            <Hint keys={["⌘", "↵"]} label="save all" />
            <Hint keys={["esc"]} label="close" />
          </Group>
          <Button
            size="compact-sm"
            variant="light"
            ml="auto"
            onClick={saveAll}
            disabled={pending.length === 0}
          >
            Save all{pending.length > 1 ? ` ${pending.length}` : ""}
          </Button>
        </Group>
      </Modal>
    </QuickEntryContext.Provider>
  );
}

/** The line in the navigation that opens the spotlight. */
export function QuickEntryTrigger({ showHotkey = false }) {
  const { open, pendingCount } = useQuickEntry();
  return (
    <UnstyledButton
      onClick={() => open()}
      w="100%"
      h={TRIGGER_HEIGHT}
      px="sm"
      aria-label="Quick entry"
    >
      <Group gap="xs" wrap="nowrap">
        <Sparkles size={16} aria-hidden />
        <Text size="sm" c="dimmed" flex={1} truncate>
          What just happened?
        </Text>
        {pendingCount > 0 && (
          <Badge size="sm" variant="light">
            {pendingCount} to check
          </Badge>
        )}
        {showHotkey && <Kbd size="xs">/</Kbd>}
      </Group>
    </UnstyledButton>
  );
}

/** Trigger height. The phone footer adds this on top of the tab bar. */
export const TRIGGER_HEIGHT = 40;

function Hint({ keys, label }: { keys: string[]; label: string }) {
  return (
    <Group gap={4} wrap="nowrap">
      {keys.map((k) => (
        <Kbd key={k} size="xs">
          {k}
        </Kbd>
      ))}
      <Text size="xs" c="dimmed">
        {label}
      </Text>
    </Group>
  );
}

function StrongRow({
  paste,
  onImport,
  onDismiss,
}: {
  paste: StrongPaste;
  onImport: () => void;
  onDismiss: () => void;
}) {
  const [first] = paste.workouts;
  const many = paste.workouts.length > 1;
  const dates = paste.workouts.map((w) => w.date).sort();
  const sets = paste.workouts.reduce(
    (n, w) => n + w.exercises.reduce((m, e) => m + e.sets.length, 0),
    0,
  );
  const saving = paste.status === "saving";
  return (
    <Group gap="sm" wrap="nowrap" align="flex-start" px="sm" py="xs">
      <Box pt={2} c="dimmed">
        <Dumbbell size={18} aria-hidden />
      </Box>
      <Stack gap={0} flex={1} miw={0}>
        <Text size="sm" fw={500}>
          {many
            ? `${paste.workouts.length} Strong workouts`
            : `Strong workout: ${first?.title}`}
        </Text>
        <Text size="xs" c="dimmed">
          {many
            ? `${formatIso(dates[0] ?? "")} to ${formatIso(dates.at(-1) ?? "")}, ${sets} sets`
            : `${formatIso(first?.date ?? "")}, ${first?.exercises.length} exercises, ${sets} sets`}
        </Text>
        {paste.message && (
          <Text size="xs" c={paste.status === "error" ? "red" : "dimmed"}>
            {paste.message}
          </Text>
        )}
      </Stack>
      {paste.status === "saved" ? (
        <Check
          size={18}
          color="var(--mantine-color-green-6)"
          aria-label="Imported"
        />
      ) : (
        <Group gap={4} wrap="nowrap">
          <ActionIcon
            variant="subtle"
            color="gray"
            onClick={onDismiss}
            disabled={saving}
            aria-label="Discard"
          >
            <X size={16} />
          </ActionIcon>
          <Button
            size="compact-sm"
            variant="light"
            onClick={onImport}
            loading={saving}
          >
            Import into D-Terra
          </Button>
        </Group>
      )}
    </Group>
  );
}

function EntryRow({
  card,
  timeZone,
  onSave,
  onDismiss,
}: {
  card: Card;
  timeZone: string;
  onSave: () => void;
  onDismiss: () => void;
}) {
  const { icon: Icon, title, detail } = describe(card.entry, timeZone);
  const saving = card.status === "saving";
  return (
    <Group
      gap="sm"
      wrap="nowrap"
      align="flex-start"
      px="sm"
      py="xs"
      style={{ borderRadius: "var(--mantine-radius-md)" }}
      opacity={card.status === "saved" ? 0.55 : 1}
    >
      <Box pt={2} c="dimmed">
        <Icon size={18} aria-hidden />
      </Box>
      <Stack gap={0} flex={1} miw={0}>
        <Text size="sm" fw={500}>
          {title}
        </Text>
        {detail && (
          <Text size="xs" c="dimmed">
            {detail}
          </Text>
        )}
        {card.error && (
          <Text size="xs" c="red">
            {card.error}
          </Text>
        )}
      </Stack>
      {card.status === "saved" ? (
        <Check
          size={18}
          color="var(--mantine-color-green-6)"
          aria-label="Saved"
        />
      ) : (
        <Group gap={4} wrap="nowrap">
          <ActionIcon
            variant="subtle"
            color="gray"
            onClick={onDismiss}
            disabled={saving}
            aria-label="Discard"
          >
            <X size={16} />
          </ActionIcon>
          <ActionIcon
            variant="light"
            onClick={onSave}
            loading={saving}
            aria-label="Save"
          >
            <Check size={16} />
          </ActionIcon>
        </Group>
      )}
    </Group>
  );
}

/** One line for what an entry will change, e.g. "Sleep · bed 23:00 · up 06:15". */
function describe(
  entry: ResolvedQuickEntry,
  timeZone: string,
): { icon: LucideIcon; title: string; detail?: string } {
  // Only mention the day when it isn't today.
  const day = entry.date === todayIso(timeZone) ? null : formatIso(entry.date);
  const join = (...parts: (string | null | undefined)[]) =>
    parts.filter(Boolean).join(" · ") || undefined;

  switch (entry.kind) {
    case "sleep":
      return {
        icon: Moon,
        title: "Sleep",
        detail: join(
          day,
          entry.sleepStart && `bed ${timeInZone(entry.sleepStart, timeZone)}`,
          entry.sleepEnd && `up ${timeInZone(entry.sleepEnd, timeZone)}`,
          entry.sleepQuality ? `quality ${entry.sleepQuality}/5` : null,
        ),
      };
    case "meal":
      return {
        icon: Utensils,
        title: entry.description,
        detail: join(
          day,
          entry.eatenAt && timeInZone(entry.eatenAt, timeZone),
          mealSlotLabel(entry.slot),
          entry.hasProtein === undefined
            ? null
            : entry.hasProtein
              ? "has protein"
              : "no protein",
        ),
      };
    case "medication":
      return {
        icon: Pill,
        title: [entry.name, entry.dose].filter(Boolean).join(" "),
        detail: join(
          day,
          entry.takenAt && timeInZone(entry.takenAt, timeZone),
          "medication",
        ),
      };
    case "steps":
      return {
        icon: Footprints,
        title: `${entry.steps.toLocaleString("en-GB")} steps`,
        detail: join(day),
      };
    case "weight":
      return {
        icon: Scale,
        title: `${entry.bodyWeightKg} kg`,
        detail: join(day, "body weight"),
      };
    default: // "note"
      return {
        icon: NotebookPen,
        title: entry.text,
        detail: join(day, "note"),
      };
  }
}
