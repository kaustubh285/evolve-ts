import {
  Alert,
  Badge,
  Button,
  Card,
  Group,
  List,
  Modal,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import {
  createFileRoute,
  linkOptions,
  useRouter,
} from "@tanstack/react-router";
import { Pencil, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { ExerciseImages } from "#/components/gym/exercise-images";
import { PageWrapper } from "#/components/page-wrapper";
import { trackingTypeLabel } from "#/lib/zod-schemas/gym";
import {
  deleteExercise,
  listExercises,
  renameExercise,
} from "#/server/gym.functions";

// D-Terra (UI name) exercise library. New exercises are made from the logger (or by the
// coach); here they can be renamed, merged (renamed to another one's name) or deleted.
export const Route = createFileRoute("/_authed/gym/library")({
  component: RouteComponent,
  loader: () => listExercises(),
});

type Exercise = Awaited<ReturnType<typeof listExercises>>["exercises"][number];

function RouteComponent() {
  const { exercises } = Route.useLoaderData();
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const shown = q
    ? exercises.filter((e) => e.name.toLowerCase().includes(q))
    : exercises;
  const open = exercises.find((e) => e.id === openId) ?? null;

  return (
    <PageWrapper
      title="D-Terra library"
      description={`${exercises.length} exercises`}
      size="lg"
      breadcrumbs={[
        { label: "Home", link: linkOptions({ to: "/" }) },
        { label: "D-Terra", link: linkOptions({ to: "/gym/history" }) },
        { label: "D-Terra library" },
      ]}
    >
      <Stack gap="md">
        <TextInput
          placeholder="Search exercises"
          leftSection={<Search size={16} />}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          aria-label="Search exercises"
        />

        {shown.length > 0 ? (
          <SimpleGrid cols={{ base: 2, sm: 3, md: 4 }} spacing="md">
            {shown.map((e) => (
              <UnstyledButton key={e.id} onClick={() => setOpenId(e.id)}>
                <Card withBorder padding="sm" h="100%">
                  <Card.Section>
                    <ExerciseImages
                      name={e.name}
                      images={e.images}
                      animate={false}
                      h={120}
                    />
                  </Card.Section>
                  <Text fw={600} size="sm" mt="xs" lineClamp={2}>
                    {e.name}
                  </Text>
                  <Badge variant="light" size="sm" mt={4}>
                    {trackingTypeLabel(e.trackingType)}
                  </Badge>
                </Card>
              </UnstyledButton>
            ))}
          </SimpleGrid>
        ) : (
          <Text size="sm" c="dimmed">
            {exercises.length === 0
              ? "No exercises yet."
              : `No exercise matches "${query.trim()}".`}
          </Text>
        )}
      </Stack>

      <Modal
        opened={open !== null}
        onClose={() => setOpenId(null)}
        title={open?.name}
        size="lg"
      >
        {open && (
          <ExerciseDetail
            key={open.id}
            exercise={open}
            onGone={() => setOpenId(null)}
          />
        )}
      </Modal>
    </PageWrapper>
  );
}

function ExerciseDetail({
  exercise,
  onGone,
}: {
  exercise: Exercise;
  /** Merged away or deleted: close the modal. */
  onGone: () => void;
}) {
  return (
    <Stack gap="md">
      <ExerciseImages name={exercise.name} images={exercise.images} />
      <Group gap="xs">
        <Badge variant="light">
          {trackingTypeLabel(exercise.trackingType)}
        </Badge>
      </Group>
      {exercise.instructions.length > 0 ? (
        <List type="ordered" spacing="xs" size="sm">
          {exercise.instructions.map((line) => (
            <List.Item key={line}>{line}</List.Item>
          ))}
        </List>
      ) : (
        <Text size="sm" c="dimmed">
          No instructions yet.
        </Text>
      )}
      {exercise.source === "imported" && (
        <Text size="xs" c="dimmed">
          Instructions and images from free-exercise-db (public domain).
        </Text>
      )}
      <ExerciseEdits exercise={exercise} onGone={onGone} />
    </Stack>
  );
}

type Merge = { into: { id: string; name: string }; workouts: number };

/** Rename (or merge, when the name is taken) and delete. Not for catalog exercises. */
function ExerciseEdits({
  exercise,
  onGone,
}: {
  exercise: Exercise;
  onGone: () => void;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "rename" | "delete">("idle");
  const [name, setName] = useState(exercise.name);
  const [merge, setMerge] = useState<Merge | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (exercise.inCatalog)
    return (
      <Text size="xs" c="dimmed">
        From the exercise catalog: rename or delete it in exercise-mapping.ts.
      </Text>
    );

  async function act(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  const reset = () => {
    setMode("idle");
    setMerge(null);
    setError(null);
    setName(exercise.name);
  };

  const rename = (mergeInto?: string) =>
    act(async () => {
      const r = await renameExercise({
        data: { id: exercise.id, name, mergeInto },
      });
      if (r.kind === "refused") return setError(r.message);
      if (r.kind === "confirm-merge") return setMerge(r);
      await router.invalidate();
      if (r.kind === "merged") onGone();
      else reset();
    });

  const remove = () =>
    act(async () => {
      const r = await deleteExercise({ data: { id: exercise.id } });
      if (r.kind === "refused") return setError(r.message);
      await router.invalidate();
      onGone();
    });

  return (
    <Stack gap="xs">
      {mode === "idle" && (
        <Group gap="xs">
          <Button
            variant="light"
            size="xs"
            leftSection={<Pencil size={14} />}
            onClick={() => setMode("rename")}
          >
            Rename
          </Button>
          <Button
            variant="subtle"
            color="red"
            size="xs"
            leftSection={<Trash2 size={14} />}
            onClick={() => setMode("delete")}
          >
            Delete
          </Button>
        </Group>
      )}

      {mode === "rename" && !merge && (
        <Group gap="xs" align="flex-end" wrap="nowrap">
          <TextInput
            label="New name"
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
            maxLength={100}
            style={{ flex: 1 }}
            data-autofocus
          />
          <Button
            onClick={() => rename()}
            loading={busy}
            disabled={!name.trim() || name.trim() === exercise.name}
          >
            Save
          </Button>
          <Button variant="default" onClick={reset} disabled={busy}>
            Cancel
          </Button>
        </Group>
      )}

      {merge && (
        <Alert variant="light" color="yellow" title="Merge?">
          <Stack gap="xs">
            <Text size="sm">
              "{merge.into.name}" is already in the library. Merge "
              {exercise.name}" into it? Its {merge.workouts} workout
              {merge.workouts === 1 ? "" : "s"} move to "{merge.into.name}", and
              "{exercise.name}" is removed.
            </Text>
            <Group gap="xs">
              <Button
                color="yellow"
                onClick={() => rename(merge.into.id)}
                loading={busy}
              >
                Merge
              </Button>
              <Button variant="default" onClick={reset} disabled={busy}>
                Cancel
              </Button>
            </Group>
          </Stack>
        </Alert>
      )}

      {mode === "delete" && (
        <Alert variant="light" color="red" title={`Delete "${exercise.name}"?`}>
          <Group gap="xs">
            <Button color="red" onClick={remove} loading={busy}>
              Delete
            </Button>
            <Button variant="default" onClick={reset} disabled={busy}>
              Cancel
            </Button>
          </Group>
        </Alert>
      )}

      {error && (
        <Text size="sm" c="red">
          {error}
        </Text>
      )}
    </Stack>
  );
}
