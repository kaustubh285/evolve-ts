import { createFileRoute, linkOptions, notFound } from "@tanstack/react-router";
import { useEffect } from "react";
import { CheckInForm } from "#/components/check-in/check-in-form";
import { DaySkipControl } from "#/components/check-in/day-skip-control";
import { PageWrapper } from "#/components/page-wrapper";
import { formatIso, todayIso } from "#/lib/dates";
import { dayStatus } from "#/lib/day-status";
import { useRecentCheckInDates } from "#/lib/nav-helpers";
import { isoDate } from "#/lib/zod-schemas/common";
import { getCheckIn } from "#/server/check-in.functions";

export const Route = createFileRoute("/_authed/check-in/$date")({
  component: RouteComponent,
  loader: async ({ params }) => {
    const day = await getCheckIn({ data: { date: params.date } });
    return {
      checkIn: day.checkIn,
      timeZone: day.timeZone,
      // Same-day entries, linked to the check-in by date.
      workouts: day.workouts,
      healthEvents: day.healthEvents,
      meals: day.meals,
      medications: day.medications,
      legacyMeal: day.legacyMeal,
    };
  },
  params: {
    parse: ({ date }) => {
      if (!isoDate.safeParse(date).success) throw notFound();
      return { date };
    },
  },
});

function RouteComponent() {
  const { date } = Route.useParams();
  const {
    checkIn,
    timeZone,
    workouts,
    healthEvents,
    meals,
    medications,
    legacyMeal,
  } = Route.useLoaderData();
  const { addDate } = useRecentCheckInDates();

  // Remember this day for the side nav's "Recent days". In an effect: localStorage is browser-only.
  useEffect(() => {
    addDate(date);
  }, [date, addDate]);

  return (
    <PageWrapper
      title="D-Sol"
      breadcrumbs={[
        { label: "Home", link: linkOptions({ to: "/" }) },
        { label: "D-Sol", link: linkOptions({ to: "/check-in" }) },
        { label: formatIso(date) },
      ]}
      actions={
        // Only past days can be skipped; today and future days never show it.
        date < todayIso(timeZone) && (
          <DaySkipControl
            date={date}
            status={dayStatus({
              checkIn,
              legacyMeal,
              workouts,
              healthEvents,
              meals,
              medications,
            })}
          />
        )
      }
    >
      {/* key: a new date → fresh form, otherwise it keeps the previous day's values */}
      <CheckInForm
        key={date}
        date={date}
        checkIn={checkIn}
        timeZone={timeZone}
        workouts={workouts}
        healthEvents={healthEvents}
        meals={meals}
        medications={medications}
        legacyMeal={legacyMeal}
      />
    </PageWrapper>
  );
}
