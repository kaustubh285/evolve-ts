import { createFileRoute, redirect } from "@tanstack/react-router";
import { rangeSearch } from "#/lib/date-range";

// The Workouts list moved to D-Terra's history in T2. Old links and bookmarks land there.
export const Route = createFileRoute("/_authed/workout/")({
  validateSearch: rangeSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/gym/history", search });
  },
});
