# Evolve: one container, the TanStack Start server plus its migrations and patches.
# Built by Railway straight from the repo (railway.toml). linux/amd64.
# No secrets here: everything comes from Railway env vars at runtime.
# Base images are pinned by digest, so a changed upstream image can't slip into a
# build. Dependabot (.github/dependabot.yml) opens a PR when a new digest is out.

# ── Build ────────────────────────────────────────────────────────────────────
FROM node:25-slim@sha256:81db02c4b671288a03915da9534dbd54f96d0e7c24d80ccc54f5b36b2e684370 AS build
# Bun only for installing (bun.lock); the build itself runs on Node like production.
COPY --from=oven/bun:1.3@sha256:e10577f0db68676a7024391c6e5cb4b879ebd17188ab750cf10024a6d700e5c4 /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
RUN node ./node_modules/vite/bin/vite.js build \
  # migrate.mjs with drizzle-orm + pg bundled in (the server output has no node_modules)
  && bun build scripts/migrate.ts --target=node --outfile=dist/migrate.mjs \
  # The patch runner, plus each patch bundled on its own, keeping its file name
  # (the runner lists the folder, so the names must survive). No patches → empty dir.
  && bun build scripts/patch.ts --target=node --outfile=dist/patch.mjs \
  && mkdir -p dist/patches \
  && if ls src/patches/[0-9]*.ts >/dev/null 2>&1; then \
       bun build src/patches/[0-9]*.ts --target=node --outdir=dist/patches --entry-naming='[name].mjs'; \
     fi

# ── Runtime ──────────────────────────────────────────────────────────────────
FROM node:25-slim@sha256:81db02c4b671288a03915da9534dbd54f96d0e7c24d80ccc54f5b36b2e684370
# CA certs for outgoing HTTPS (Anthropic, PostHog, Postgres over TLS).
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/.output ./.output
COPY --from=build /app/dist/migrate.mjs ./migrate.mjs
COPY --from=build /app/dist/patch.mjs ./patch.mjs
COPY --from=build /app/dist/patches ./patches
COPY --from=build /app/src/db/migrations ./migrations
COPY --from=build /app/scripts/start.sh ./start.sh

# Not root: the node image's built-in unprivileged user. The app only reads /app.
USER node

EXPOSE 3000
CMD ["/app/start.sh"]
