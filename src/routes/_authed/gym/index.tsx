import { createFileRoute, redirect } from "@tanstack/react-router";
import { todayIso } from "#/lib/dates";
import { getGymDay } from "#/server/gym.functions";

// D-Terra's entry point (the nav link): today's open session if there is one, else
// today's page (start a session, or see what's done).
export const Route = createFileRoute("/_authed/gym/")({
  loader: async ({ context }) => {
    const date = todayIso(context.timeZone);
    const { open } = await getGymDay({ data: { date } });
    if (open)
      throw redirect({ to: "/gym/session/$id", params: { id: open.id } });
    throw redirect({ to: "/gym/$date", params: { date } });
  },
});
