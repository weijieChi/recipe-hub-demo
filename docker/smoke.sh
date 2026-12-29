#!/bin/sh
# Run in a new, isolated project. Never touch an existing demo volume.
set -eu
cd "$(dirname "$0")/.."
export DEMO_PORT=${CHECK_PORT:-18080}
project="recipehub-check-$(date +%s)-$$"
dc() { docker compose -p "$project" -f compose.yaml "$@"; }
echo "Smoke project: $project"
dc config --quiet
dc up --build --wait --wait-timeout 180
trap 'dc down' EXIT
dc ps
counts=$(dc exec -T db psql -XAt -U postgres -d recipehub -c \
  "SELECT (SELECT count(*) FROM users),(SELECT count(*) FROM recipes),
          (SELECT count(*) FROM favorites),(SELECT count(*) FROM refresh_tokens),
          obj_description('public'::regnamespace,'pg_namespace')")
test "$counts" = '4|70|0|0|recipehub.seed.v1.completed' || { echo 'Unexpected initial state'; exit 1; }
dc exec -T app node --input-type=module - create "$project" < docker/smoke.mjs
dc restart
dc up -d --wait --wait-timeout 180
dc exec -T app node --input-type=module - verify "$project" < docker/smoke.mjs
dc logs app | grep -q 'seed.skipped'
dc down
dc up -d --wait --wait-timeout 180
dc exec -T app node --input-type=module - verify "$project" < docker/smoke.mjs
dc logs app | grep -q 'seed.skipped'
echo "Passed. Stopping $project without deleting volumes."
