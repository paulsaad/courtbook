#!/usr/bin/env bash
# Rehearses the staging-db.yml gates for 0.8.0 B (0127 cutoff snapshot, 0128 walk-in request ids, 0129 availability,
# 0130 price acceptance, 0132 payment state, 0133 legacy booking expand, 0134 lock order fixes, 0135 push token possession) LOCALLY: the workflow's own step script against a
# scratch database at 0126 + the demo seed. Never touches staging. Prepared 8 Dec; nothing applied anywhere remote.
#   sudo -u postgres env PATH=$PATH bash .github/tests/staging-080b-steps.sh
set -u
cd "$(dirname "$0")/../.."
ROOT=$PWD
S=courtbook_wf080b; FAILS=0
export DB="postgresql:///$S" REF=localrehearsal GITHUB_SHA=0000000rehearsal
ok() { if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); fi; }
trap 'psql -q -d postgres -c "drop database if exists $S" >/dev/null 2>&1' EXIT
step() { python3 -c "import sys,yaml; w=yaml.safe_load(open(sys.argv[2] + '/.github/workflows/staging-db.yml')); r=[s['run'] for j in w['jobs'].values() for s in j['steps'] if s.get('name')==sys.argv[1]]; assert len(r)==1, sys.argv[1]; print(r[0])" "$1" "${2:-$ROOT}"; }
run_step() { local name=$1; shift; (env "$@" bash -e -c "$(step "$name")") 2>&1; }
APPLY="Apply exactly the migrations named"
applied() { psql -At -d $S -c "select coalesce(string_agg(left(name,4), ' ' order by name), '-') from staging_meta.applied where name >= '0127'"; }
fp() { psql -At -d $S -f supabase/tests/schema_fingerprint.sql | md5sum | cut -c1-12; }
phrase() { case $1 in 0127) echo "apply 0127 booking cutoff snapshot on staging";; 0128) echo "apply 0128 walk-in request ids on staging";;
  0129) echo "apply 0129 availability api on staging";; 0130) echo "apply 0130 price acceptance on staging";;
  0132) echo "apply 0132 payment state on staging";; 0133) echo "apply 0133 legacy booking expand on staging";;
  0134) echo "apply 0134 lock order fixes on staging";; 0135) echo "apply 0135 push token possession on staging";; esac; }

psql -q -d postgres -c "drop database if exists $S" -c "create database $S" >/dev/null
psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
psql -q -d $S -v ON_ERROR_STOP=1 -c "alter table auth.users add column if not exists email_confirmed_at timestamptz, add column if not exists last_sign_in_at timestamptz, add column if not exists aud text, add column if not exists role text" >/dev/null
psql -q -d $S -c "create schema staging_meta; create table staging_meta.applied (name text primary key, applied_at timestamptz not null default now(), sha text)" >/dev/null
for f in $(ls supabase/migrations/*.sql | sort); do
  n=$(basename "$f"); [ "${n:0:4}" \< 0127 ] || continue
  { cat "$f"; echo; echo "insert into staging_meta.applied (name) values ('$n');"; } | psql -q -d $S -v ON_ERROR_STOP=1 -1 >/dev/null 2>&1 || { echo "setup failed: $n"; exit 2; }
done
psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null || exit 2
base=$(fp); echo "start: every migration up to 0126 + seed; schema $base"

out=$(run_step "$APPLY" MIGRATIONS="0127 0128" AUTHORIZE="$(phrase 0127)"); [ $? != 0 ] && echo "$out" | grep -q "one at a time" && [ "$(fp)" = "$base" ]; ok "B1 0127 and 0128 together: refused, nothing applied" $?
out=$(run_step "$APPLY" MIGRATIONS="0127"); [ $? != 0 ] && echo "$out" | grep -q "needs its own authorization" && [ "$(fp)" = "$base" ]; ok "B2 0127 without its phrase: refused" $?
out=$(run_step "$APPLY" MIGRATIONS="0127" AUTHORIZE="apply 0126 m1 restrict on staging"); [ $? != 0 ] && [ "$(fp)" = "$base" ]; ok "B3 0127 with another step's phrase: refused" $?
out=$(run_step "$APPLY" MIGRATIONS="0128" AUTHORIZE="$(phrase 0128)"); [ $? != 0 ] && echo "$out" | grep -q "needs 0127 applied first" && [ "$(fp)" = "$base" ]; ok "B4 0128 before 0127: refused" $?
out=$(run_step "$APPLY" MIGRATIONS="0131"); [ $? != 0 ] && [ "$(fp)" = "$base" ]; ok "B5 0131 (retired) refused" $?
out=$(run_step "$APPLY" MIGRATIONS="0136"); [ $? != 0 ] && [ "$(fp)" = "$base" ]; ok "B6 0136 (staged, not in the folder) refused" $?
for m in 0127 0128 0129 0130 0132 0133 0134 0135; do
  out=$(run_step "$APPLY" MIGRATIONS="$m" AUTHORIZE="$(phrase $m)"); rc=$?
  [ $rc = 0 ] && echo "$out" | grep -q "$m: authorized; running the preflight" && echo "$out" | grep -q "b080_${m}_postcheck.sql: every required check ok"
  ok "B7 apply $m with its phrase: preflight, applied, postcheck passed" $?; [ $rc = 0 ] || echo "$out" | tail -8
done
[ "$(applied)" = "0127 0128 0129 0130 0132 0133 0134 0135" ]; ok "B8 all eight recorded, in order" $?
out=$(run_step "$APPLY" MIGRATIONS="0132" AUTHORIZE="$(phrase 0132)"); [ $? != 0 ]; ok "B9 0132 again: refused" $?
psql -At -d $S -c "select value from app_settings where key = 'legacy_booking'" | grep -qx allowed; ok "B10 after 0133 the legacy door is open (existing installs keep working until the switch)" $?
# S1 (9 Dec): the switch step
SW="Legacy booking switch, close the doors (legacy_switch_close)"
out=$(run_step "$SW" AUTHORIZE="close the doors"); [ $? != 0 ] && echo "$out" | grep -q "needs authorize exactly" \
  && psql -At -d $S -c "select value from app_settings where key = 'legacy_booking'" | grep -qx allowed; ok "B11 the switch without its exact phrase: refused, the door stays open" $?
out=$(run_step "$SW" AUTHORIZE="close the legacy booking doors on staging"); rc=$?
[ $rc = 0 ] && echo "$out" | grep -q "b080_switch_preflight.sql: every required check ok" && echo "$out" | grep -q "b080_switch_postcheck.sql: every required check ok" \
  && psql -At -d $S -c "select value from app_settings where key = 'legacy_booking'" | grep -qx refused; ok "B12 with its phrase: preflight, closed, postcheck" $?; [ $rc = 0 ] || echo "$out" | tail -6
out=$(run_step "$SW" AUTHORIZE="close the legacy booking doors on staging"); [ $? != 0 ] && echo "$out" | grep -q "switch preflight failed"; ok "B13 a second run: the preflight stops it (the door is already closed), nothing changed" $?
psql -q -d $S -c "delete from app_settings where key = 'legacy_booking'"
out=$(run_step "$SW" AUTHORIZE="close the legacy booking doors on staging"); [ $? != 0 ] && echo "$out" | grep -q "switch preflight failed" \
  && [ -z "$(psql -At -d $S -c "select value from app_settings where key = 'legacy_booking'")" ]; ok "B14 a missing setting: the preflight stops it and no row is invented (missing = closed already)" $?
echo; [ $FAILS = 0 ] && echo "STAGING 0.8.0 B STEPS: PASS" || echo "STAGING 0.8.0 B STEPS: $FAILS FAILED"
exit $([ $FAILS = 0 ] && echo 0 || echo 1)
