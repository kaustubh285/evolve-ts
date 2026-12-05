// Copies the old single-text-box food log and health-event medications into the new
// meal / medication tables. Insert-only: the old columns stay until release 2 drops them.
//
//  - check_in.meal → meal rows, read by the quick-entry parser (the same Haiku call as
//    the spotlight), with "now" set to the end of that day so it lands on that day.
//    Only times actually written down are kept; nothing is invented.
//  - proteinAt{Breakfast,Lunch,Dinner}: the user's own ticks beat the AI's guess both
//    ways — ticked → the first meal in that slot has protein; unticked → none in that
//    slot do; never set (or snacks) → the AI's guess stays. So each day keeps its old
//    protein score, except a ticked slot with no meal, which is dropped (decided
//    2026-12-05) and logged.
//  - health_event.medication → one medication row (name = the old text, at the event's
//    start time), no AI.
//
// Every day is logged so the deploy log shows what the AI made of the old text.
// Any failure (e.g. no ANTHROPIC_API_KEY) rolls the whole patch back; it retries next start.

import { and, isNull, sql } from "drizzle-orm";
import type { Tx } from "#/db";
import { checkIn, healthEvent, meal, medication } from "#/db/schema";
import env from "#/env";
import { zonedDateTime } from "#/lib/dates";
import { PROTEIN_SLOTS } from "#/lib/insights";
import type { ResolvedQuickEntry } from "#/lib/quick-entry";
import { healthEventLabel } from "#/lib/zod-schemas/health-event";
import { parseQuickEntry } from "#/server/quick-entry.ai";

type Parse = (text: string, date: string) => Promise<ResolvedQuickEntry[]>;

const log = (msg: string) => console.log(`[patch 0001] ${msg}`);

export async function backfill(tx: Tx, parse: Parse) {
  // ── Meals ────────────────────────────────────────────────────────────────
  const days = await tx
    .select()
    .from(checkIn)
    .where(
      and(
        isNull(checkIn.deletedAt),
        sql`coalesce(trim(${checkIn.meal}), '') <> ''`,
      ),
    )
    .orderBy(checkIn.date);

  let mealCount = 0;
  for (const day of days) {
    const parsed = (await parse(day.meal ?? "", day.date)).flatMap((e) =>
      e.kind === "meal" ? [e] : [],
    );

    const rows = parsed.map((m) => ({
      userId: day.userId,
      date: m.date,
      slot: m.slot,
      eatenAt: m.eatenAt ?? null,
      description: m.description,
      hasProtein: m.hasProtein ?? null,
    }));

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
    mealCount += rows.length;
    log(
      `${day.date}: ${JSON.stringify(day.meal)} → ${
        rows
          .map(
            (r) =>
              `${r.slot}: ${r.description}${r.hasProtein ? " (protein)" : ""}`,
          )
          .join(" | ") || "no meals"
      }${dropped.length ? ` · protein tick dropped (no meal): ${dropped.join(", ")}` : ""}`,
    );
  }

  // ── Medications ──────────────────────────────────────────────────────────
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
      events.map((e) => ({
        userId: e.userId,
        date: e.date,
        takenAt: e.startedAt,
        name: (e.medication ?? "").trim(),
        notes: `From a ${healthEventLabel(e.type).toLowerCase()} event`,
      })),
    );
  }
  for (const e of events)
    log(`${e.date}: medication "${e.medication}" (${e.type})`);

  log(
    `done: ${mealCount} meals from ${days.length} days, ${events.length} medications`,
  );
}

export default async function (tx: Tx) {
  await backfill(tx, (text, date) =>
    parseQuickEntry(text, {
      // "Now" = the end of that day, so everything resolves onto that day.
      now: zonedDateTime(date, "23:59", env.APP_TIMEZONE),
      defaultDate: date,
    }),
  );
}
