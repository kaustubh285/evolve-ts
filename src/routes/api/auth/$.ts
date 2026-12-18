import { createFileRoute } from "@tanstack/react-router";
import env from "#/env";
import { auth } from "#/lib/auth";
import { allowedAuthRoutes, isAllowedAuthRequest } from "#/lib/auth-routes";

const allowed = allowedAuthRoutes(env.SIGNUPS_ENABLED);

/** Better Auth, behind the allowlist in src/lib/auth-routes.ts. */
function handle(request: Request) {
  const { pathname } = new URL(request.url);
  if (!isAllowedAuthRequest(request.method, pathname, allowed)) {
    return new Response("Not Found", { status: 404 });
  }
  return auth.handler(request);
}

export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: ({ request }) => handle(request),
      POST: ({ request }) => handle(request),
    },
  },
});
