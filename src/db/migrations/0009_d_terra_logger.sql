ALTER TYPE "public"."gym_item_status" ADD VALUE 'planned';--> statement-breakpoint
ALTER TABLE "gym_session" ADD COLUMN "source_url" text;--> statement-breakpoint
ALTER TABLE "gym_session_item" ADD COLUMN "replaces_item_id" uuid;--> statement-breakpoint
ALTER TABLE "gym_session_item" ADD CONSTRAINT "gym_session_item_replaces_item_id_gym_session_item_id_fk" FOREIGN KEY ("replaces_item_id") REFERENCES "public"."gym_session_item"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gym_session_user_source_url_uq" ON "gym_session" USING btree ("user_id","source_url") WHERE "gym_session"."deleted_at" is null and "gym_session"."source_url" is not null;--> statement-breakpoint
-- Hand-written: Strong imports dedupe on gym_session.source_url from T2 on, so copy each
-- imported workout's link onto the session patch 0002 (or the T1 mirror) made from it.
-- Deleted workouts' sessions were soft-deleted with them, so the partial index can't clash.
UPDATE "gym_session" SET "source_url" = "workout"."source_url"
FROM "workout"
WHERE "gym_session"."legacy_workout_id" = "workout"."id"
  AND "workout"."source_url" IS NOT NULL
  AND "workout"."deleted_at" IS NULL;
