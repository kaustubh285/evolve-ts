# Patches

One-off data changes that must run exactly once per database (backfills, fix-ups).
Schema changes are **migrations** (`bun db:generate`), not patches.

- Name: `NNNN-what-it-does.ts` (next free number). Only files matching that pattern run.
- Export: `export default async function (tx: Tx) { … }` — use `tx`, never `db`, so the
  patch and its "done" record commit together.
- Slow work (AI or other network calls) goes in an optional `export async function prepare()`.
  It runs first, outside the transaction, and must only read; its result is the default
  export's second argument. Keep writes in the default export.
- Runs after migrations on every deploy (`scripts/start.sh`), and locally with
  `bun run patches`. Done patches are listed in the `patches` table and never rerun.
- A failing patch is rolled back and retried on the next run; the app still starts.
- Never edit a patch after it has run anywhere — write a new one instead.
