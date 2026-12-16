import { createFileRoute, redirect } from "@tanstack/react-router";

// A workout day page moved to D-Terra's day page in T2. Old links land there.
export const Route = createFileRoute("/_authed/workout/$date")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/gym/$date", params: { date: params.date } });
  },
});
