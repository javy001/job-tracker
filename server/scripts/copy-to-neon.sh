#!/usr/bin/env bash
# One-time copy of the local database to Neon: the jobs schema (tables + data)
# and the Better Auth tables.
#   usage: server/scripts/copy-to-neon.sh "<neon connection string>"
# Use Neon's direct (non-pooled) connection string here; pg_dump/psql work best with it.
set -euo pipefail

TARGET="${1:?pass the Neon connection string as the first argument}"
HERE="$(cd "$(dirname "$0")" && pwd)"

echo "Copying jobs schema and data..."
pg_dump -h localhost -U javierq -d postgres --schema=jobs --no-owner --no-privileges \
  | psql "$TARGET" -v ON_ERROR_STOP=1 -q

echo "Creating Better Auth tables..."
psql "$TARGET" -v ON_ERROR_STOP=1 -q -f "$HERE/../migrations/005_add_auth_tables.sql"

echo "Done. Row counts on Neon:"
psql "$TARGET" -c "select (select count(*) from jobs.applications) as applications,
                          (select count(*) from jobs.dismissed_calendar_invites) as dismissed_invites;"
