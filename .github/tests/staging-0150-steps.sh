#!/usr/bin/env bash
# 0150 (Main, 16 Dec): staging-db.yml's OWN apply step (read from the YAML) for 0150 club applications, run against a
# LOCAL database built like staging at the 0.9.0 base (0149 recorded). Never staging. Every refusal must leave nothing
# applied and nothing recorded; the authorized run applies, records and passes the postcheck.
#   PSQL="sudo -u postgres psql" SRC=club090 bash .github/tests/staging-0150-steps.sh   (SRC: a database at 0149, without 0150)
set -u
cd "$(dirname "$0")/../.."
PSQLC=${PSQL:-psql}; T=staging0150_steps; SRC=${SRC:-club090}; BIN=
$PSQLC -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (supabase/tests/club090/build.sh)"; exit 2; }
trap '$PSQLC -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1; rm -rf "$BIN"; git checkout -q -- supabase/migrations/0150_club_applications.sql' EXIT
[ "$($PSQLC -X -At -d $T -c "select to_regclass('public.club_applications') is null")" = t ] || { echo "$SRC already has 0150"; exit 2; }
$PSQLC -X -q -d $T -v ON_ERROR_STOP=1 -c "create schema if not exists staging_meta; create table if not exists staging_meta.applied (name text primary key, applied_at timestamptz not null default now(), sha text)" >/dev/null
ls supabase/migrations | grep -vE '^015[0-3]_' | sed "s/.*/insert into staging_meta.applied (name) values ('&') on conflict do nothing;/" | $PSQLC -X -q -d $T >/dev/null
# the workflow calls plain `psql "$DB"`: a wrapper that runs it as the cluster's owner against this database
BIN=$(mktemp -d); printf '#!/usr/bin/env bash\nexec %s "$@"\n' "$PSQLC" > "$BIN/psql"; chmod +x "$BIN/psql"
DB="dbname=$T"
STEP=$(python3 -c "import yaml; w=yaml.safe_load(open('.github/workflows/staging-db.yml')); print([s['run'] for j in w['jobs'].values() for s in j['steps'] if s.get('name')=='Apply exactly the migrations named'][0])")
REVIEWED=$(git rev-parse HEAD)
bstage() { $PSQLC -X -At -d $T -c "select count(*) || '|' || coalesce(max(name), 'none') from staging_meta.applied where name ~ '^[0-9]{4}_[a-z0-9_]+[.]sql\$'"; }
bstart() { $PSQLC -X -At -d $T -c "select to_char((max(applied_at) + interval '1 second') at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') from staging_meta.applied"; }
run_apply() { (PATH="$BIN:$PATH" DB="$DB" MIGRATIONS="$1" AUTHORIZE="$2" EXPECTED_SHA="${PIN-$REVIEWED}" BACKUP_OK="${BOK-true}" BACKUP_LINE="local backup" \
  BACKUP_CREATED="${BCREATED-$(bstart)}" BACKUP_STAGE="${BSTAGE-$(bstage)}" bash -e -c "$STEP") 2>&1; }
recorded() { $PSQLC -X -At -d $T -c "select count(*) from staging_meta.applied where name like '0150\_%'"; }
untouched() { [ "$(recorded)" = 0 ] && [ "$($PSQLC -X -At -d $T -c "select to_regclass('public.club_applications') is null")" = t ]; }
pass=0; fail=0; ok() { if [ "$2" = 0 ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1"; echo "$out" | tail -4 | sed 's/^/     /'; fail=$((fail+1)); fi; }
P="apply 0150 club applications on staging"

out=$(run_apply 0150 "apply 0150 on staging"); [ $? != 0 ] && echo "$out" | grep -q "needs its own authorization" && untouched; ok "G1 a wrong phrase is refused; nothing applied" $?
out=$(run_apply "0149 0150" "$P"); [ $? != 0 ] && untouched; ok "G2 two numbers in one run are refused" $?
out=$(PIN= run_apply 0150 "$P"); [ $? != 0 ] && echo "$out" | grep -q "needs expected_sha" && untouched; ok "G3 no reviewed commit named: refused" $?
BEFORE=$(git rev-parse "$(git rev-list -n1 HEAD -- docs/club/090/backend-manifest-0150.json)~1")   # a commit without the reviewed manifest
out=$(PIN=$BEFORE run_apply 0150 "$P"); [ $? != 0 ] && echo "$out" | grep -q "differ from the reviewed commit" && untouched; ok "G4 a named commit whose file, checks or manifest differ: refused" $?
out=$(BOK=false run_apply 0150 "$P"); [ $? != 0 ] && echo "$out" | grep -qi "backup" && untouched; ok "G5 no verified staging backup: refused" $?
out=$(BSTAGE="141|0148_club_onboarding.sql" run_apply 0150 "$P"); [ $? != 0 ] && echo "$out" | grep -q "is not staging's stage now" && untouched; ok "G6 a backup taken at another stage: refused" $?
git diff --quiet HEAD -- supabase/migrations/0150_club_applications.sql || { echo "the 0150 file has uncommitted changes: refusing to run"; exit 2; }
echo "-- edited" >> supabase/migrations/0150_club_applications.sql
out=$(run_apply 0150 "$P"); [ $? != 0 ] && echo "$out" | grep -q "differs from its reviewed manifest" && untouched; ok "G7 a file that is not byte for byte the manifest's: refused" $?
git checkout -q -- supabase/migrations/0150_club_applications.sql
$PSQLC -X -q -d $T -c "delete from staging_meta.applied where name like '0149\_%'" >/dev/null
out=$(run_apply 0150 "$P"); [ $? != 0 ] && echo "$out" | grep -q "needs 0149 applied first" && untouched; ok "G8 0149 not recorded: refused" $?
$PSQLC -X -q -d $T -c "insert into staging_meta.applied (name) values ('0149_internal_helper_grants.sql')" >/dev/null
P51="apply 0151 staff account deletion on staging"
recorded51() { $PSQLC -X -At -d $T -c "select count(*) from staging_meta.applied where name like '0151\_%'"; }
out=$(run_apply 0151 "$P51"); [ $? != 0 ] && echo "$out" | grep -q "needs 0150 applied first" && [ "$(recorded51)" = 0 ] && untouched; ok "G9 0151 before 0150: refused" $?
out=$(run_apply 0150 "$P"); rc=$?; [ $rc = 0 ] && [ "$(recorded)" = 1 ] && echo "$out" | grep -q "running the postcheck" && ! echo "$out" | grep -q "STOP"
ok "A1 authorized: preflight ok, applied, recorded, postcheck ok" $?
out=$(run_apply 0150 "$P"); [ "$(recorded)" = 1 ]; ok "A2 a second run changes nothing (still recorded once)" $?
out=$(run_apply 0151 "$P"); [ $? != 0 ] && echo "$out" | grep -q "needs its own authorization" && [ "$(recorded51)" = 0 ]; ok "G10 0151 with 0150's phrase: refused" $?
out=$(run_apply 0151 "$P51"); rc=$?; [ $rc = 0 ] && [ "$(recorded51)" = 1 ] && echo "$out" | grep -q "running the postcheck" && ! echo "$out" | grep -q "STOP"
ok "A3 0151 authorized after 0150: preflight ok, applied, recorded, postcheck ok" $?
rec() { $PSQLC -X -At -d $T -c "select count(*) from staging_meta.applied where name like '$1\_%'"; }
out=$(run_apply 0153 "apply 0153 s9 hardening on staging"); [ $? != 0 ] && echo "$out" | grep -q "needs 0152 applied first" && [ "$(rec 0153)" = 0 ]; ok "G11 0153 before 0152: refused" $?
out=$(run_apply 0152 "apply 0152 club reports and policy on staging"); rc=$?; [ $rc = 0 ] && [ "$(rec 0152)" = 1 ] && echo "$out" | grep -q "running the postcheck" && ! echo "$out" | grep -q "STOP"
ok "A4 0152 authorized after 0151: preflight ok, applied, recorded, postcheck ok" $?
out=$(run_apply 0153 "apply 0153 s9 hardening on staging"); rc=$?; [ $rc = 0 ] && [ "$(rec 0153)" = 1 ] && echo "$out" | grep -q "running the postcheck" && ! echo "$out" | grep -q "STOP"
ok "A5 0153 (the stage's final hardening) authorized after 0152: applied, recorded, postcheck ok" $?
echo "summary: $pass PASS, $fail FAIL"
[ $fail -eq 0 ] && echo "STAGING s9 (0150-0153) STEPS: PASS" || { echo "STAGING s9 (0150-0153) STEPS: FAIL"; exit 1; }
