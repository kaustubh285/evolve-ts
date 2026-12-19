// Apps connected to Evolve through OAuth (T3b: Claude). "Connected" = I approved it on
// the consent page and haven't disconnected it on the account page since.

import { and, desc, eq } from "drizzle-orm";
import { db } from "#/db";
import {
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
} from "#/db/schema";

/** Checked on every MCP request, so disconnecting takes effect at once. */
export async function isConnected(userId: string, clientId: string) {
  const [row] = await db
    .select({ id: oauthConsent.id })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(
      and(
        eq(oauthConsent.userId, userId),
        eq(oauthConsent.clientId, clientId),
        eq(oauthClient.disabled, false),
      ),
    )
    .limit(1);
  return !!row;
}

export async function listConnections(userId: string) {
  return db
    .select({
      clientId: oauthConsent.clientId,
      name: oauthClient.name,
      uri: oauthClient.uri,
      scopes: oauthConsent.scopes,
      connectedAt: oauthConsent.createdAt,
    })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(eq(oauthConsent.userId, userId))
    .orderBy(desc(oauthConsent.createdAt));
}

/**
 * Forgets the approval and every token of this app for this user. The app has to go
 * through sign-in and consent again to get back in.
 */
export async function disconnect(userId: string, clientId: string) {
  await db.transaction(async (tx) => {
    const mine = (t: typeof oauthConsent | typeof oauthRefreshToken) =>
      and(eq(t.userId, userId), eq(t.clientId, clientId));
    await tx
      .delete(oauthAccessToken)
      .where(
        and(
          eq(oauthAccessToken.userId, userId),
          eq(oauthAccessToken.clientId, clientId),
        ),
      );
    await tx.delete(oauthRefreshToken).where(mine(oauthRefreshToken));
    await tx.delete(oauthConsent).where(mine(oauthConsent));
  });
}
