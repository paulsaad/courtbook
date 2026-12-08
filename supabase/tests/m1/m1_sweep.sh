#!/usr/bin/env bash
# M1 sweep over every function a signed-in user can execute (m1_sweep.mjs), on a scratch copy of courtbook_test. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/m1/m1_sweep.sh      CONTROL=1: a planted leak must be caught
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
SRC=courtbook_test; DB=courtbook_m1_sweep
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB template $SRC" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
sudo -u postgres env CONTROL="${CONTROL:-}" PG_MODULE="${PG_MODULE:-/tmp/pgdeps/node_modules}" DB="postgresql:///$DB?host=/var/run/postgresql" node supabase/tests/m1/m1_sweep.mjs
