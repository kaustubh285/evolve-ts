import { requireMcpAuth } from "@better-auth/mcp";
import { createFileRoute } from "@tanstack/react-router";
import { auth, MCP_RESOURCE, MCP_SCOPES } from "#/lib/auth";
import { isConnected } from "#/server/mcp/connections.db";
import { mcpHandler } from "#/server/mcp/server";

/** 401 that sends the client back through sign-in, as for a missing token. */
function reconnect() {
  const metadata = new URL(
    `/.well-known/oauth-protected-resource${new URL(MCP_RESOURCE).pathname}`,
    MCP_RESOURCE,
  ).href;
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      error: { code: -32001, message: "Disconnected. Sign in again." },
      id: null,
    }),
    {
      status: 401,
      headers: {
        "content-type": "application/json",
        "www-authenticate": `Bearer error="invalid_token", error_description="disconnected", resource_metadata="${metadata}"`,
      },
    },
  );
}

/**
 * The MCP endpoint (T3b). requireMcpAuth refuses anything without a valid access token:
 * signed by Evolve, issued for this exact URL, not expired, with the `gym` scope. On
 * top, the app must still be connected (account page): disconnecting stops a token
 * that hasn't expired yet. Then the tools run as the token's user, and only that user.
 */
const handle = requireMcpAuth(
  auth,
  async (request, claims) => {
    const userId = typeof claims.sub === "string" ? claims.sub : null;
    const clientId = typeof claims.azp === "string" ? claims.azp : null;
    if (!userId || !clientId || !(await isConnected(userId, clientId)))
      return reconnect();
    const scope = typeof claims.scope === "string" ? claims.scope : "";
    return mcpHandler.fetch(request, {
      authInfo: {
        token: "", // not needed past this point
        clientId,
        scopes: scope.split(" ").filter(Boolean),
        expiresAt: typeof claims.exp === "number" ? claims.exp : undefined,
        extra: { userId },
      },
    });
  },
  {
    resource: MCP_RESOURCE,
    requiredScopes: ["gym"],
    challengeScopes: [...MCP_SCOPES],
  },
);

/** Stateless server: no event stream to GET, no session to DELETE. */
const notAllowed = () =>
  new Response("Method Not Allowed", {
    status: 405,
    headers: { allow: "POST" },
  });

// POST only: one request, one response. Without GET and DELETE here, they'd fall
// through to the app's HTML page.
export const Route = createFileRoute("/api/mcp")({
  server: {
    handlers: {
      POST: ({ request }) => handle(request),
      GET: notAllowed,
      DELETE: notAllowed,
    },
  },
});
