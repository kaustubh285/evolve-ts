import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { createFileRoute } from "@tanstack/react-router";
import { auth, MCP_RESOURCE } from "#/lib/auth";

// OAuth discovery for Claude (T3b): public documents that say where to sign in and
// which endpoint the tokens are for. Only these exact paths; everything else is 404.
//
// - oauth-protected-resource (RFC 9728): what the MCP endpoint is and who issues its
//   tokens. A client reads this first, after the MCP endpoint answers 401. The MCP
//   plugin builds it inside Better Auth's handler.
// - oauth-authorization-server (RFC 8414): the OAuth endpoints. The issuer is
//   <origin>/api/auth, so its document lives at .../oauth-authorization-server/api/auth;
//   the bare path is there for clients that don't add the issuer path.

const mcpPath = new URL(MCP_RESOURCE).pathname; // "/api/mcp"
const serverMetadata = oauthProviderAuthServerMetadata(auth);

const ROUTES: Record<string, (request: Request) => Promise<Response>> = {
  "/.well-known/oauth-protected-resource": (r) => auth.handler(r),
  [`/.well-known/oauth-protected-resource${mcpPath}`]: (r) => auth.handler(r),
  "/.well-known/oauth-authorization-server": serverMetadata,
  "/.well-known/oauth-authorization-server/api/auth": serverMetadata,
};

export const Route = createFileRoute("/.well-known/$")({
  server: {
    handlers: {
      GET: ({ request }) => {
        const route = ROUTES[new URL(request.url).pathname];
        return route
          ? route(request)
          : new Response("Not Found", { status: 404 });
      },
    },
  },
});
