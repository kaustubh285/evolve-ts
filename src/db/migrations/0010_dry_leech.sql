ALTER TABLE "gym_session_item" DROP CONSTRAINT "gym_session_item_exercise_id_gym_exercise_id_fk";
--> statement-breakpoint
ALTER TABLE "gym_session_item" ADD CONSTRAINT "gym_session_item_exercise_id_gym_exercise_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."gym_exercise"("id") ON DELETE no action ON UPDATE no action;