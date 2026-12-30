#!/usr/bin/env bash
# §8 (7 Dec): the release sequence, rehearsed migration by migration on a LOCAL scratch database that holds data
# (seed + the synthetic generator, small preset), with an interruption and a recovery at EVERY boundary. LOCAL / CI.
#   PSQL="sudo -u postgres psql" bash supabase/tests/migrations/sequence.sh
#
# Sequence (docs/release/080-SEQUENCE-7DEC.md):
#   A (0.8.0 core):          0123 confirmations (immediate recovery) -> 0124 push (token rule folded in) -> 0125 M1 expand
#                            -> [website switch: a deployment, gated by 0126's served-website preflight] -> 0126 M1 restrict
#   B (pilot safety):        0127 cutoff -> 0128 walk-in ids -> 0129 availability -> 0130 price acceptance
#                            -> 0132 payment state -> 0133 legacy booking expand (8 Dec; 0131 retired)
#                            -> 0134 lock order fixes -> 0135 push token possession (9 Dec; the restrict step is staged as 0136)
# For each migration M, from the database at M-1:
#   I1 interrupted at its end (a planted error after its last statement): rolled back as a whole: schema fingerprint and
#      data digest identical to before; not recorded
#   I2 interrupted mid-run (the session is terminated while the migration's transaction is open): the same
#   R1 applied: succeeds; the data digest of rows it must not touch is unchanged
#   R2 undone (supabase/rollback/M_down.sql, where one exists): schema back to M-1 exactly, data kept; then re-applied:
#      the same schema as R1. 0126 has no undo (forward fix only: rollback/0126_forward_fix.md): recorded as such.
# G  no workflow can apply an unapproved migration: staging-db.yml refuses every number without a reviewed step and
#    takes 0127-0133 only one at a time with their own phrases (8 Dec; rehearsed by .github/tests/staging-080b-steps.sh);
#    0131 and 0136 have no step; live-db.yml applies only live-steps.sh's groups (see G).
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=courtbook_seq; status=0; n=0
ok() { n=$((n + 1)); echo "ok   $1"; }; bad() { n=$((n + 1)); echo "FAIL $1${2:+: $2}"; status=1; }
SEQ="0123 0124 0125 0126 0127 0128 0129 0130 0132 0133 0134 0135"
file() { ls supabase/migrations/$1_*.sql 2>/dev/null | head -1; }
for m in $SEQ; do [ -n "$(file $m)" ] || { echo "missing migration $m"; exit 2; }; done

$PSQL -q -X -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null || exit 2
trap '$PSQL -q -X -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '"'"'$DB'"'"' and pid <> pg_backend_pid()" >/dev/null 2>&1; $PSQL -q -X -d postgres -c "drop database if exists $DB" >/dev/null 2>&1' EXIT
$PSQL -q -X -d $DB -v ON_ERROR_STOP=1 -c 'set client_min_messages to warning' -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
for f in $(ls supabase/migrations/*.sql | sort); do
  b=$(basename $f); [[ "${b:0:4}" > "0122" ]] && continue
  $PSQL -q -X -d $DB -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>&1 || { echo "cannot build: $b"; exit 2; }
done
$PSQL -q -X -d $DB -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null 2>&1 || exit 2
$PSQL -q -X -d $DB -c "create table if not exists zz_seq_applied (name text primary key, at timestamptz default now())" >/dev/null
# data: players, staff, bookings (desk, held, paid, cancelled), payments, games and messages, as at 0122
if KEEP=1 PSQL="$PSQL" bash supabase/tools/synth/generate.sh small $DB 7 >/tmp/seq_synth.log 2>&1; then echo "     data: $(tail -1 /tmp/seq_synth.log | cut -c1-120)"
else echo "     data: the generator needs a newer schema ($(tail -1 /tmp/seq_synth.log | cut -c1-100)); seed data only"; fi
echo "     at 0122: $($PSQL -At -X -d $DB -c "select (select count(*) from bookings) || ' bookings, ' || (select count(*) from payments) || ' payments, ' || (select count(*) from profiles) || ' profiles'")"

fp() { $PSQL -At -X -d $DB -f supabase/tests/schema_fingerprint.sql | md5sum | cut -c1-16; }
# the rows a migration must never change: bookings (core columns), payments, profiles (core), matches, messages
dd() { $PSQL -At -X -d $DB -c "select md5(coalesce((select string_agg(id::text || status::text || start_at::text || end_at::text || coalesce(court_id::text, '') || coalesce(price_usd::text, ''), ',' order by id) from bookings), '')
  || coalesce((select string_agg(id::text || status::text || total_usd::text, ',' order by id) from payments), '')
  || coalesce((select string_agg(id::text || coalesce(name, '') || coalesce(phone, ''), ',' order by id) from profiles), '')
  || coalesce((select string_agg(id::text || status::text, ',' order by id) from matches), '')
  || (select count(*) from match_messages)::text)"; }
recorded() { $PSQL -At -X -d $DB -c "select count(*) from zz_seq_applied where name = '$1'"; }
run_mig() {   # <file> [prefix sql] [suffix sql]: one transaction, recorded in it (as staging-db does)
  { echo "${2:-}"; cat "$1"; echo; echo "insert into zz_seq_applied (name) values ('$(basename $1 | cut -c1-4)');"; echo "${3:-}"; } \
    | $PSQL -X -q -v ON_ERROR_STOP=1 -1 -d $DB >/tmp/seq_run.log 2>&1; }

for m in $SEQ; do
  f=$(file $m); F0=$(fp); D0=$(dd)
  if [ "$m" = 0126 ]; then echo "     [boundary] the website switch is deployed here; 0126's preflight checks the served website (m1-served-website.mjs)"; fi
  run_mig "$f" "" "select 1/0;" && bad "$m I1 a planted error at the end must fail the run" || true
  [ "$(fp)" = "$F0" ] && [ "$(dd)" = "$D0" ] && [ "$(recorded $m)" = 0 ] && ok "$m I1 interrupted at its end: rolled back whole (schema and data as before, not recorded)" || bad "$m I1" "$(tail -2 /tmp/seq_run.log)"
  ( run_mig "$f" "select pg_sleep(3);" "" ) & pid=$!
  for i in $(seq 1 40); do [ "$($PSQL -At -X -d postgres -c "select count(*) from pg_stat_activity where datname = '$DB' and query like '%pg_sleep(3)%' and pid <> pg_backend_pid()")" -ge 1 ] && break; sleep 0.1; done
  $PSQL -At -X -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$DB' and query like '%pg_sleep(3)%' and pid <> pg_backend_pid()" >/dev/null; wait $pid
  [ "$(fp)" = "$F0" ] && [ "$(dd)" = "$D0" ] && [ "$(recorded $m)" = 0 ] && ok "$m I2 interrupted mid-run (session terminated): nothing applied" || bad "$m I2"
  run_mig "$f" && [ "$(recorded $m)" = 1 ] && [ "$(dd)" = "$D0" ] && ok "$m R1 applied after the interruptions; existing bookings, payments, profiles, games unchanged" || bad "$m R1" "$(tail -3 /tmp/seq_run.log)"
  F1=$(fp)
  down=supabase/rollback/${m}_down.sql
  if [ -f "$down" ]; then
    if $PSQL -X -q -v ON_ERROR_STOP=1 -1 -d $DB -f "$down" >/tmp/seq_down.log 2>&1 && $PSQL -X -q -d $DB -c "delete from zz_seq_applied where name = '$m'" >/dev/null; then
      [ "$(fp)" = "$F0" ] && [ "$(dd)" = "$D0" ] && ok "$m R2 undone: the schema is exactly the one before it, data kept" || bad "$m R2 undo leaves a different schema or data" "$(diff <(echo $F0) <(fp) | head -2)"
      run_mig "$f" && [ "$(fp)" = "$F1" ] && ok "$m R2 re-applied after the undo: the same schema as the first apply" || bad "$m R2 re-apply" "$(tail -3 /tmp/seq_run.log)"
    else bad "$m R2 undo failed" "$(tail -3 /tmp/seq_down.log)"; fi
  else
    [ -f supabase/rollback/${m}_forward_fix.md ] && ok "$m R2 no undo by design: forward fix documented (rollback/${m}_forward_fix.md)" || bad "$m R2 no undo and no forward fix documented"
  fi
done
echo "     at 0135: $($PSQL -At -X -d $DB -c "select (select count(*) from bookings) || ' bookings, ' || (select count(*) from payments) || ' payments'")"

# G: no workflow applies a migration without its own reviewed step
wf=.github/workflows/staging-db.yml
b_steps_ok() { local m; for m in 0127 0128 0129 0130 0132 0133 0134 0135; do grep -q "$m) need='^" $wf || return 1; done; }
reviewed=$(grep -oE 'case \$num in [0-9|]+' $wf | head -1)
# 13 Dec (N1, prepared with the 0.9.0 promotion; PROMOTION-SEQUENCE-090.md): 0136 is 0.9.0's club roles. Its step, like
# every 0.9.0 step 0136-0149, applies only a file byte for byte the manifest's (backend-manifest-090.json), so the staged
# legacy restrict (supabase/staged/0136_legacy_booking_restrict.sql, another sha256) can never pass it; and the restrict
# is never in the folder. 0131 (retired) still has no step.
c090_ok() { grep -q "is not in docs/club/090/backend-manifest-090.json" $wf && grep -q "differs from the reviewed manifest" $wf \
  && ! ls supabase/migrations | grep -q legacy_booking_restrict \
  && ! python3 -c "import json,sys,hashlib; m=json.load(open('docs/club/090/backend-manifest-090.json')); r=hashlib.sha256(open('supabase/staged/0136_legacy_booking_restrict.sql','rb').read()).hexdigest(); sys.exit(0 if r in [f['sha256'] for f in m['files']] else 1)"; }
grep -q "has no reviewed step in this workflow" $wf && ! echo "$reviewed" | grep -qE '0131' \
  && { ! echo "$reviewed" | grep -qE '0136' || c090_ok; } \
  && b_steps_ok \
  && ok "G staging-db.yml refuses any migration without a reviewed step; 0127-0135 each have their own phrase and order; 0131 none; 0136 only the manifest's file (never the staged legacy restrict)" || bad "G staging-db.yml" "$reviewed"
wf=.github/workflows/live-db.yml
# 29 Dec (Paul's production assignment): it no longer stops at 0112. In exchange, every file it can apply must be one that
# live-steps.sh names, in a group with its own phrase; the workflow itself names no migration; 0131 and the staged legacy
# restrict are in no group; and a migration without a group (0179 onwards, today) can't reach live.
LS=.github/scripts/live-steps.sh
live_guard() {
  local g u offered listed phrases files
  listed=$(bash $LS --list | tr '\n' ' ' | xargs)
  offered=$(grep -oE 'options: \[[^]]*A-0078-0093[^]]*\]' $wf | sed 's/options: \[//;s/\]//' | tr -d '",' | xargs)
  offered=$(for u in $offered; do [ "$u" = none ] || echo "$u"; done | xargs)
  [ -n "$listed" ] && [ "$listed" = "$offered" ] || { echo "the workflow offers [$offered], live-steps.sh has [$listed]"; return 1; }
  phrases=$(for g in $listed; do bash $LS --authorize "$g"; done | sort -u | wc -l)
  [ "$phrases" = "$(echo $listed | wc -w)" ] || { echo "two groups share a phrase"; return 1; }
  ! grep -v '^ *#' $wf | grep -q 'supabase/migrations' || { echo "the workflow names a migration itself"; return 1; }
  files=$(for g in $listed; do bash $LS "$g" || return 1; done | grep '|migrate|' | cut -d'|' -f4 | tr ',' '\n')
  [ "$(echo "$files" | sort -u | wc -l)" = "$(echo "$files" | wc -l)" ] || { echo "a migration is in two groups"; return 1; }
  [ "$(echo "$files" | sort)" = "$(ls supabase/migrations/*.sql | awk -F/ '{n=substr($3,1,4)} n>"0077" && n<="0178"')" ] || { echo "groups and folder differ for 0078-0178"; return 1; }
  ! echo "$files" | grep -qE '/0131_|legacy_booking_restrict' || { echo "0131 or the staged restrict is in a group"; return 1; }
  grep -q 'phrase=$(bash .github/scripts/live-steps.sh --authorize "$GROUP")' $wf || { echo "the phrase is not checked"; return 1; }
}
why=$(live_guard) && ok "G live-db.yml applies only live-steps.sh's groups, each with its own phrase: 0078-0178 once each; never 0131, the staged legacy restrict, or a migration without a group" || bad "G live-db.yml" "$why"
echo
[ $status = 0 ] && echo "migration sequence: all $n checks passed" || echo "migration sequence: FAILURES"
exit $status
