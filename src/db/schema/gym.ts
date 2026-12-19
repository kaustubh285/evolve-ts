// D-Terra (UI name). Tables keep the functional `gym_` prefix.
//
// exercise → the library (one row per Strong name; equipment variants stay separate)
// session  → one workout (a coach draft, a repeat, or logged by hand)
// session_item → one exercise in a session, in order
// set      → one set of an item: today's target and what actually happened
//
// Ids default to random, but inputs may send their own UUID so the phone can create
// rows offline (T4).

import { relations, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  check,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  GYM_EXERCISE_SOURCES,
  GYM_ITEM_STATUSES,
  GYM_SESSION_SOURCES,
  GYM_SESSION_STATUSES,
  GYM_TRACKING_TYPES,
} from "../../lib/zod-schemas/gym";
import {
  base,
  createdAt,
  day,
  deletedAt,
  id,
  updatedAt,
} from "../schema-helper";
import { user } from "./auth";
import { workout } from "./workouts";

export const gymTrackingType = pgEnum("gym_tracking_type", GYM_TRACKING_TYPES);
export const gymExerciseSource = pgEnum(
  "gym_exercise_source",
  GYM_EXERCISE_SOURCES,
);
export const gymSessionStatus = pgEnum(
  "gym_session_status",
  GYM_SESSION_STATUSES,
);
export const gymSessionSource = pgEnum(
  "gym_session_source",
  GYM_SESSION_SOURCES,
);
export const gymItemStatus = pgEnum("gym_item_status", GYM_ITEM_STATUSES);

export const gymExercise = pgTable(
  "gym_exercise",
  {
    ...base(),
    // The full Strong name, equipment included: "Bicep Curl (Dumbbell)".
    name: text().notNull(),
    trackingType: gymTrackingType().notNull(),

    // Library details. source null = not filled in yet (e.g. created mid-workout).
    source: gymExerciseSource(),
    externalId: text(), // free-exercise-db id, when source = imported
    instructions: text().array().notNull().default(sql`'{}'::text[]`),
    images: text().array().notNull().default(sql`'{}'::text[]`), // served paths, 0 or 2
  },
  (t) => [
    // lower(name): case doesn't make a different exercise (see lib/gym/legacy.ts nameKey).
    uniqueIndex("gym_exercise_user_name_uq")
      .on(t.userId, sql`lower(${t.name})`)
      .where(sql`${t.deletedAt} is null`),
  ],
);

export const gymSession = pgTable(
  "gym_session",
  {
    ...base(),
    date: day(),
    status: gymSessionStatus().notNull().default("draft"),
    source: gymSessionSource().notNull().default("manual"),
    title: text(),
    startedAt: timestamp({ withTimezone: true }),
    submittedAt: timestamp({ withTimezone: true }),
    durationMin: integer(),
    quality: integer(), // 1–5
    notes: text(), // mine, editable in the logger
    // The coach's reasoning for the whole workout (T3b): what it looked at and why this
    // plan. Read-only in D-Terra; history returns it so the next plan can build on it.
    coachNote: text(),

    // Where it was imported from (Strong share link). Lets a re-paste skip duplicates.
    sourceUrl: text(),
    // The coach's retry key (T3b, gym_create_workout). The same key twice returns the
    // session the first call made instead of making another.
    idempotencyKey: text(),
    // What that first call asked for (lib/gym/coach-plan.ts planFingerprint): the same
    // key with a different plan is refused instead of returning the old session.
    idempotencyFingerprint: text(),

    // The old `workout` row this session was copied from (patch 0002 and the T1 mirror).
    // Nothing writes it since T2. Goes away when the old tables are dropped.
    legacyWorkoutId: uuid().references(() => workout.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    index("gym_session_user_date_idx").on(t.userId, t.date),
    uniqueIndex("gym_session_legacy_workout_uq")
      .on(t.legacyWorkoutId)
      .where(sql`${t.legacyWorkoutId} is not null`),
    // Partial: deleting an imported session allows importing it again.
    uniqueIndex("gym_session_user_source_url_uq")
      .on(t.userId, t.sourceUrl)
      .where(sql`${t.deletedAt} is null and ${t.sourceUrl} is not null`),
    uniqueIndex("gym_session_user_idempotency_key_uq")
      .on(t.userId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    check("gym_session_duration_positive", sql`${t.durationMin} > 0`),
    check("gym_session_quality_range", sql`${t.quality} between 1 and 5`),
  ],
);

export const gymSessionItem = pgTable(
  "gym_session_item",
  {
    id: id(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
    sessionId: uuid()
      .notNull()
      .references(() => gymSession.id, { onDelete: "cascade" }),
    // Blocks deleting an exercise that items still use. A hand-written line at the end
    // of migration 0008 (Drizzle can't express it) makes this FK DEFERRABLE INITIALLY
    // DEFERRED, so deleting a user, which cascades to exercises and sessions along
    // separate paths, can finish. Must stay NO ACTION: a RESTRICT FK can't be deferred.
    exerciseId: uuid()
      .notNull()
      .references(() => gymExercise.id, { onDelete: "no action" }),

    position: integer().notNull(), // order within the session
    // Default stays "done" (history rows). The logger always sets it: see GYM_ITEM_STATUSES.
    status: gymItemStatus().notNull().default("done"),
    // A swap: the item this one replaced (that one has status "swapped").
    replacesItemId: uuid().references((): AnyPgColumn => gymSessionItem.id, {
      onDelete: "set null",
    }),
    skipReason: text(),
    coachNote: text(),
    // Set when a library merge moved this item off another exercise (that one is
    // soft-deleted): the way back from a wrong merge. The latest merge only.
    mergedFromExerciseId: uuid().references(() => gymExercise.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    index("gym_session_item_session_idx").on(t.sessionId, t.position),
    index("gym_session_item_exercise_idx").on(t.exerciseId),
  ],
);

const kg = () => numeric({ precision: 6, scale: 2, mode: "number" });

export const gymSet = pgTable(
  "gym_set",
  {
    id: id(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
    itemId: uuid()
      .notNull()
      .references(() => gymSessionItem.id, { onDelete: "cascade" }),
    position: integer().notNull(), // order within the item

    // Today's target (from the coach or last time). Null when there was none.
    targetWeightKg: kg(),
    targetReps: integer(),
    targetDistanceM: integer(),
    targetDurationSec: integer(),

    // What actually happened.
    weightKg: kg(),
    reps: integer(),
    distanceM: integer(),
    durationSec: integer(),
    rpe: integer(), // effort 1–10
    completedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index("gym_set_item_idx").on(t.itemId, t.position),
    check("gym_set_rpe_range", sql`${t.rpe} between 1 and 10`),
    check(
      "gym_set_values_not_negative",
      sql`${t.targetReps} >= 0 and ${t.targetDistanceM} >= 0 and ${t.reps} >= 0 and ${t.distanceM} >= 0`,
    ),
    check(
      "gym_set_duration_positive",
      sql`${t.targetDurationSec} > 0 and ${t.durationSec} > 0`,
    ),
  ],
);

export const gymExerciseRelations = relations(gymExercise, ({ one, many }) => ({
  user: one(user, { fields: [gymExercise.userId], references: [user.id] }),
  items: many(gymSessionItem),
}));

export const gymSessionRelations = relations(gymSession, ({ one, many }) => ({
  user: one(user, { fields: [gymSession.userId], references: [user.id] }),
  legacyWorkout: one(workout, {
    fields: [gymSession.legacyWorkoutId],
    references: [workout.id],
  }),
  items: many(gymSessionItem),
}));

export const gymSessionItemRelations = relations(
  gymSessionItem,
  ({ one, many }) => ({
    session: one(gymSession, {
      fields: [gymSessionItem.sessionId],
      references: [gymSession.id],
    }),
    exercise: one(gymExercise, {
      fields: [gymSessionItem.exerciseId],
      references: [gymExercise.id],
    }),
    sets: many(gymSet),
  }),
);

export const gymSetRelations = relations(gymSet, ({ one }) => ({
  item: one(gymSessionItem, {
    fields: [gymSet.itemId],
    references: [gymSessionItem.id],
  }),
}));
