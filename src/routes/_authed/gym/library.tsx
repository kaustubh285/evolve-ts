import {
  Badge,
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
import { createFileRoute, linkOptions } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { useState } from "react";
import { ExerciseImages } from "#/components/gym/exercise-images";
import { PageWrapper } from "#/components/page-wrapper";
import { trackingTypeLabel } from "#/lib/zod-schemas/gym";
import { listExercises } from "#/server/gym.functions";

// D-Terra (UI name) exercise library. Read-only for now: the logger comes in T2.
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
      description={`${exercises.length} exercises from your workout history`}
      size="lg"
      breadcrumbs={[
        { label: "Home", link: linkOptions({ to: "/" }) },
        { label: "Workouts", link: linkOptions({ to: "/workout" }) },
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
              ? "No exercises yet. Import a workout from Strong to fill the library."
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
        {open && <ExerciseDetail exercise={open} />}
      </Modal>
    </PageWrapper>
  );
}

function ExerciseDetail({ exercise }: { exercise: Exercise }) {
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
    </Stack>
  );
}
