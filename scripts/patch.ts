// Runs one-off data patches once each. Runs after migrations on every container start
// (scripts/start.sh); locally: `bun run patches`.
//
// A patch is a file in src/patches/ named NNNN-what-it-does.ts that default-exports
// `async (tx: Tx, prepared) => void`. Every patch not yet in the `patches` table runs, in
// name order, inside its own transaction together with its row in `patches` — so it either
// fully applies and is recorded, or neither (and it's retried next run).
//
// Slow work (e.g. AI calls) goes in an optional `export async function prepare()`, which
// runs first, OUTSIDE the transaction, and must only read. Its result is passed to the
// default export as `prepared`. So no transaction stays open across network calls, and
// the write itself is quick.
//
// In the Docker image each patch is bundled on its own into PATCHES_DIR as NNNN-….mjs,
// so the names here match the src/ file names without their extension.

import { readdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { db, type Tx } from "#/db";
import { patches } from "#/db/schema";
import { flushAiEvents } from "#/server/ai";

const dir = process.env.PATCHES_DIR ?? "./src/patches";
// Only NNNN-name files are patches; anything else in the folder (README, helpers) isn't.
const PATCH_FILE = /^(\d{4}-[\w-]+)\.(ts|mjs)$/;

const files = (await readdir(dir).catch(() => []))
  .flatMap((file) => {
    const m = PATCH_FILE.exec(file);
    return m ? [{ name: m[1], file }] : [];
  })
  .sort((a, b) => a.name.localeCompare(b.name));

const done = new Set(
  (await db.select({ name: patches.name }).from(patches)).map((r) => r.name),
);
const todo = files.filter((f) => !done.has(f.name));

if (todo.length === 0) {
  console.log("[patch] nothing to run");
  process.exit(0);
}

for (const { name, file } of todo) {
  const started = Date.now();
  try {
    const mod: {
      default: (tx: Tx, prepared: unknown) => Promise<void>;
      prepare?: () => Promise<unknown>;
    } = await import(pathToFileURL(path.resolve(dir, file)).href);
    const prepared = mod.prepare ? await mod.prepare() : undefined;
    const ran = await db.transaction(async (tx) => {
      // Claim it first. If another runner got there, the insert waits for it, then
      // conflicts and returns nothing → skip instead of running the patch twice.
      const [claimed] = await tx
        .insert(patches)
        .values({ name })
        .onConflictDoNothing()
        .returning();
      if (!claimed) return false;
      await mod.default(tx, prepared);
      return true;
    });
    console.log(
      ran
        ? `[patch] ${name} done (${Date.now() - started} ms)`
        : `[patch] ${name} was already done — skipped`,
    );
  } catch (e) {
    // Rolled back, so not recorded: it runs again next time. Stop here — later
    // patches may depend on this one. start.sh still starts the app.
    console.error(`[patch] ${name} FAILED, will retry next run:`, e);
    await flushAiEvents();
    process.exit(1);
  }
}
// Patches may call AI: send those events before exiting. Done here, once, not in each
// patch — flushing stops the shared PostHog client for the rest of the run.
await flushAiEvents();
process.exit(0); // the pg pool would otherwise keep the process alive
