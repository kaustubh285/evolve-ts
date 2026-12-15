// Copies the old single-text-box food log and health-event medications into the new
// meal / medication tables. Insert-only: the old columns stay until release 2 drops them.
//
//  - check_in.meal → meal rows, read by the quick-entry parser (the same Haiku call as
//    the spotlight), with "now" set to the end of that day so "yesterday" etc. resolve
//    from that day. The clock time is NOT used for slots or times (inferFromNow: false):
//    a slot comes from the text, the order of the lines and the protein ticks, and only
//    times actually written down are kept; nothing is invented.
//  - Nothing is lost: medicines the parser finds become medication rows, notes are added
//    to the day's notes, and when the parser finds nothing to keep (or its answer is
//    unusable twice), the original text itself becomes snack rows.
//  - proteinAt{Breakfast,Lunch,Dinner}: the user's own ticks beat the AI's guess both
//    ways — ticked → the first meal in that slot has protein; unticked → none in that
//    slot do; never set (or snacks) → the AI's guess stays. So each day keeps its old
//    protein score, except a ticked slot with no meal, which is dropped (decided
//    2026-12-05) and logged.
//  - health_event.medication → one medication row at the event's start time, no AI. Text
//    longer than a medication name may be is shortened, with the full text in its notes.
//
// The AI calls run in prepare(), outside the transaction, a few at a time, each with a
// timeout and retries. API failures (e.g. no ANTHROPIC_API_KEY) fail the patch before
// anything is written; it retries next start. Until it has run, the UI keeps showing the
// old text (see legacy.db.ts), so nothing looks lost in the meantime.
// Every day is logged so the deploy log shows what the AI made of the old text.

import { and, eq, isNull, sql } from "drizzle-orm";
import { db, type Tx } from "#/db";
import { checkIn, healthEvent, meal, medication } from "#/db/schema";
import env from "#/env";
import { zonedDateTime } from "#/lib/dates";
import { PROTEIN_SLOTS } from "#/lib/insights";
import type { ResolvedQuickEntry } from "#/lib/quick-entry";
import { healthEventLabel } from "#/lib/zod-schemas/health-event";
import { MEAL_DESCRIPTION_MAX } from "#/lib/zod-schemas/meal";
import { MEDICATION_NAME_MAX } from "#/lib/zod-schemas/medication";
import { ensureCheckIn } from "#/server/check-in.db";
import { parseQuickEntry, QuickEntryParseError } from "#/server/quick-entry.ai";

type CheckInRow = typeof checkIn.$inferSelect;
type Parse = (
  text: string,
  date: string,
  context: string,
  userId: string,
) => Promise<ResolvedQuickEntry[]>;

/** Each day with old food text, and what the parser made of it (null = unusable answer). */
export type Prepared = {
  days: { day: CheckInRow; parsed: ResolvedQuickEntry[] | null }[];
};

const CONCURRENCY = 4;
const NOTES_MAX = 5000; // checkInInput.notes: longer notes would block the form's autosave

const log = (msg: string) => console.log(`[patch 0001] ${msg}`);

/** What the model should know about an old log that isn't in the text itself. */
function contextFor(day: CheckInRow) {
  const ticked = PROTEIN_SLOTS.filter(
    (slot) =>
      ({
        breakfast: day.proteinAtBreakfast,
        lunch: day.proteinAtLunch,
        dinner: day.proteinAtDinner,
      })[slot] === true,
  );
  return [
    "This is an old free-text food log for this whole day, written at the end of it. It usually has one line or item per meal, in the order eaten: breakfast, then lunch, then dinner, with any snacks in between. Use that order for slots that aren't said.",
    ticked.length
      ? `The user ticked "had protein" at: ${ticked.join(", ")}, so those meals happened.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** Parse one day. A model answer that can't be used is retried once, then null. */
async function parseDay(day: CheckInRow, parse: Parse) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await parse(day.meal ?? "", day.date, contextFor(day), day.userId);
    } catch (e) {
      // API errors (no key, outage) fail the whole patch: nothing is written yet.
      if (!(e instanceof QuickEntryParseError)) throw e;
      log(`${day.date}: unusable model answer (try ${attempt}): ${e.message}`);
    }
  }
  return null;
}

/** Runs `fn` over `items`, at most `n` at a time. Stops starting new ones after a failure. */
async function mapPool<T, R>(
  items: T[],
  n: number,
  fn: (item: T) => Promise<R>,
) {
  const out = new Array<R>(items.length);
  let next = 0;
  let failed = false;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (!failed && next < items.length) {
        const i = next++;
        try {
          out[i] = await fn(items[i]);
        } catch (e) {
          failed = true;
          throw e;
        }
      }
    }),
  );
  return out;
}

/** The original text as snack rows, split at line breaks into pieces a meal can hold. */
export function rawTextChunks(text: string, max = MEAL_DESCRIPTION_MAX) {
  const chunks: string[] = [];
  let current = "";
  for (const line of text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)) {
    for (let piece = line; piece; piece = piece.slice(max)) {
      const part = piece.slice(0, max);
      const joined = current ? `${current}\n${part}` : part;
      if (joined.length <= max) current = joined;
      else {
        chunks.push(current);
        current = part;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/** "Ibuprofen 400mg at 2pm, then…" → at most `max` characters, cut at a word. */
export function shortName(text: string, max = MEDICATION_NAME_MAX) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** Reads the old food logs and parses them. Only reads: runs outside the transaction. */
export async function prepare(parse?: Parse): Promise<Prepared> {
  const run =
    parse ??
    ((text, date, context, userId) =>
      parseQuickEntry(text, {
        // "Now" = the end of that day, so "yesterday" etc. resolve from that day.
        now: zonedDateTime(date, "23:59", env.APP_TIMEZONE),
        defaultDate: date,
        inferFromNow: false,
        context,
        requestOptions: { timeout: 30_000, maxRetries: 4 },
        // An answer with any invalid item is unusable: retried, then kept as the
        // original text, instead of silently writing only the valid part.
        strict: true,
        observability: { feature: "meal-backfill-parse", distinctId: userId },
      }));

  const days = await db
    .select()
    .from(checkIn)
    .where(
      and(
        isNull(checkIn.deletedAt),
        sql`coalesce(trim(${checkIn.meal}), '') <> ''`,
      ),
    )
    .orderBy(checkIn.date);

  log(`parsing ${days.length} days, ${CONCURRENCY} at a time`);
  const parsed = await mapPool(days, CONCURRENCY, (day) => parseDay(day, run));
  return { days: days.map((day, i) => ({ day, parsed: parsed[i] })) };
}

export async function write(tx: Tx, { days }: Prepared) {
  // ── Meals (and whatever else the parser found in the food box) ────────────
  let mealCount = 0;
  let keptAsText = 0;
  for (const { day, parsed } of days) {
    const items = parsed ?? [];
    const meals = items.flatMap((e) => (e.kind === "meal" ? [e] : []));
    const meds = items.flatMap((e) => (e.kind === "medication" ? [e] : []));
    const notes = items.flatMap((e) => (e.kind === "note" ? [e.text] : []));
    const ignored = items.filter(
      (e) => !["meal", "medication", "note"].includes(e.kind),
    );

    const rows = meals.map((m) => ({
      userId: day.userId,
      date: m.date,
      slot: m.slot,
      eatenAt: m.eatenAt ?? null,
      description: m.description,
      hasProtein: m.hasProtein ?? null,
    }));

    // Notes go into the day's notes, unless that would make them too long to save.
    const addedNotes = notes.join("\n");
    const notesFit =
      !addedNotes ||
      (day.notes ? day.notes.length + 1 : 0) + addedNotes.length <= NOTES_MAX;
    if (addedNotes && notesFit) {
      await tx
        .update(checkIn)
        .set({
          notes: sql`concat_ws(${"\n"}::text, nullif(${checkIn.notes}, ''), ${addedNotes}::text)`,
        })
        .where(eq(checkIn.id, day.id));
    }

    // Nothing usable kept → the original text itself, so it isn't lost.
    const asText =
      rows.length === 0 && meds.length === 0 && (!addedNotes || !notesFit);
    if (asText) {
      keptAsText++;
      for (const description of rawTextChunks(day.meal ?? ""))
        rows.push({
          userId: day.userId,
          date: day.date,
          slot: "snack",
          eatenAt: null,
          description,
          hasProtein: null,
        });
    }

    // The old ticks win over the AI's guess (see the top of the file).
    const flags = {
      breakfast: day.proteinAtBreakfast,
      lunch: day.proteinAtLunch,
      dinner: day.proteinAtDinner,
    };
    const dropped: string[] = [];
    for (const slot of PROTEIN_SLOTS) {
      const inSlot = rows.filter((r) => r.slot === slot);
      if (flags[slot] === true) {
        if (inSlot[0]) inSlot[0].hasProtein = true;
        else dropped.push(slot);
      } else if (flags[slot] === false) {
        for (const r of inSlot) r.hasProtein = false;
      }
    }

    if (rows.length > 0) await tx.insert(meal).values(rows);
    if (meds.length > 0)
      await tx.insert(medication).values(
        meds.map((m) => ({
          userId: day.userId,
          date: m.date,
          takenAt: m.takenAt ?? null,
          name: m.name,
          dose: m.dose ?? null,
          notes: "From the old food log",
        })),
      );
    // A meal the parser put on another day ("kal raat…") still needs that day's check-in.
    for (const date of new Set([...rows, ...meds].map((r) => r.date)))
      if (date !== day.date) await ensureCheckIn(tx, day.userId, date);
    mealCount += rows.length;

    log(
      `${day.date}: ${JSON.stringify(day.meal)} → ${
        [
          ...rows.map(
            (r) =>
              `${r.slot}: ${r.description}${r.hasProtein ? " (protein)" : ""}`,
          ),
          ...meds.map((m) => `medication: ${m.name}`),
          ...(addedNotes && notesFit ? [`notes: ${addedNotes}`] : []),
        ].join(" | ") || "nothing"
      }${asText ? " · kept as the original text" : ""}${
        dropped.length
          ? ` · protein tick dropped (no meal): ${dropped.join(", ")}`
          : ""
      }${ignored.length ? ` · ignored: ${JSON.stringify(ignored)}` : ""}`,
    );
  }

  // ── Medications from health events ───────────────────────────────────────
  const events = await tx
    .select()
    .from(healthEvent)
    .where(
      and(
        isNull(healthEvent.deletedAt),
        sql`coalesce(trim(${healthEvent.medication}), '') <> ''`,
      ),
    );
  if (events.length > 0) {
    await tx.insert(medication).values(
      events.map((e) => {
        const text = (e.medication ?? "").trim();
        const from = `From a ${healthEventLabel(e.type).toLowerCase()} event`;
        const name = shortName(text);
        return {
          userId: e.userId,
          date: e.date,
          takenAt: e.startedAt,
          name,
          // Too long for a name (the old box took 500 characters): the full text goes here.
          notes: name === text ? from : `${from}. In full: ${text}`,
        };
      }),
    );
  }
  for (const e of events)
    log(`${e.date}: medication "${e.medication}" (${e.type})`);

  log(
    `done: ${mealCount} meals from ${days.length} days (${keptAsText} kept as the original text), ${events.length} medications from health events`,
  );
}

export default async function (tx: Tx, prepared: Prepared) {
  await write(tx, prepared);
}
