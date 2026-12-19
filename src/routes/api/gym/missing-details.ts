import { createFileRoute } from "@tanstack/react-router";
import env from "#/env";
import { verifyWorkflowToken } from "#/lib/github-oidc";
import { exercisesMissingDetails } from "#/server/gym.db";

export const EXERCISE_DETAILS_WORKFLOW =
  ".github/workflows/exercise-details.yml";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
    },
  });

/**
 * For the exercise-details Action (docs/exercise-details.md): the names and tracking
 * types of exercises with no library details yet. Nothing else: no ids, users, sets or
 * dates. Only the scheduled (or manually run) workflow on the main branch of
 * EXERCISE_DETAILS_REPOSITORY (checked by name and numeric id) gets an answer, proven by
 * a GitHub OIDC token; anyone else gets 401. Either unset → 404, as if the endpoint
 * didn't exist.
 */
async function handle({ request }: { request: Request }) {
  const repository = env.EXERCISE_DETAILS_REPOSITORY;
  const repositoryId = env.EXERCISE_DETAILS_REPOSITORY_ID;
  if (!repository || !repositoryId) return json({ error: "Not found" }, 404);
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer ([\w.-]+)$/)?.[1];
  const claims = token
    ? await verifyWorkflowToken(token, {
        repository,
        repositoryId,
        workflow: EXERCISE_DETAILS_WORKFLOW,
        audience: new URL(env.BETTER_AUTH_URL).origin,
      })
    : null;
  if (!claims) return json({ error: "Unauthorized" }, 401);
  return json({ exercises: await exercisesMissingDetails() });
}

const notAllowed = () =>
  new Response("Method Not Allowed", {
    status: 405,
    headers: { allow: "GET" },
  });

export const Route = createFileRoute("/api/gym/missing-details")({
  server: {
    handlers: {
      GET: handle,
      POST: notAllowed,
      PUT: notAllowed,
      DELETE: notAllowed,
    },
  },
});
