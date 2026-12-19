// Hand-curated: each exercise in my Strong history → its free-exercise-db entry
// (https://github.com/yuhonas/free-exercise-db, public domain), or a hand-written line
// where there's no good match.
//
// Never import the full dataset. After changing this file, run
//   bun scripts/gym-build-catalog.ts
// to regenerate exercise-catalog.json and the images in public/gym/exercises/.
// Keys are full Strong names, equipment included (see lib/gym/legacy.ts exerciseName).
// Every entry is in the library from the start, logged or not (server/gym.db.ts).

import type { GymTrackingType } from "#/lib/zod-schemas/gym";

// trackingType is set by hand: catalog exercises can be in the library before they've
// ever been logged, so there are no sets to infer it from.
export type ExerciseMapping = { trackingType: GymTrackingType } & (
  | { freeExerciseDbId: string }
  | { instructions: string[] }
);

export const EXERCISE_MAPPING: Record<string, ExerciseMapping> = {
  // Back
  "Iso-Lateral Row (Machine)": {
    trackingType: "weight_reps",
    freeExerciseDbId: "Leverage_Iso_Row",
  },
  "Lat Pulldown (Cable)": {
    trackingType: "weight_reps",
    freeExerciseDbId: "Full_Range-Of-Motion_Lat_Pulldown",
  },
  "Lat Pulldown - Wide Grip (Cable)": {
    trackingType: "weight_reps",
    freeExerciseDbId: "Wide-Grip_Lat_Pulldown",
  },
  "Seated Row (Cable)": {
    trackingType: "weight_reps",
    freeExerciseDbId: "Seated_Cable_Rows",
  },
  "Reverse Fly (Machine)": {
    trackingType: "weight_reps",
    freeExerciseDbId: "Reverse_Machine_Flyes",
  },

  // Chest and shoulders
  "Chest Press (Machine)": {
    trackingType: "weight_reps",
    freeExerciseDbId: "Leverage_Chest_Press",
  },
  // Done on the pec deck machine.
  "Chest Fly": {
    trackingType: "weight_reps",
    freeExerciseDbId: "Butterfly",
  },
  "Overhead Press (Dumbbell)": {
    trackingType: "weight_reps",
    freeExerciseDbId: "Dumbbell_Shoulder_Press",
  },

  // Arms
  "Hammer Curl (Dumbbell)": {
    trackingType: "weight_reps",
    freeExerciseDbId: "Hammer_Curls",
  },
  "Bicep Curl (Barbell)": {
    trackingType: "weight_reps",
    freeExerciseDbId: "Barbell_Curl",
  },
  "Bicep Curl (Cable)": {
    trackingType: "weight_reps",
    freeExerciseDbId: "Standing_Biceps_Cable_Curl",
  },
  "Preacher Curl (Barbell)": {
    trackingType: "weight_reps",
    freeExerciseDbId: "Preacher_Curl",
  },
  "Triceps Pushdown (Cable - Straight Bar)": {
    trackingType: "weight_reps",
    freeExerciseDbId: "Triceps_Pushdown",
  },
  "Skullcrusher (Dumbbell)": {
    trackingType: "weight_reps",
    freeExerciseDbId: "Lying_Dumbbell_Tricep_Extension",
  },

  // Legs
  "Leg Extension (Machine)": {
    trackingType: "weight_reps",
    freeExerciseDbId: "Leg_Extensions",
  },
  // free-exercise-db's Leg Press is the 45° sled, not a seated machine. Same movement.
  "Seated Leg Press (Machine)": {
    trackingType: "weight_reps",
    freeExerciseDbId: "Leg_Press",
  },

  // Cardio
  "Running (Treadmill)": {
    trackingType: "distance_time",
    freeExerciseDbId: "Running_Treadmill",
  },
  "Cycling (Indoor)": {
    trackingType: "distance_time",
    freeExerciseDbId: "Bicycling_Stationary",
  },
  "Rowing (Machine)": {
    trackingType: "distance_time",
    freeExerciseDbId: "Rowing_Stationary",
  },

  // Added by the exercise-details Action (2026-12-19). Check the images in its PR.
  "Chin up ((Assisted))": {
    trackingType: "weight_reps",
    instructions: [
      "Set the assist machine or band so you can do controlled reps, then grip the bar underhand about shoulder-width.",
      "Pull until your chin clears the bar, keeping your shoulders down and core tight.",
      "Lower slowly to full arm extension without dropping or swinging.",
    ],
  },
  // Outdoors. free-exercise-db only has treadmill and trail running, neither the same.
  Running: {
    trackingType: "distance_time",
    instructions: [
      "Warm up with 5 minutes of brisk walking or very easy jogging.",
      "Run at a pace where you can still talk in short sentences, landing softly with your feet under your hips.",
      "Finish with a few minutes of walking, then stretch your calves, hamstrings and quads.",
    ],
  },
  "Seated Overhead Press (Dumbbell)": {
    trackingType: "weight_reps",
    freeExerciseDbId: "Seated_Dumbbell_Press",
  },
};
