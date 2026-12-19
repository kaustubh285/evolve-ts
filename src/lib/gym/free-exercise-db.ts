// Where exercise details come from: free-exercise-db (public domain), pinned to one
// commit so every catalog build and every exercise-details run reads the same text and
// images, and a change upstream only arrives when this line changes (in a reviewed PR).
// To move to a newer commit: update the SHA, run `bun scripts/gym-build-catalog.ts`, and
// check the diff of exercise-catalog.json and public/gym/exercises/.

export const FREE_EXERCISE_DB_COMMIT =
  "55d96380dc984af875228fb4ba576855584e67d9";

export const FREE_EXERCISE_DB = `https://raw.githubusercontent.com/yuhonas/free-exercise-db/${FREE_EXERCISE_DB_COMMIT}`;
