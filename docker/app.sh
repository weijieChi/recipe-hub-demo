#!/bin/sh
set -eu
password=$(cat /run/recipehub/password)
JWT_SECRET=$(cat /run/recipehub/jwt)
export JWT_SECRET
export DATABASE_URL="postgresql://recipehub_app:${password}@db:5432/recipehub"
node dist/check-demo.js
prisma migrate deploy
prisma db seed
exec "$@"
