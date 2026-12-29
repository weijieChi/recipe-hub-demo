#!/bin/sh
set -eu
password=$(cat /run/recipehub/password)
export TEST_DATABASE_URL="postgresql://recipehub_app:${password}@test-db:5432/recipehub_test"
exec npm test
