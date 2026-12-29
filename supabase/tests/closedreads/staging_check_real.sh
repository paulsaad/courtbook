#!/usr/bin/env bash
# The staging check against a REAL Supabase stack ("supabase start" on this machine, empty): baseline at 0174, then after
# 0175 and 0176. 29 Dec: with an emulated Realtime two faults of the check itself were invisible and stopped it on staging.
#   API_URL, ANON_KEY, SERVICE_ROLE_KEY from "supabase status -o env"; then bash supabase/tests/closedreads/staging_check_real.sh
set -u
cd "$(dirname "$0")/../../.."; [[ ${API_URL:-} =~ ^http://127\.0\.0\.1:[0-9]+$ ]] || { echo "local stack only"; exit 2; }
L="postgresql://postgres:postgres@127.0.0.1:54322/postgres"; REAL=$(command -v psql); BIN=$(mktemp -d); trap 'rm -rf "$BIN"' EXIT
printf '#!/usr/bin/env bash\nshift\nexec %s "%s" "$@"\n' "$REAL" "$L" > "$BIN/psql"; chmod 755 "$BIN/psql"
Q() { "$REAL" "$L" -X -q -At -v ON_ERROR_STOP=1 "$@"; }
[ "$(Q -c "select count(*) from pg_tables where schemaname = 'public'")" = 0 ] || { echo "the stack is not empty"; exit 2; }
Q -c "create schema staging_meta; create table staging_meta.applied (name text primary key)"
upto() { local f n; for f in supabase/migrations/*.sql; do n=$(basename "$f"); [[ "$n" > "$1" ]] && continue
  [ "$(Q -c "select count(*) from staging_meta.applied where name = '$n'")" = 0 ] || continue
  Q -1 -f "$f" >/dev/null 2>/tmp/scr_err || { echo "$n: $(grep -m1 ERROR /tmp/scr_err)"; exit 1; }; Q -c "insert into staging_meta.applied values ('$n')"; done; }
check() { sleep 5; PATH="$BIN:$PATH" BASELINE=$1 EXPECTED_REF=stagingreal LIVE_REF=livereal STAGING_SUPABASE_URL=https://stagingreal.supabase.co STAGING_ANON_KEY=$ANON_KEY STAGING_SERVICE_ROLE_KEY=$SERVICE_ROLE_KEY \
  DB="postgresql://postgres.stagingreal:x@aws-0-eu-central-1.pooler.supabase.com:5432/postgres" node --import ./supabase/tests/closedreads/staging_check_real_hook.mjs supabase/tests/staging_closed_reads.mjs; }
upto 0174_s17_internal_helper_grants.sql; Q -f supabase/seed.sql >/dev/null 2>&1
# one coach to find, as staging has, and the deletion worker's sign of life
Q -c "insert into auth.users (id, email) values ('5e000000-0000-4000-8000-0000000000c0', 'coach@real.test')" -c "insert into profiles (id, name) values ('5e000000-0000-4000-8000-0000000000c0', 'Coach') on conflict (id) do update set name = 'Coach'" \
  -c "alter table coaches disable trigger user" -c "insert into coaches (profile_id, sports, levels, price_usd, independent_at) values ('5e000000-0000-4000-8000-0000000000c0', '{padel}', '{beginner}', 25, now())" -c "alter table coaches enable trigger user" \
  -c "insert into deletion_worker (id, last_run_at) values (true, now()) on conflict (id) do update set last_run_at = now()" -c "notify pgrst, 'reload schema'" || exit 1
bad=0
for i in $(seq 1 ${ROUNDS:-2}); do echo "=== baseline, round $i"; check 1 || bad=1; done
upto 0176_s18_internal_helper_grants.sql; Q -c "notify pgrst, 'reload config'" -c "notify pgrst, 'reload schema'"
for i in $(seq 1 ${ROUNDS:-2}); do echo "=== after, round $i"; check 0 || bad=1; done
[ $bad = 0 ] && echo "staging check on a real stack: passed"; exit $bad
