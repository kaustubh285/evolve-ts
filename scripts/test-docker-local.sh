#!/bin/sh
# Run the production image locally: a dress rehearsal for a Railway deploy.
#
#   scripts/test-docker-local.sh          build + start  → http://localhost:3200
#   scripts/test-docker-local.sh logs     follow the app logs
#   scripts/test-docker-local.sh down     remove the containers and network
#
# The database is a throwaway Postgres 19: nothing touches your dev databases.
# Sign-ups are open (only for ALLOWED_EMAILS from .env.local or .env), so you can create an
# account in the throwaway database. Port: EVOLVE_DOCKER_PORT, default 3200.
set -e
cd "$(dirname "$0")/.."

NET=evolve-docker-test
DB=evolve-docker-test-db
APP=evolve-docker-test
PORT="${EVOLVE_DOCKER_PORT:-3200}"
URL="http://localhost:$PORT"

# Read one value from .env.local, else .env, without sourcing them (or echoing secrets).
env_local() { cat .env .env.local 2>/dev/null | grep -E "^[[:space:]]*$1[[:space:]]*=" | tail -1 | cut -d= -f2- | tr -d '"' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//'; }

case "${1:-up}" in
down)
  docker rm -f "$APP" "$DB" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
  echo "Removed."
  exit 0 ;;
logs) docker logs -f "$APP"; exit 0 ;;
up) ;;
*) echo "usage: $0 [up|logs|down]"; exit 1 ;;
esac

ALLOWED_EMAILS=$(env_local ALLOWED_EMAILS)
[ -n "$ALLOWED_EMAILS" ] || { echo "ALLOWED_EMAILS missing in .env.local and .env"; exit 1; }

echo "→ building image"
docker build -q --platform linux/amd64 -t evolve:local . >/dev/null

docker network create "$NET" >/dev/null 2>&1 || true
if ! docker ps --format '{{.Names}}' | grep -qx "$DB"; then
  echo "→ starting throwaway Postgres"
  docker run -d --name "$DB" --network "$NET" \
    -e POSTGRES_PASSWORD=testpw -e POSTGRES_DB=evolve postgres:19 >/dev/null
  until docker exec "$DB" pg_isready -U postgres -q 2>/dev/null; do sleep 1; done
fi

echo "→ starting app"
docker rm -f "$APP" >/dev/null 2>&1 || true
docker run -d --name "$APP" --network "$NET" --platform linux/amd64 \
  -p "127.0.0.1:$PORT:3000" \
  -e DATABASE_URL="postgres://postgres:testpw@$DB:5432/evolve" \
  -e BETTER_AUTH_URL="$URL" \
  -e BETTER_AUTH_SECRET="$(openssl rand -hex 32)" \
  -e SIGNUPS_ENABLED=true \
  -e ALLOWED_EMAILS="$ALLOWED_EMAILS" \
  evolve:local >/dev/null

echo "→ waiting for the app"
for _ in $(seq 1 90); do
  docker logs "$APP" 2>&1 | grep -q "^\[selfcheck\]" && break
  if ! docker ps --format '{{.Names}}' | grep -qx "$APP"; then
    echo "✗ container exited:"; docker logs "$APP" 2>&1 | tail -20; exit 1
  fi
  sleep 1
done
docker logs "$APP" 2>&1 | grep -E "^\[(start|migrate|selfcheck)\]" || true
echo
echo "✓ Open $URL"
echo "  logs: $0 logs    clean up: $0 down"
