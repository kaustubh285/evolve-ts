// Pure helpers for the exercise-details Action (scripts/exercise-details.ts): which
// free-exercise-db entries could match a new exercise, whether Claude's pick is allowed,
// and how a pick is written into exercise-mapping.ts. No network, so tests cover them.

import type { GymTrackingType } from "#/lib/zod-schemas/gym";

/** The fields of a free-exercise-db entry the matching uses. */
export type FreeExercise = {
  id: string;
  name: string;
  equipment: string | null;
  category?: string;
  instructions: string[];
};

/** One decision for the mapping: a free-exercise-db id, or hand-written lines. */
export type MappingEntry = { name: string; trackingType: GymTrackingType } & (
  | { freeExerciseDbId: string }
  | { instructions: string[] }
);

/**
 * Names that can go into the mapping file and a PR title: letters, digits, spaces and
 * the punctuation exercise names use. Anything else (newlines, quotes, backticks,
 * markup) is skipped, not cleaned up.
 */
export function isExerciseName(name: string): boolean {
  return (
    name.length >= 2 &&
    name.length <= 100 &&
    name === name.trim() &&
    /^[\p{L}\p{N}][\p{L}\p{N} ()\-'.,/&+°]*$/u.test(name)
  );
}

/** "Goblet Squat (Kettlebell)" → { base: "Goblet Squat", equipment: "kettlebell" } */
function splitName(name: string) {
  const m = name.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
  return m
    ? { base: m[1] as string, equipment: (m[2] as string).toLowerCase() }
    : { base: name, equipment: null };
}

const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

function bigrams(s: string) {
  const out = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const b = s.slice(i, i + 2);
    out.set(b, (out.get(b) ?? 0) + 1);
  }
  return out;
}

/** Sørensen–Dice on letter pairs: "Push Up" and "Pushups" score high, order matters little. */
function dice(a: string, b: string) {
  const [x, y] = [bigrams(squash(a)), bigrams(squash(b))];
  let shared = 0;
  let total = 0;
  for (const n of x.values()) total += n;
  for (const n of y.values()) total += n;
  for (const [k, n] of x) shared += Math.min(n, y.get(k) ?? 0);
  return total === 0 ? 0 : (2 * shared) / total;
}

/** Whether a free-exercise-db equipment value fits the name's (bracketed) equipment. */
function sameEquipment(ours: string | null, theirs: string | null) {
  if (!theirs) return false;
  const t = theirs.toLowerCase();
  if (ours === null) return t === "body only";
  return ours.split(/[\s-]+/).some((w) => w.length > 2 && t.includes(w));
}

/**
 * The `n` entries that look most like `name`, best first: name similarity, plus a little
 * for matching equipment. Only a shortlist: Claude decides, from these alone.
 */
export function rankCandidates(
  name: string,
  all: FreeExercise[],
  n = 8,
): FreeExercise[] {
  const { base, equipment } = splitName(name);
  return all
    .map((ex) => ({
      ex,
      score:
        Math.max(dice(name, ex.name), dice(base, ex.name)) +
        (sameEquipment(equipment, ex.equipment) ? 0.15 : 0),
    }))
    .sort((a, b) => b.score - a.score || a.ex.id.localeCompare(b.ex.id))
    .slice(0, n)
    .map((s) => s.ex);
}

/** Claude's answer for one exercise, before it's checked. */
export type Pick = { match: string; instructions: string[] };

/**
 * Turns Claude's pick into a mapping entry, or a reason it can't be used. A match must
 * be one of the candidates it was shown; otherwise 2 to 4 short hand-written lines.
 */
export function checkPick(
  exercise: { name: string; trackingType: GymTrackingType },
  candidates: FreeExercise[],
  pick: Pick | undefined,
): MappingEntry | string {
  if (!pick) return "no answer for it";
  if (pick.match !== "") {
    return candidates.some((c) => c.id === pick.match)
      ? { ...exercise, freeExerciseDbId: pick.match }
      : `"${pick.match}" isn't one of its candidates`;
  }
  const lines = pick.instructions.map((l) => l.trim());
  if (lines.length < 2 || lines.length > 4)
    return `${lines.length} instruction lines (needs 2 to 4)`;
  if (lines.some((l) => l.length < 10 || l.length > 240 || /[\r\n]/.test(l)))
    return "an instruction line is too short, too long or has a line break";
  return { ...exercise, instructions: lines };
}

/**
 * exercise-mapping.ts with `entries` added at the end, under one comment. Values go in
 * through JSON.stringify, so a name can only ever be a string in the file. Throws if the
 * file's shape isn't recognised (the closing `};` of EXERCISE_MAPPING).
 */
export function addMappingEntries(
  source: string,
  entries: MappingEntry[],
  date: string,
): string {
  const end = source.lastIndexOf("\n};");
  if (end === -1 || !source.includes("export const EXERCISE_MAPPING"))
    throw new Error(
      "exercise-mapping.ts doesn't end with EXERCISE_MAPPING's };",
    );
  const q = JSON.stringify;
  const blocks = entries.map((e) => {
    const detail =
      "freeExerciseDbId" in e
        ? `    freeExerciseDbId: ${q(e.freeExerciseDbId)},`
        : `    instructions: [\n${e.instructions.map((l) => `      ${q(l)},`).join("\n")}\n    ],`;
    return `  ${q(e.name)}: {\n    trackingType: ${q(e.trackingType)},\n${detail}\n  },`;
  });
  const header = `\n\n  // Added by the exercise-details Action (${date}). Check the images in its PR.`;
  return `${source.slice(0, end)}${header}\n${blocks.join("\n")}${source.slice(end)}`;
}

/**
 * Up to `n` items, a different window each day (`day` = days since 1970), so names that
 * keep failing can't hold back the rest forever: every name gets its turn.
 */
export function todaysBatch<T>(list: T[], n: number, day: number): T[] {
  if (list.length <= n) return list;
  const start = (day * n) % list.length;
  return [...list.slice(start), ...list.slice(0, start)].slice(0, n);
}

/**
 * Text that stays text in a Markdown table cell: every ASCII punctuation mark is
 * backslash-escaped (CommonMark allows it for all of them), so a pipe can't start a
 * new cell and brackets, backticks or tags can't become links, code or HTML.
 */
export function mdCell(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[!-/:-@[-`{-~]/g, (c) => `\\${c}`);
}
