import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

// One row per one-off data patch that has run (see scripts/patch.ts and src/patches/).
// The runner skips any patch whose name is already here. Not user data: no userId.
export const patches = pgTable("patches", {
  name: text().primaryKey(), // file name without extension: "0001-backfill-meals"
  ranAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
