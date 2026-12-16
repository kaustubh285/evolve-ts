#!/bin/sh
# Container entrypoint: migrate, run patches, start the app, self-check.
set -e

# Railway's edge proxy (HTTPS, custom domain) forwards public traffic to this port.
APP_PORT=3000

# Fail the deploy (instead of serving errors) if the DB is unreachable or a migration breaks.
MIGRATIONS_DIR=/app/migrations node /app/migrate.mjs

# One-off data patches (src/patches/) not run yet. Unlike a migration, a failing patch
# doesn't stop the deploy: it's rolled back, logged, and retried on the next start.
PATCHES_DIR=/app/patches node /app/patch.mjs \
  || echo "[start] a patch failed (see above) — starting the app anyway"

echo "[start] app on 0.0.0.0:${APP_PORT}"
HOST=0.0.0.0 PORT="$APP_PORT" node /app/.output/server/index.mjs &
APP_PID=$!

# Forward stop signals to the app (this shell is PID 1 now, not node).
trap 'kill -TERM "$APP_PID" 2>/dev/null' TERM INT

# Self-check: ask the app for a page over loopback and log ONE clear line, so a broken
# deploy is obvious in the Railway logs without SSH-ing in.
node -e '
const url = "http://127.0.0.1:" + process.argv[1] + "/api/auth/ok";
const deadline = Date.now() + 60000;
(async () => {
  let last = "";
  while (Date.now() < deadline) {
    try {
      // With the client-IP header Railway adds to real requests. Otherwise Better Auth logs
      // its one-time "could not determine a client IP" warning for THIS request and would
      // hide whether real requests have the problem.
      const r = await fetch(url, {
        signal: AbortSignal.timeout(5000),
        headers: { "x-real-ip": "127.0.0.1" },
      });
      console.log("[selfcheck] OK — app answered", r.status, "on", url);
      return;
    } catch (e) {
      last = e.name + ": " + e.message + " | cause: " + (e.cause?.code ?? "") + " " + (e.cause?.message ?? "");
      await new Promise((res) => setTimeout(res, 2000));
    }
  }
  console.log("[selfcheck] FAIL — no answer from", url, "within 60s. Last error:", last);
})();
' "$APP_PORT" || true

# Keep the container alive as long as the app runs; exit with its status.
wait "$APP_PID"
