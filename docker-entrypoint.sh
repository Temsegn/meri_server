#!/bin/sh
set -e

if [ -z "${DATABASE_URL:-}" ]; then
  echo "DATABASE_URL is not set. Add it in the host's environment settings."
  exit 1
fi

# Migrations can't run through Neon's pooler. Without DIRECT_URL, use the pooled URL without "-pooler".
if [ -z "${DIRECT_URL:-}" ]; then
  export DIRECT_URL="$(printf '%s' "$DATABASE_URL" | sed 's/-pooler\././')"
fi

npx prisma migrate deploy

# APP_ROLE=worker runs background jobs only (no HTTP); anything else serves the API.
if [ "${APP_ROLE:-api}" = "worker" ]; then
  exec node dist/worker.js
fi

# Creates the first super admin from FIRST_ADMIN_* when none exists; does nothing afterwards.
node dist/seed.js
exec node dist/main.js
