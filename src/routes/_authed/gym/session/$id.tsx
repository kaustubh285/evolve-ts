import { createFileRoute, linkOptions, notFound } from "@tanstack/react-router";
import { z } from "zod";
import { SessionLogger } from "#/components/gym/session-logger";
import { PageWrapper } from "#/components/page-wrapper";
import { formatIso } from "#/lib/dates";
import { getSession, listExercises } from "#/server/gym.functions";

// D-Terra's logger: one session, logged set by set.
export const Route = createFileRoute("/_authed/gym/session/$id")({
  component: RouteComponent,
  params: {
    parse: ({ id }) => {
      if (!z.uuid().safeParse(id).success) throw notFound();
      return { id };
    },
  },
  loader: async ({ params }) => {
    const [{ session, lastTime }, { exercises }] = await Promise.all([
      getSession({ data: { id: params.id } }),
      listExercises(),
    ]);
    return { session, lastTime, exercises };
  },
  // Never cached: coming back to the logger must show what's saved now, not what was
  // saved when it was last open. Once mounted, the logger keeps its own state and keeps
  // itself in step with the server (see session-logger.tsx), so a reload can't wipe
  // what's typed in the boxes.
  gcTime: 0,
  staleTime: 0,
});

function RouteComponent() {
  const { session, lastTime, exercises } = Route.useLoaderData();
  return (
    <PageWrapper
      size="sm"
      breadcrumbs={[
        { label: "D-Terra", link: linkOptions({ to: "/gym/history" }) },
        {
          label: formatIso(session.date),
          link: linkOptions({
            to: "/gym/$date",
            params: { date: session.date },
          }),
        },
        { label: session.title ?? "Workout" },
      ]}
    >
      <SessionLogger
        key={session.id}
        session={session}
        lastTime={lastTime}
        exercises={exercises}
      />
    </PageWrapper>
  );
}
