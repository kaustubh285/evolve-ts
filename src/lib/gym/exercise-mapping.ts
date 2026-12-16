// Hand-curated: each exercise in my Strong history → its free-exercise-db entry
// (https://github.com/yuhonas/free-exercise-db, public domain), or a hand-written line
// where there's no good match.
//
// Never import the full dataset. After changing this file, run
//   bun scripts/gym-build-catalog.ts
// to regenerate exercise-catalog.json and the images in public/gym/exercises/.
// Keys are full Strong names, equipment included (see lib/gym/legacy.ts exerciseName).

export type ExerciseMapping =
  | { freeExerciseDbId: string }
  | { instructions: string[] };

export const EXERCISE_MAPPING: Record<string, ExerciseMapping> = {
  // Back
  "Iso-Lateral Row (Machine)": { freeExerciseDbId: "Leverage_Iso_Row" },
  "Lat Pulldown (Cable)": {
    freeExerciseDbId: "Full_Range-Of-Motion_Lat_Pulldown",
  },
  "Lat Pulldown - Wide Grip (Cable)": {
    freeExerciseDbId: "Wide-Grip_Lat_Pulldown",
  },
  "Seated Row (Cable)": { freeExerciseDbId: "Seated_Cable_Rows" },
  "Reverse Fly (Machine)": { freeExerciseDbId: "Reverse_Machine_Flyes" },

  // Chest and shoulders
  "Chest Press (Machine)": { freeExerciseDbId: "Leverage_Chest_Press" },
  "Chest Fly": { freeExerciseDbId: "Butterfly" }, // done on the pec deck machine
  "Overhead Press (Dumbbell)": { freeExerciseDbId: "Dumbbell_Shoulder_Press" },

  // Arms
  "Hammer Curl (Dumbbell)": { freeExerciseDbId: "Hammer_Curls" },
  "Bicep Curl (Barbell)": { freeExerciseDbId: "Barbell_Curl" },
  "Bicep Curl (Cable)": { freeExerciseDbId: "Standing_Biceps_Cable_Curl" },
  "Preacher Curl (Barbell)": { freeExerciseDbId: "Preacher_Curl" },
  "Triceps Pushdown (Cable - Straight Bar)": {
    freeExerciseDbId: "Triceps_Pushdown",
  },
  "Skullcrusher (Dumbbell)": {
    freeExerciseDbId: "Lying_Dumbbell_Tricep_Extension",
  },

  // Legs
  "Leg Extension (Machine)": { freeExerciseDbId: "Leg_Extensions" },
  // free-exercise-db's Leg Press is the 45° sled, not a seated machine. Same movement.
  "Seated Leg Press (Machine)": { freeExerciseDbId: "Leg_Press" },

  // Cardio
  "Running (Treadmill)": { freeExerciseDbId: "Running_Treadmill" },
  "Cycling (Indoor)": { freeExerciseDbId: "Bicycling_Stationary" },
  "Rowing (Machine)": { freeExerciseDbId: "Rowing_Stationary" },
};
