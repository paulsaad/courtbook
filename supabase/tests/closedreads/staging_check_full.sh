#!/usr/bin/env bash
# The WHOLE staging check (staging_closed_reads.mjs, the very file staging-db runs) from its first line to its clean-up,
# on this machine: in both modes, and in the wrong mode, which must stop. 29 Dec: on staging it stopped half way on a
# fault its parts' own tests could not see. PostgREST and the database are real; Auth and Realtime are emulated
# (staging_check_standin.mjs), so hosted Realtime itself is still proven only on staging.
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh && PSQL="sudo -u postgres psql" bash supabase/tests/closedreads/staging_check_full.sh
set -u
cd "$(dirname "$0")/../../.."; export PSQL=${PSQL:-psql}
BIN=$(mktemp -d); bad=0
trap 'rm -rf "$BIN"; $PSQL -X -q -d postgres -c "alter role authenticator in database courtbook_api reset pgrst.db_pre_request" >/dev/null 2>&1; bash supabase/tests/api/stop.sh >/dev/null 2>&1' EXIT
REAL=$(for w in $PSQL; do [ "$w" = psql ] && command -v psql || echo "$w"; done | paste -sd ' ' -)
printf '#!/usr/bin/env bash\nshift\nexec %s -d courtbook_api "$@"\n' "$REAL" > "$BIN/psql"; chmod 755 "$BIN" "$BIN/psql"   # the script's own psql call; only the address differs
run() {   # <undo 0175: 1 or empty> <BASELINE> <log>
  bash supabase/tests/api/stop.sh >/dev/null 2>&1
  API_UNDO_0175=$1 bash supabase/tests/api/start.sh >/tmp/scf_api.log 2>&1 || { cat /tmp/scf_api.log; exit 2; }
  . /tmp/courtbook-api/env; export API_URL API_JWT_SECRET API_DB
  local last=0176_s18_internal_helper_grants.sql; [ "$1" = 1 ] && last=0174_s17_internal_helper_grants.sql
  { echo "create schema if not exists staging_meta; create table if not exists staging_meta.applied (name text); delete from staging_meta.applied;"
    for f in supabase/migrations/*.sql; do n=$(basename "$f"); [[ "$n" > "$last" ]] || echo "insert into staging_meta.applied values ('$n');"; done
    [ "$1" = 1 ] && echo "drop schema if exists private cascade;"   # the undo keeps an empty gate; staging before 0175 has no such schema
    echo "create table staging_meta.rt_log (seq bigserial primary key, op text, id uuid, profile_id uuid);
      create function staging_meta.rt() returns trigger language plpgsql security definer as \$\$ begin insert into staging_meta.rt_log (op, id, profile_id) values (tg_op, coalesce(new.id, old.id), coalesce(new.profile_id, old.profile_id)); return null; end \$\$;
      create trigger rt after insert or update or delete on public.notifications for each row execute function staging_meta.rt();
      do \$\$ begin if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then create publication supabase_realtime for table public.notifications $([ "$1" = 1 ] || echo "with (publish = 'insert, update')"); end if; end \$\$;
      insert into deletion_worker (id, last_run_at) values (true, now()) on conflict (id) do update set last_run_at = now();
      notify pgrst, 'reload config'; notify pgrst, 'reload schema';"; } | $PSQL -X -q -d courtbook_api -v ON_ERROR_STOP=1 >/dev/null || exit 2
  for i in $(seq 1 60); do [ "$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/rest/v1/clubs?select=id&limit=1")" = 200 ] && break; sleep 0.5; done; sleep 2
  PATH="$BIN:$PATH" BASELINE=$2 EXPECTED_REF=stagingstandin LIVE_REF=livestandin STAGING_SUPABASE_URL=https://stagingstandin.supabase.co \
    STAGING_ANON_KEY=$(node --input-type=module -e 'import { ANON_KEY } from "./supabase/tests/api/lib.mjs"; console.log(ANON_KEY)') \
    STAGING_SERVICE_ROLE_KEY=$(node --input-type=module -e 'import { jwt } from "./supabase/tests/api/lib.mjs"; console.log(jwt({ role: "service_role" }))') \
    DB="postgresql://postgres.stagingstandin:x@aws-0-eu-central-1.pooler.supabase.com:5432/postgres" \
    node --import ./supabase/tests/closedreads/staging_check_hook.mjs supabase/tests/staging_closed_reads.mjs > "$3" 2>&1
}
say() { if [ "$2" = yes ]; then echo "ok   $1"; else echo "FAIL $1"; bad=1; grep -E "FAIL|missing|rror" "$3" | head -12; fi; }
whole() { grep -q "Q5h" "$1" && grep -q "ok    Q7 " "$1" && ! grep -q "FAIL  Q!" "$1"; }
run 1 1 /tmp/scf_base.log; r=$?; say "baseline before 0175: runs to the end, every gap is there, everything it made is removed" "$([ $r = 0 ] && whole /tmp/scf_base.log && echo yes)" /tmp/scf_base.log
run "" 0 /tmp/scf_after.log; r=$?; say "after 0176: runs to the end, every gap is closed, everything it made is removed" "$([ $r = 0 ] && whole /tmp/scf_after.log && echo yes)" /tmp/scf_after.log
run 1 0 /tmp/scf_wrong.log; r=$?; say "control: 'after' on a database without the gate fails before it writes anything" "$([ $r != 0 ] && grep -q 'stopping before any write' /tmp/scf_wrong.log && echo yes)" /tmp/scf_wrong.log
echo "checks: baseline $(grep -c '  ok  ' /tmp/scf_base.log), after $(grep -c '  ok  ' /tmp/scf_after.log)"
[ $bad = 0 ] && echo "staging check, whole: passed"; exit $bad
