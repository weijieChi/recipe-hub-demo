#!/bin/bash
set -euo pipefail
umask 077
keys=/run/recipehub
chmod 711 "$keys"
random_hex() {
  od -An -N32 -tx1 /dev/urandom | tr -d ' \n'
}

if [[ ! -s "$PGDATA/PG_VERSION" ]]; then
  export POSTGRES_PASSWORD
  POSTGRES_PASSWORD=$(random_hex)
  for key in password jwt; do
    random_hex > "$keys/$key"
    # The node user in the official Node image has UID 1000.
    chown 1000:1000 "$keys/$key"
    chmod 400 "$keys/$key"
  done
  export APP_DB_PASSWORD
  APP_DB_PASSWORD=$(cat "$keys/password")
elif [[ ! -s "$keys/password" || ! -s "$keys/jwt" ]]; then
  echo 'Existing database is missing its credentials volume. Restore the matching volume.' >&2
  exit 1
fi
# Keep the upstream postgres entrypoint responsible for initdb and privilege drop.
exec docker-entrypoint.sh "$@"
