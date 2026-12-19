// Renaming, merging and deleting exercises in D-Terra's library. The rules are in
// src/lib/gym/library-edits.ts; this does the reads and writes, for one user, in one
// transaction each. Deleting is soft (deletedAt), like everything else in D-Terra.

import { and, count, eq, isNull } from "drizzle-orm";
import { db, type Tx } from "#/db";
import { gymExercise, gymSession, gymSessionItem } from "#/db/schema";
import { catalogEntry } from "#/lib/gym/catalog";
import { deleteRefusal, planRename } from "#/lib/gym/library-edits";

const inCatalog = (name: string) => catalogEntry(name) !== null;

/** Workouts (not deleted) that use the exercise, drafts included. */
async function uses(tx: Tx, exerciseId: string) {
  const [row] = await tx
    .select({ n: count() })
    .from(gymSessionItem)
    .innerJoin(gymSession, eq(gymSession.id, gymSessionItem.sessionId))
    .where(
      and(
        eq(gymSessionItem.exerciseId, exerciseId),
        isNull(gymSessionItem.deletedAt),
        isNull(gymSession.deletedAt),
      ),
    );
  return row?.n ?? 0;
}

export type RenameResult =
  | { kind: "renamed"; name: string }
  | { kind: "confirm-merge"; into: { id: string; name: string }; uses: number }
  | { kind: "merged"; into: { id: string; name: string }; moved: number }
  | { kind: "refused"; message: string };

/**
 * Renames an exercise. If the new name is another exercise's, nothing changes until
 * the merge is confirmed: then `mergeInto` must be that exercise's id, every workout
 * item moves to it, and this one is deleted.
 */
export async function renameExercise(
  userId: string,
  input: { id: string; name: string; mergeInto?: string },
): Promise<RenameResult> {
  return db.transaction(async (tx) => {
    const library = await tx
      .select({
        id: gymExercise.id,
        name: gymExercise.name,
        trackingType: gymExercise.trackingType,
      })
      .from(gymExercise)
      .where(and(eq(gymExercise.userId, userId), isNull(gymExercise.deletedAt)))
      .for("update");
    const plan = planRename(library, input.id, input.name, inCatalog);
    if (plan.kind === "refused") return plan;

    if (plan.kind === "rename") {
      await tx
        .update(gymExercise)
        .set({ name: plan.name, updatedAt: new Date() })
        .where(
          and(eq(gymExercise.id, input.id), eq(gymExercise.userId, userId)),
        );
      return { kind: "renamed", name: plan.name };
    }

    const into = { id: plan.into.id, name: plan.into.name };
    // Not confirmed, or confirmed for a different exercise than the name now points to.
    if (input.mergeInto !== into.id)
      return { kind: "confirm-merge", into, uses: await uses(tx, input.id) };

    const moved = await tx
      .update(gymSessionItem)
      .set({ exerciseId: into.id, updatedAt: new Date() })
      .where(eq(gymSessionItem.exerciseId, input.id))
      .returning({ id: gymSessionItem.id });
    await tx
      .update(gymExercise)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(gymExercise.id, input.id), eq(gymExercise.userId, userId)));
    return { kind: "merged", into, moved: moved.length };
  });
}

export type DeleteResult =
  { kind: "deleted" } | { kind: "refused"; message: string };

/** Deletes an exercise no workout uses. */
export async function deleteExercise(
  userId: string,
  id: string,
): Promise<DeleteResult> {
  return db.transaction(async (tx) => {
    const [ex] = await tx
      .select({ name: gymExercise.name })
      .from(gymExercise)
      .where(
        and(
          eq(gymExercise.id, id),
          eq(gymExercise.userId, userId),
          isNull(gymExercise.deletedAt),
        ),
      )
      .for("update");
    if (!ex) return { kind: "refused", message: "That exercise isn't there." };
    const refusal = deleteRefusal(ex.name, await uses(tx, id), inCatalog);
    if (refusal) return { kind: "refused", message: refusal };
    await tx
      .update(gymExercise)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(eq(gymExercise.id, id));
    return { kind: "deleted" };
  });
}
