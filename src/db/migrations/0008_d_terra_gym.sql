CREATE TYPE "public"."gym_exercise_source" AS ENUM('imported', 'hand_written');--> statement-breakpoint
CREATE TYPE "public"."gym_item_status" AS ENUM('done', 'skipped', 'swapped', 'added');--> statement-breakpoint
CREATE TYPE "public"."gym_session_source" AS ENUM('coach', 'repeat', 'manual');--> statement-breakpoint
CREATE TYPE "public"."gym_session_status" AS ENUM('draft', 'in_progress', 'submitted');--> statement-breakpoint
CREATE TYPE "public"."gym_tracking_type" AS ENUM('weight_reps', 'distance_time', 'time', 'reps');--> statement-breakpoint
CREATE TABLE "gym_exercise" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"name" text NOT NULL,
	"tracking_type" "gym_tracking_type" NOT NULL,
	"source" "gym_exercise_source",
	"external_id" text,
	"instructions" text[] DEFAULT '{}'::text[] NOT NULL,
	"images" text[] DEFAULT '{}'::text[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gym_session" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"date" date NOT NULL,
	"status" "gym_session_status" DEFAULT 'draft' NOT NULL,
	"source" "gym_session_source" DEFAULT 'manual' NOT NULL,
	"title" text,
	"started_at" timestamp with time zone,
	"submitted_at" timestamp with time zone,
	"duration_min" integer,
	"quality" integer,
	"notes" text,
	"legacy_workout_id" uuid,
	CONSTRAINT "gym_session_duration_positive" CHECK ("gym_session"."duration_min" > 0),
	CONSTRAINT "gym_session_quality_range" CHECK ("gym_session"."quality" between 1 and 5)
);
--> statement-breakpoint
CREATE TABLE "gym_session_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"session_id" uuid NOT NULL,
	"exercise_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"status" "gym_item_status" DEFAULT 'done' NOT NULL,
	"skip_reason" text,
	"coach_note" text
);
--> statement-breakpoint
CREATE TABLE "gym_set" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"item_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"target_weight_kg" numeric(6, 2),
	"target_reps" integer,
	"target_distance_m" integer,
	"target_duration_sec" integer,
	"weight_kg" numeric(6, 2),
	"reps" integer,
	"distance_m" integer,
	"duration_sec" integer,
	"rpe" integer,
	"completed_at" timestamp with time zone,
	CONSTRAINT "gym_set_rpe_range" CHECK ("gym_set"."rpe" between 1 and 10),
	CONSTRAINT "gym_set_values_not_negative" CHECK ("gym_set"."target_reps" >= 0 and "gym_set"."target_distance_m" >= 0 and "gym_set"."reps" >= 0 and "gym_set"."distance_m" >= 0),
	CONSTRAINT "gym_set_duration_positive" CHECK ("gym_set"."target_duration_sec" > 0 and "gym_set"."duration_sec" > 0)
);
--> statement-breakpoint
ALTER TABLE "gym_exercise" ADD CONSTRAINT "gym_exercise_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gym_session" ADD CONSTRAINT "gym_session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gym_session" ADD CONSTRAINT "gym_session_legacy_workout_id_workout_id_fk" FOREIGN KEY ("legacy_workout_id") REFERENCES "public"."workout"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gym_session_item" ADD CONSTRAINT "gym_session_item_session_id_gym_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."gym_session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gym_session_item" ADD CONSTRAINT "gym_session_item_exercise_id_gym_exercise_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."gym_exercise"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gym_set" ADD CONSTRAINT "gym_set_item_id_gym_session_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."gym_session_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gym_exercise_user_name_uq" ON "gym_exercise" USING btree ("user_id",lower("name")) WHERE "gym_exercise"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "gym_session_user_date_idx" ON "gym_session" USING btree ("user_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "gym_session_legacy_workout_uq" ON "gym_session" USING btree ("legacy_workout_id") WHERE "gym_session"."legacy_workout_id" is not null;--> statement-breakpoint
CREATE INDEX "gym_session_item_session_idx" ON "gym_session_item" USING btree ("session_id","position");--> statement-breakpoint
CREATE INDEX "gym_session_item_exercise_idx" ON "gym_session_item" USING btree ("exercise_id");--> statement-breakpoint
CREATE INDEX "gym_set_item_idx" ON "gym_set" USING btree ("item_id","position");--> statement-breakpoint
-- Hand-written (Drizzle can't declare a deferrable FK). Deleting a user cascades to
-- gym_exercise and gym_session along separate paths; checked straight away, this FK
-- fails when the exercises go before the items. Deferred to commit, the whole cascade
-- finishes first. Deleting an exercise that items still use is still refused.
ALTER TABLE "gym_session_item" ALTER CONSTRAINT "gym_session_item_exercise_id_gym_exercise_id_fk" DEFERRABLE INITIALLY DEFERRED;
