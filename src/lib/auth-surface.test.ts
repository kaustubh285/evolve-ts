// Guard: nothing in src/ works without a session unless it's listed in auth-surface.ts.
// A source scan, so it runs with the unit tests and needs no server. The real proof
// (every server function called with no cookie) is scripts/check-auth-surface.ts in CI.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { PUBLIC_SERVER_FNS, PUBLIC_SERVER_ROUTES } from "./auth-surface";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && /\.tsx?$/.test(e.name))
    .map((e) => join(e.parentPath, e.name))
    .filter((f) => !f.endsWith(".test.ts") && !f.endsWith("routeTree.gen.ts"));
}

type ServerFn = { name: string; file: string; usesAuth: boolean };

/** Every `export const x = createServerFn(...)...handler(` chain in the source. */
function serverFns(): ServerFn[] {
  const found: ServerFn[] = [];
  for (const file of sourceFiles(SRC)) {
    const text = readFileSync(file, "utf8");
    const re = /(?:export\s+)?const\s+(\w+)\s*=\s*createServerFn\(/g;
    for (const m of text.matchAll(re)) {
      const rest = text.slice(m.index);
      const end = rest.indexOf(".handler(");
      assert.ok(end > 0, `${m[1]} in ${file}: no .handler( found`);
      const chain = rest.slice(0, end);
      found.push({
        name: m[1] as string,
        file: relative(SRC, file),
        usesAuth: /\.middleware\(\s*\[[^\]]*\bauthMiddleware\b/.test(chain),
      });
    }
  }
  return found;
}

it("auth surface: the scan finds the server functions", () => {
  // If this drops to 0, the regex broke and the next test would pass for nothing.
  assert.ok(serverFns().length > 30);
});

it("auth surface: every server function needs a session, except the public list", () => {
  const open = serverFns()
    .filter((f) => !f.usesAuth && !(f.name in PUBLIC_SERVER_FNS))
    .map((f) => `${f.name} (${f.file})`);
  assert.deepEqual(
    open,
    [],
    "Add .middleware([authMiddleware]), or add it to PUBLIC_SERVER_FNS with the reason it's safe",
  );
});

it("auth surface: the public list has no stale entries", () => {
  const names = new Set(serverFns().map((f) => f.name));
  for (const name of Object.keys(PUBLIC_SERVER_FNS)) {
    assert.ok(names.has(name), `${name} is listed as public but doesn't exist`);
  }
});

it("auth surface: no server route handlers besides Better Auth's", () => {
  const routes = sourceFiles(join(SRC, "routes"))
    .filter((f) => /\bhandlers\s*:/.test(readFileSync(f, "utf8")))
    .map((f) => relative(SRC, f));
  assert.deepEqual(routes.sort(), Object.keys(PUBLIC_SERVER_ROUTES).sort());
});
