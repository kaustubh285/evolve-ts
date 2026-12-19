// Evolve's MCP server (T3b): D-Terra's coach tools for Claude. Built fresh for every
// request (stateless), for the user the access token belongs to. The route that serves
// it, and checks the token, is src/routes/api/mcp.ts.

import {
  type AuthInfo,
  createMcpHandler,
  McpServer,
} from "@modelcontextprotocol/server";
import {
  createWorkoutInput,
  historyInput,
  recentContextInput,
  updateWorkoutInput,
} from "#/lib/gym/coach-plan";
import {
  CoachInputError,
  createWorkout,
  listExercises,
  recentContext,
  updateWorkout,
  workoutHistory,
} from "#/server/mcp/coach.db";

/** The user id the route put in authInfo after checking the token. */
export function userIdOf(authInfo: AuthInfo | undefined): string {
  const userId = authInfo?.extra?.userId;
  if (typeof userId !== "string" || !userId)
    throw new Error("MCP request without a verified user");
  return userId;
}

/** A tool result: JSON for Claude to read. Input mistakes come back as tool errors. */
async function run(work: () => Promise<unknown>) {
  try {
    const out = await work();
    return { content: [{ type: "text" as const, text: JSON.stringify(out) }] };
  } catch (err) {
    if (err instanceof CoachInputError)
      return {
        isError: true,
        content: [{ type: "text" as const, text: err.message }],
      };
    throw err;
  }
}

const READ = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export function buildServer(userId: string) {
  const server = new McpServer({ name: "evolve", version: "1.0.0" });

  server.registerTool(
    "gym_list_exercises",
    {
      title: "D-Terra exercise library",
      description:
        "Lists the exercises in my D-Terra (gym) library: id, name (equipment included, e.g. 'Bicep Curl (Dumbbell)'), tracking type and the date it was last done. Workouts use these ids; a movement that isn't here can be added from gym_create_workout or gym_update_workout (newExercise). Tracking types decide which targets a set takes: weight_reps (weightKg, reps), distance_time (distanceM, durationSec), time (durationSec), reps (reps).",
      annotations: READ,
    },
    () => run(() => listExercises(userId)),
  );

  server.registerTool(
    "gym_get_workout_history",
    {
      title: "D-Terra workout history",
      description:
        "My D-Terra workouts between two dates (YYYY-MM-DD, at most 90 days apart), oldest first: each exercise's status (done, skipped, swapped, added, planned), skip reason, coach note, and every set's target and actual numbers (weightKg, reps, distanceM, durationSec, RPE 1-10). Drafts are included with status 'draft'. Optionally only some exercises. At most the newest 60 sessions: if there were more, truncated is true; ask again with a shorter range.",
      inputSchema: historyInput,
      annotations: READ,
    },
    (input) => run(() => workoutHistory(userId, input)),
  );

  server.registerTool(
    "gym_get_recent_context",
    {
      title: "D-Terra recent context",
      description:
        "Before planning a D-Terra workout: today's date, days since my last workout, my sleep for the last three nights, drafts already waiting, and health events (for example a migraine: type, severity, when) from today and yesterday. Set includeHealthEvents to false to leave health events out. Their free-text notes and medication names are left out unless includeHealthNotes is true; only ask for them when they'd change the plan.",
      inputSchema: recentContextInput,
      annotations: READ,
    },
    (input) => run(() => recentContext(userId, input)),
  );

  server.registerTool(
    "gym_create_workout",
    {
      title: "Write a D-Terra workout draft",
      description:
        "Writes a D-Terra workout for a date as a DRAFT, which I open in D-Terra and log. Each item is an exercise (exerciseId from gym_list_exercises, or newExercise), a short note with the reasoning (shown under the exercise, e.g. '+2.5 kg, hit 12 reps on every set'), and one target per set that fits its tracking type. Send a new idempotencyKey (for example a UUID) per workout and reuse it only to retry the exact same call, so a retry never makes a second workout. Reusing a key with a different plan is refused and saves nothing. One coach draft per date: if one exists, use gym_update_workout. newExercise {name, trackingType} adds a movement that isn't in the library yet (for example a bodyweight exercise), created only if the draft saves. Check gym_list_exercises first and reuse the exact library name when it's there: a different spelling ('Push Up' vs 'Pushup') makes a second exercise. A name already in the library (case and spacing ignored) uses that exercise and its tracking type. Names follow the library's style, equipment in brackets: 'Push Up', 'Goblet Squat (Kettlebell)'. newExercises in the answer says which were added and which matched. At most 10 new exercises per call.",
      inputSchema: createWorkoutInput,
      annotations: WRITE,
    },
    (input) => run(() => createWorkout(userId, input)),
  );

  server.registerTool(
    "gym_update_workout",
    {
      title: "Change a D-Terra workout draft",
      description:
        "Replaces the whole plan of a D-Terra draft (for example to swap an exercise whose machine is always busy): send every item, not just the change. Items take exerciseId or newExercise, as in gym_create_workout. Optionally a new title, or null to remove it. Only drafts I haven't started can be changed.",
      inputSchema: updateWorkoutInput,
      annotations: WRITE,
    },
    (input) => run(() => updateWorkout(userId, input)),
  );

  return server;
}

/** Answers MCP requests. Old (2025) clients are served statelessly too. */
export const mcpHandler = createMcpHandler(({ authInfo }) =>
  buildServer(userIdOf(authInfo)),
);
