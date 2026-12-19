import {
  createFileRoute,
  linkOptions,
  notFound,
  redirect,
} from "@tanstack/react-router";
import { z } from "zod";
import { SkipReview } from "#/components/gym/skip-review";
import { PageWrapper } from "#/components/page-wrapper";
import { formatIso } from "#/lib/dates";
import { needsSkipReason } from "#/lib/gym/logger";
import { getSession } from "#/server/gym.functions";

// D-Terra's review after "Finish workout" (T5): asks why each skipped exercise was
// skipped. Its own page (not nested in the logger), so a reload keeps it. Nothing left
// to ask (or not finished yet) → the day page.
export const Route = createFileRoute("/_authed/gym/session/$id_/review")({
  component: RouteComponent,
  params: {
    parse: ({ id }) => {
      if (!z.uuid().safeParse(id).success) throw notFound();
      return { id };
    },
  },
  loader: async ({ params }) => {
    const { session } = await getSession({ data: { id: params.id } });
    const items = session.items
      .filter(needsSkipReason)
      .map((i) => ({ id: i.id, name: i.exercise.name }));
    if (session.status !== "submitted" || !items.length)
      throw redirect({ to: "/gym/$date", params: { date: session.date } });
    return {
      session: { id: session.id, date: session.date, title: session.title },
      items,
    };
  },
  gcTime: 0,
  staleTime: 0,
});

function RouteComponent() {
  const { session, items } = Route.useLoaderData();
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
      <SkipReview
        key={session.id}
        sessionId={session.id}
        date={session.date}
        items={items}
      />
    </PageWrapper>
  );
}
