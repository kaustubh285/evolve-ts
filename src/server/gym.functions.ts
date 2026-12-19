import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { db } from "#/db";
import env from "#/env";
import { catalogEntry } from "#/lib/gym/catalog";
import { parseStrongExport, toWorkoutInput } from "#/lib/strong-import";
import { dayInput, idInput, isoDate } from "#/lib/zod-schemas/common";
import {
  addItemInput,
  addSetInput,
  createExerciseInput,
  deleteExerciseInput,
  renameExerciseInput,
  saveSetInput,
  saveSkipReasonsInput,
  skipItemInput,
  startSessionInput,
  updateSessionInput,
} from "#/lib/zod-schemas/gym";
import { workoutInput } from "#/lib/zod-schemas/workout";
import {
  createExerciseRow,
  ensureCatalogExercises,
  importSession,
  lastUsedDates,
} from "./gym.db";
import {
  deleteExercise as deleteExerciseRow,
  renameExercise as renameExerciseRow,
} from "./gym-library.db";
import * as logger from "./gym-session.db";
import { authMiddleware } from "./middleware";

// D-Terra (UI name). The #/db helpers are only used inside handlers, so TanStack Start
// keeps them out of the browser bundle (see gym.db.ts).

/**
 * D-Terra's exercise library: every exercise of the user, A to Z, with its details and
 * the last date it was logged (null = never), so the picker can show recent ones first.
 *
 * Adds any catalog exercise still missing first, so the library always shows all of
 * them, logged or not (e.g. a fresh local DB, or a name just added to the mapping).
 * Idempotent, so it's harmless in a GET even when the router preloads it.
 */
export const listExercises = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context: { userId } }) => {
    await db.transaction((tx) => ensureCatalogExercises(tx, userId));
    const [exercises, lastUsed] = await Promise.all([
      db.query.gymExercise.findMany({
        where: (e, { and, eq, isNull }) =>
          and(eq(e.userId, userId), isNull(e.deletedAt)),
        orderBy: (e, { asc }) => [asc(e.name)],
        columns: {
          id: true,
          name: true,
          trackingType: true,
          source: true,
          instructions: true,
          images: true,
        },
      }),
      lastUsedDates(userId),
    ]);
    return {
      exercises: exercises.map((e) => ({
        ...e,
        lastUsed: lastUsed.get(e.id) ?? null,
        // Catalog names come back if renamed or deleted, so the library won't offer it.
        inCatalog: catalogEntry(e.name) !== null,
      })),
    };
  });

/**
 * A new exercise made mid-workout: just a name and a tracking type. Details come later
 * (T5). A name already in the library (any case) returns that exercise instead, and a
 * catalog name gets the catalog's details.
 */
export const createExercise = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(createExerciseInput)
  .handler(async ({ data, context: { userId } }) => {
    return db.transaction((tx) => createExerciseRow(tx, userId, data));
  });

/**
 * Renames a library exercise. A name another exercise already has asks to merge first
 * (kind "confirm-merge"); sending mergeInto with that exercise's id does it. Rules in
 * src/lib/gym/library-edits.ts.
 */
export const renameExercise = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(renameExerciseInput)
  .handler(async ({ data, context: { userId } }) =>
    renameExerciseRow(userId, data),
  );

/** Deletes a library exercise that no workout uses. */
export const deleteExercise = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(deleteExerciseInput)
  .handler(async ({ data, context: { userId } }) =>
    deleteExerciseRow(userId, data.id),
  );

/** A date's sessions (drafts too), the open one, and the session Repeat would copy. */
export const getGymDay = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(dayInput)
  .handler(async ({ data: { date }, context: { userId } }) => {
    return logger.loadDay(userId, date);
  });

/** One session for the logger, plus "last time" for each of its exercises. */
export const getSession = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(idInput)
  .handler(async ({ data: { id }, context: { userId } }) => {
    const session = await logger.loadSession(db, userId, id);
    if (!session) throw new Error("Session not found");
    const last = await logger.lastTimeFor(
      db,
      userId,
      session.items.map((i) => i.exerciseId),
      { date: session.date, excludeSessionId: session.id },
    );
    return { session, lastTime: Object.fromEntries(last) };
  });

/** Sessions between two dates (inclusive), drafts left out. Newest first. */
export const getSessionRange = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(
    z.object({ from: isoDate, to: isoDate }).refine((v) => v.from <= v.to, {
      message: "`from` must be on or before `to`",
    }),
  )
  .handler(async ({ data, context: { userId } }) => {
    const sessions = await logger.sessionsOn(userId, data);
    return { sessions: sessions.reverse() };
  });

// ── Logger actions: one call each, each in one transaction ───────────────────

export const startSession = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(startSessionInput)
  .handler(async ({ data, context: { userId } }) => {
    return db.transaction((tx) => logger.startSession(tx, userId, data));
  });

export const beginSession = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(idInput)
  .handler(async ({ data: { id }, context: { userId } }) => {
    return db.transaction((tx) => logger.beginSession(tx, userId, id));
  });

export const addItem = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(addItemInput)
  .handler(async ({ data, context: { userId } }) => {
    return db.transaction((tx) => logger.addItem(tx, userId, data));
  });

export const skipItem = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(skipItemInput)
  .handler(async ({ data, context: { userId } }) => {
    return db.transaction((tx) => logger.skipItem(tx, userId, data));
  });

export const saveSet = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(saveSetInput)
  .handler(async ({ data, context: { userId } }) => {
    return db.transaction((tx) => logger.saveSet(tx, userId, data));
  });

export const addSet = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(addSetInput)
  .handler(async ({ data, context: { userId } }) => {
    return db.transaction((tx) => logger.addSet(tx, userId, data));
  });

export const removeSet = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(idInput)
  .handler(async ({ data: { id }, context: { userId } }) => {
    return db.transaction((tx) => logger.removeSet(tx, userId, id));
  });

export const updateSession = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(updateSessionInput)
  .handler(async ({ data, context: { userId } }) => {
    return db.transaction((tx) => logger.updateSession(tx, userId, data));
  });

export const submitSession = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(idInput)
  .handler(async ({ data: { id }, context: { userId } }) => {
    return db.transaction((tx) => logger.submitSession(tx, userId, id));
  });

/** The answers from the review after "Finish workout" (T5). */
export const saveSkipReasons = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(saveSkipReasonsInput)
  .handler(async ({ data, context: { userId } }) => {
    return db.transaction((tx) => logger.saveSkipReasons(tx, userId, data));
  });

export const deleteSession = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(idInput)
  .handler(async ({ data: { id }, context: { userId } }) => {
    return db.transaction((tx) => logger.deleteSession(tx, userId, id));
  });

// ── Strong import ────────────────────────────────────────────────────────────

const MAX_IMPORT = 50;

type ImportedLabel = { date: string; title: string | null };

/**
 * Import workouts from text copied out of the Strong app, as submitted sessions.
 *
 * Takes the raw text, not parsed objects: the server parses it again with the same
 * parser, so nothing built in the browser is trusted. Times are read in APP_TIMEZONE.
 *
 * Each workout is saved on its own (one bad workout doesn't block the rest).
 * Already-imported ones (same Strong link) are skipped, not duplicated.
 */
export const importStrongWorkouts = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ text: z.string().max(200_000) }))
  .handler(async ({ data: { text }, context: { userId } }) => {
    const { workouts, warnings } = parseStrongExport(text);
    if (workouts.length > MAX_IMPORT) {
      throw new Error(`Too many workouts at once (max ${MAX_IMPORT})`);
    }

    const imported: (ImportedLabel & { id: string })[] = [];
    const skipped: ImportedLabel[] = [];
    const failed: (ImportedLabel & { reason: string })[] = [];

    for (const parsed of workouts) {
      const label = { date: parsed.date, title: parsed.title };

      // Same value rules as before T2 (e.g. RPE 1–10, reps ≤ 1000).
      const result = workoutInput.safeParse(
        toWorkoutInput(parsed, env.APP_TIMEZONE),
      );
      if (!result.success) {
        failed.push({ ...label, reason: result.error.issues[0].message });
        continue;
      }
      const { date, title, startedAt, durationMin, notes, sourceUrl, sets } =
        result.data;

      const saved = await db.transaction((tx) =>
        importSession(
          tx,
          userId,
          { date, title, startedAt, durationMin, notes, sourceUrl },
          sets,
        ),
      );
      if (saved) imported.push({ ...label, id: saved.id });
      else skipped.push(label);
    }

    return { imported, skipped, failed, warnings };
  });
