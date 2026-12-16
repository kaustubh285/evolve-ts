-- Hand-written (Drizzle can't declare a deferrable FK). Deleting a user cascades to
-- gym_exercise and gym_session along separate paths; checked straight away, this FK
-- fails when the exercises go before the items. Deferred to commit, the whole cascade
-- finishes first. Deleting an exercise that items still use is still refused.
ALTER TABLE "gym_session_item" ALTER CONSTRAINT "gym_session_item_exercise_id_gym_exercise_id_fk" DEFERRABLE INITIALLY DEFERRED;
