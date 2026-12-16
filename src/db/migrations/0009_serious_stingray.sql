ALTER TABLE "gym_session" ADD COLUMN "quality" integer;--> statement-breakpoint
ALTER TABLE "gym_session" ADD CONSTRAINT "gym_session_quality_range" CHECK ("gym_session"."quality" between 1 and 5);