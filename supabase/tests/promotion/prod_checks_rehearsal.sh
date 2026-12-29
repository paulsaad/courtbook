#!/usr/bin/env bash
# The production migration with its OWN CHECKS, rehearsed LOCALLY (Main, 29 Dec). prod_0093_to_int.sh proves that the
# files apply; this proves that every preflight and postcheck written for staging can also pass on a database that came
# from production's stage (no staging_meta marker, one admin, no club staff), in the order production would use:
#   ...0104 → 0111 (photos paused first) → 0112 → 0105..0110 → 0114..0135 → close the legacy booking doors → 0136..last
# The checks from 0127 on read the list of applied files, which production does not have. staging_meta must never exist
# there (its presence is how every script recognises staging), so production needs its own list: release_meta.applied.
# Here the checks are read with that one name replaced; nothing else in them changes.
#   sudo -u postgres env BASE=93 bash supabase/tests/promotion/prod_checks_rehearsal.sh      (or BASE=77)
# Local only: it connects to no other server and works in a database called prod_reh_checks_<BASE>.
# Passes only if every red line is one of the five that a plain PostgreSQL cannot satisfy, listed in KNOWN below.
set -u
cd "$(dirname "$0")/../../.." || exit 2
BASE=${BASE:-93}; [[ $BASE =~ ^[0-9]+$ ]] || exit 2
# SUPABASE_LOCAL=1: use the real Supabase stack that "supabase start" runs on this machine (its own auth, storage,
# pg_cron, pg_net and a postgres role that is not a superuser, as in production) instead of a plain PostgreSQL.
if [ "${SUPABASE_LOCAL:-}" = 1 ]; then D="postgresql://postgres:postgres@127.0.0.1:54322/postgres"; else D=prod_reh_checks_$BASE; fi
[ "$(psql -X -At -d "${D/#prod_reh_checks_*/postgres}" -c "select current_user")" = postgres ] || { echo "run it as the role postgres"; exit 2; }
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
Q() { psql -X -q -At -d "$D" -v ON_ERROR_STOP=1 "$@"; }
num() { basename "$1" | cut -c1-4; }
if [ "${SUPABASE_LOCAL:-}" = 1 ]; then
  [ "$(Q -c "select count(*) from pg_tables where schemaname = 'public'")" = 0 ] || { echo "the local Supabase database is not empty"; exit 2; }
else
  psql -X -q -d postgres -c "drop database if exists $D with (force)" -c "create database $D" >/dev/null 2>&1 || exit 2
  Q -f supabase/tests/supabase_shim.sql >/dev/null 2>&1 || exit 2
  Q -c "create publication supabase_realtime" >/dev/null 2>&1 || exit 2
fi
Q -c "create schema release_meta" -c "create table release_meta.applied (name text primary key, applied_at timestamptz not null default now(), sha text)" -c "revoke all on schema release_meta from public, anon, authenticated" || exit 2
for f in supabase/migrations/*.sql; do
  [ $((10#$(num "$f"))) -le "$BASE" ] || continue
  Q -1 -f "$f" >/dev/null 2>"$W/err" || { echo "base: $f failed"; head -2 "$W/err"; exit 1; }
  Q -c "insert into release_meta.applied (name) values ('$(basename "$f")')"
done
Q -f supabase/seed.sql >/dev/null 2>&1 || true
Q -c "insert into auth.users (id, email) values ('5e000000-0000-4000-8000-0000000000aa', 'owner@pilot.test')" \
  -c "insert into profiles (id, name, phone) values ('5e000000-0000-4000-8000-0000000000aa', 'Owner', '+96170000001') on conflict (id) do nothing" \
  -c "alter table profiles disable trigger user" -c "update profiles set roles = '{admin}' where id = '5e000000-0000-4000-8000-0000000000aa'" \
  -c "alter table profiles enable trigger user" >/dev/null 2>&1
mkdir "$W/checks"; for x in supabase/live/*.sql; do sed 's/staging_meta/release_meta/g' "$x" > "$W/checks/$(basename "$x")"; done

# On the real stack one line is expected, as on staging (run #401, 18 Dec): Supabase itself lets client roles read pg_net's
# queue and the project cannot revoke it. 0158 fixes what matters (no secret is queued), so in production 0157 and 0158
# are ONE step, with push off, judged by 0158's postcheck.
# what a plain PostgreSQL cannot satisfy: pg_cron and pg_net are Supabase's, and roles (with their settings) are shared by
# every database of one server, so 0175's role setting shows up once per local database
[ "${SUPABASE_LOCAL:-}" = 1 ] && KNOWN='^0157 post nobody but the database owner reads pg_net.*[|]anon,authenticated[|]STOP$' || KNOWN='^(0157 pre the platform offers pg_net and pg_cron|0157 post the sender.s schedule exists|0157 post nobody but the database owner reads pg_net|0175 pre no pre-request function is set|0175 post the gate is set for this database only)'
RED=0; NOFILE=""
check() { # number, pre|post
  local files k out bad line
  files=$(ls "$W"/checks/*"$1"_"$2"*.sql 2>/dev/null | grep -vE '/(m12_|b080_0136)')
  [ "$1" = 0099 ] && files="$W/checks/staff_moves_$2.sql"
  [ -n "$files" ] || { NOFILE="$NOFILE $1/$2"; return; }
  for k in $files; do
    out=$(Q -f "$k" 2>&1); bad=$(grep -E 'ERROR|\|(STOP|FAIL|BAD|NO|f|false)$|\|STOP\|' <<<"$out")
    [ -n "$bad" ] || continue
    while IFS= read -r line; do
      if grep -qE "$KNOWN" <<<"$1 ${2%flight} $line" || grep -qE "$KNOWN" <<<"$1 ${2%check} $line"; then echo "known  $1 $2: ${line:0:150}"
      else echo "RED    $1 $2: ${line:0:260}"; RED=$((RED + 1)); fi
    done <<<"$bad"
  done
}
M=supabase/migrations
seq_files() { local f n; for f in "$M"/*.sql; do n=$((10#$(num "$f"))); { [ "$n" -gt "$BASE" ] && [ "$n" -ge "$1" ] && [ "$n" -le "$2" ]; } && echo "$f"; done; }
COUNT=0
for f in $(seq_files 0 104) $(seq_files 111 112) $(seq_files 105 110) $(seq_files 113 9999); do
  n=$(num "$f")
  [ "$n" = 0111 ] && Q -f supabase/recovery/0111_pause_photo_uploads.sql >/dev/null
  [ "$n" = 0136 ] && Q -f supabase/recovery/b080_legacy_switch_close.sql >/dev/null
  [ "$((10#$n))" -ge 99 ] && check "$n" preflight
  Q -1 -f "$f" >/dev/null 2>"$W/err" || { echo "STOP $(basename "$f"): $(grep -m1 ERROR "$W/err")"; exit 1; }
  Q -c "insert into release_meta.applied (name) values ('$(basename "$f")')"; COUNT=$((COUNT + 1))
  [ "$((10#$n))" -ge 99 ] && check "$n" postcheck
done
echo "applied $COUNT files after $BASE; schema $(Q -f supabase/tools/attest/schema_fingerprint.sql | sed -n 's/^schema //p')"
echo "without a check file (from 0099 on):${NOFILE:- none}"
[ "$RED" = 0 ] && echo "PROD CHECKS REHEARSAL $BASE: PASS" || { echo "PROD CHECKS REHEARSAL $BASE: $RED red"; exit 1; }
