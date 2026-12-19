// Apps connected to Evolve through OAuth (T3b: Claude). "Connected" = I approved it on
// the consent page and haven't disconnected it on the account page since.

import { and, count, desc, eq, gte, lt, notExists, sql } from "drizzle-orm";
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

// ── Registrations nobody approved ────────────────────────────────────────────
// Registration is open (any app can register, see src/lib/auth.ts), so rows from apps
// that never got approved are removed after a day, and a flood is refused.

/** An app that registered but was never approved, and holds no tokens. */
const unapproved = and(
  notExists(
    db
      .select({ one: sql`1` })
      .from(oauthConsent)
      .where(eq(oauthConsent.clientId, oauthClient.clientId)),
  ),
  notExists(
    db
      .select({ one: sql`1` })
      .from(oauthRefreshToken)
      .where(eq(oauthRefreshToken.clientId, oauthClient.clientId)),
  ),
);

/** Deletes apps registered more than a day ago that were never approved. */
export async function pruneUnapprovedClients() {
  const dayAgo = new Date(Date.now() - 24 * 60 * 60_000);
  const gone = await db
    .delete(oauthClient)
    .where(and(lt(oauthClient.createdAt, dayAgo), unapproved))
    .returning({ id: oauthClient.id });
  return gone.length;
}

/** Whether an app with this client id has registered already (approved or not). */
export async function isRegistered(clientId: string) {
  const [row] = await db
    .select({ id: oauthClient.id })
    .from(oauthClient)
    .where(eq(oauthClient.clientId, clientId))
    .limit(1);
  return !!row;
}

/** Unapproved apps registered in the last day. */
export async function recentUnapprovedClients() {
  const dayAgo = new Date(Date.now() - 24 * 60 * 60_000);
  const [row] = await db
    .select({ n: count() })
    .from(oauthClient)
    .where(and(gte(oauthClient.createdAt, dayAgo), unapproved));
  return row?.n ?? 0;
}
