// Server functions for OAuth (T3b): what the consent page shows about the app asking,
// and the account page's list of connected apps. All need a session.

import { createServerFn } from "@tanstack/react-start";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "#/db";
import { oauthClient } from "#/db/schema";
import { disconnect, listConnections } from "#/server/mcp/connections.db";
import { authMiddleware } from "#/server/middleware";

/** The host to show for an app: from its metadata URL (CIMD) or its website. */
function hostOf(...urls: (string | null | undefined)[]) {
  for (const url of urls) {
    try {
      if (url) return new URL(url).host;
    } catch {
      // not a URL (a plain client id): try the next one
    }
  }
  return null;
}

/**
 * The app on the consent page. Its name is whatever it registered with, so the page
 * shows the host next to it, and the redirect host: the place a code would go.
 */
export const getOAuthClientInfo = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(z.object({ clientId: z.string().min(1).max(2000) }))
  .handler(async ({ data }) => {
    const [client] = await db
      .select({
        name: oauthClient.name,
        uri: oauthClient.uri,
        redirectUris: oauthClient.redirectUris,
        disabled: oauthClient.disabled,
      })
      .from(oauthClient)
      .where(eq(oauthClient.clientId, data.clientId));
    if (!client || client.disabled) return null;
    return {
      name: client.name ?? "An app",
      host: hostOf(data.clientId, client.uri),
      redirectHosts: [
        ...new Set(client.redirectUris.map((u) => hostOf(u) ?? u)),
      ],
    };
  });

export const getConnections = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const rows = await listConnections(context.userId);
    return rows.map((r) => ({
      clientId: r.clientId,
      name: r.name ?? "An app",
      host: hostOf(r.clientId, r.uri),
      scopes: r.scopes,
      connectedAt: r.connectedAt.toISOString(),
    }));
  });

export const disconnectApp = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ clientId: z.string().min(1).max(2000) }))
  .handler(async ({ context, data }) => {
    await disconnect(context.userId, data.clientId);
    return { ok: true };
  });
