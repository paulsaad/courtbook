#!/usr/bin/env bash
# Rehearses the staging-db.yml steps for the M12 payment migrations (0105–0110, then 0114) LOCALLY: the workflow's
# own step scripts against a scratch database at every migration before 0105 (0103 and 0104 included) + the demo seed,
# where staging will be when M3 is due. Never touches staging.
# Needs a checkout that has 0103 (#170) and 0104 (#190) as well as M12 (#199), e.g. branch cand/3dec-integration.
#   PGHOST=127.0.0.1 PGUSER=postgres PGPASSWORD=<local password> bash .github/tests/staging-m12-steps.sh
#   (or, as the postgres user: sudo -u postgres env PATH=$PATH bash .github/tests/staging-m12-steps.sh)
set -u
cd "$(dirname "$0")/../.."
ROOT=$PWD
S=courtbook_wfm12; FAILS=0
export DB="postgresql:///$S" REF=localrehearsal GITHUB_SHA=0000000rehearsal
ok() { if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); fi; }
for n in 0103 0104 0105 0110 0114; do
  ls supabase/migrations/${n}_*.sql >/dev/null 2>&1 || { echo "this checkout has no migration $n: run on a checkout with #170, #190 and #199 (e.g. cand/3dec-integration)"; exit 2; }
done
TMP=$(mktemp -d); trap 'rm -rf "$TMP"; psql -q -d postgres -c "drop database if exists $S" >/dev/null 2>&1' EXIT
step() { python3 -c "import sys,yaml; w=yaml.safe_load(open(sys.argv[2] + '/.github/workflows/staging-db.yml')); r=[s['run'] for j in w['jobs'].values() for s in j['steps'] if s.get('name')==sys.argv[1]]; assert len(r)==1, sys.argv[1]; print(r[0])" "$1" "${2:-$ROOT}"; }
run_step() { local name=$1; shift; (env "$@" bash -e -c "$(step "$name")") 2>&1; }
APPLY="Apply exactly the migrations named"
RO="M12 payment preflight or postcheck, read only (m12_preflight, m12_postcheck)"
ro() { env MIGRATIONS="$2" bash -e -c "$(step "$RO" | sed "s/\${{ inputs.action }}/$1/")" 2>&1; }
applied() { psql -At -d $S -c "select coalesce(string_agg(left(name,4), ' ' order by name), '-') from staging_meta.applied where name >= '0105' and name < '0111' or name like '0114%'"; }
fp() { psql -At -d $S -f supabase/tests/schema_fingerprint.sql | md5sum | cut -c1-12; }
# the money already on staging (columns that exist before 0105): counts, totals and a digest of every row
money() { psql -At -d $S -c "select (select count(*) || ' payments · ' || coalesce(sum(total_usd), 0) || ' · ' || coalesce(md5(string_agg(id || status::text || provider || total_usd || coalesce(paid_at::text, '') || collected, ';' order by id)), '-') from payments)
  || ' | ' || (select count(*) || ' bookings · ' || coalesce(md5(string_agg(id || status::text || coalesce(price_usd, 0) || coalesce(fee_usd, 0) || start_at, ';' order by id)), '-') from bookings)"; }
phrase() { echo "apply $1 payments on staging"; }

psql -q -d postgres -c "drop database if exists $S" -c "create database $S" >/dev/null
psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
psql -q -d $S -c "create schema staging_meta; create table staging_meta.applied (name text primary key, applied_at timestamptz not null default now(), sha text)" >/dev/null
for f in $(ls supabase/migrations/*.sql | sort); do
  n=$(basename "$f"); [ "${n:0:4}" \< 0105 ] || continue
  { cat "$f"; echo; echo "insert into staging_meta.applied (name) values ('$n');"; } | psql -q -d $S -v ON_ERROR_STOP=1 -1 >/dev/null 2>&1 || { echo "setup failed: $n"; exit 2; }
done
psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null || exit 2
# money as staging has it today: two paid simulated bookings at the demo club, one of them since cancelled and
# refunded
P=5a0e0105-0000-4000-8000-000000000001
psql -q -d $S -v ON_ERROR_STOP=1 <<SQL >/dev/null || { echo "setup failed: money"; exit 2; }
insert into auth.users (id, email) values ('$P', 'm12-rehearsal@courtbook.test');
with k as (select id, club_id from courts where club_id = (select id from clubs where slug = 'batroun') order by sort limit 2),
b as (insert into bookings (club_id, court_id, player_id, status, source, start_at, end_at, price_usd, fee_usd)
      select club_id, id, '$P', 'confirmed', 'app', ((((now() at time zone 'Asia/Beirut')::date + 3) + time '18:00') at time zone 'Asia/Beirut'), ((((now() at time zone 'Asia/Beirut')::date + 3) + time '19:00') at time zone 'Asia/Beirut'), 30, 1 from k
      returning id, club_id)
insert into payments (booking_id, profile_id, club_id, provider, amount_usd, fee_usd, total_usd, status, paid_at)
select id, '$P', club_id, 'simulated', 30, 1, 31, 'paid', now() from b;
update bookings set status = 'cancelled', cancelled_at = now()
  where id = (select booking_id from payments order by booking_id limit 1);
update payments set status = 'refunded', refunded_at = now() where booking_id = (select booking_id from payments order by booking_id limit 1);
SQL
base=$(fp); money0=$(money)
echo "start: 0001–0104 + seed; schema $base; $money0"

# 1. read-only checks
out=$(ro m12_preflight 0105); ok "m12_preflight 0105 passes at 0104" $?
out=$(ro m12_postcheck 0105); [ $? != 0 ]; ok "m12_postcheck 0105 fails before 0105" $?
out=$(ro m12_preflight 0111); [ $? != 0 ] && echo "$out" | grep -q "must be exactly one of"; ok "the read-only action refuses a number that is not M12" $?
[ "$(fp)" = "$base" ]; ok "read-only checks changed nothing" $?

# 2. authorization, one at a time
out=$(run_step "$APPLY" MIGRATIONS="0105"); [ $? != 0 ] && echo "$out" | grep -q "needs its own authorization" && [ "$(fp)" = "$base" ]
ok "0105 without authorization: refused, nothing applied" $?
out=$(run_step "$APPLY" MIGRATIONS="0105" AUTHORIZE="$(phrase 0106)"); [ $? != 0 ] && [ "$(fp)" = "$base" ]
ok "0105 with 0106's phrase: refused, nothing applied" $?
out=$(run_step "$APPLY" MIGRATIONS="0105" AUTHORIZE="apply 0105 payments on live"); [ $? != 0 ] && [ "$(fp)" = "$base" ]
ok "0105 with a live-worded phrase: refused, nothing applied" $?
out=$(run_step "$APPLY" MIGRATIONS="0105 0106" AUTHORIZE="$(phrase 0105)"); [ $? != 0 ] && echo "$out" | grep -q "one at a time" && [ "$(fp)" = "$base" ]
ok "0105 and 0106 together: refused, nothing applied" $?

# 3. order
out=$(run_step "$APPLY" MIGRATIONS="0106" AUTHORIZE="$(phrase 0106)"); [ $? != 0 ] && echo "$out" | grep -q "needs 0105 applied first" && [ "$(fp)" = "$base" ]
ok "0106 before 0105: refused" $?
out=$(run_step "$APPLY" MIGRATIONS="0114" AUTHORIZE="$(phrase 0114)"); [ $? != 0 ] && echo "$out" | grep -q "needs 0110 applied first" && [ "$(fp)" = "$base" ]
ok "0114 before 0110: refused" $?
rec=$(psql -At -d $S -c "select name from staging_meta.applied where name like '0104%'")
psql -q -d $S -c "delete from staging_meta.applied where name = '$rec'" >/dev/null
out=$(run_step "$APPLY" MIGRATIONS="0105" AUTHORIZE="$(phrase 0105)"); rc=$?
psql -q -d $S -c "insert into staging_meta.applied (name) values ('$rec')" >/dev/null
[ $rc != 0 ] && echo "$out" | grep -q "needs 0104 applied first" && [ "$(fp)" = "$base" ]
ok "0105 while 0104 is not recorded: refused" $?

# 4. a real preflight STOP: a real payment provider configured in the database
psql -q -d postgres -c "alter database $S set app.payment_provider = 'rehearsal_real'" >/dev/null
out=$(run_step "$APPLY" MIGRATIONS="0105" AUTHORIZE="$(phrase 0105)"); rc=$?
psql -q -d postgres -c "alter database $S reset app.payment_provider" >/dev/null
[ $rc != 0 ] && echo "$out" | grep -q "0105 preflight failed: nothing was applied" && [ "$(fp)" = "$base" ] && [ "$(applied)" = - ]
ok "a real payment provider configured: the 0105 preflight refuses, nothing applied" $?

# 5. the seven steps in order, each authorized, preflight, applied, postcheck, recorded; each again refused
want=""
for m in 0105 0106 0107 0108 0109 0110 0114; do
  if [ $m = 0114 ]; then
    # the agreed rollout order (4 Dec): 0114 comes after 0111 and 0112. Before them it is refused; then both are applied
    # by their own steps (0111 held), and 0114 follows.
    out=$(run_step "$APPLY" MIGRATIONS="0114" AUTHORIZE="$(phrase 0114)"); [ $? != 0 ] && echo "$out" | grep -q "needs 0111 0112 first"
    ok "0114 after 0110 but before 0111 and 0112: refused by the agreed order" $?
    psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/recovery/0111_pause_photo_uploads.sql >/dev/null
    out=$(run_step "$APPLY" MIGRATIONS="0111" AUTHORIZE="apply 0111 photo pre-approval on staging"); ok "  0111 applied by its own step (held)" $?
    out=$(run_step "$APPLY" MIGRATIONS="0112" AUTHORIZE="apply 0112 apple token storage on staging"); ok "  0112 applied by its own step" $?
  fi
  here=$(fp)
  out=$(run_step "$APPLY" MIGRATIONS="$m" AUTHORIZE="$(phrase $m)"); rc=$?
  want="${want:+$want }$m"
  [ $rc = 0 ] && echo "$out" | grep -q "$m: authorized; running the preflight" && echo "$out" | grep -q "_${m}_postcheck.sql: every required check ok" && [ "$(applied)" = "$want" ]
  ok "apply $m: authorized, preflight, applied, postcheck passed, recorded" $?; [ $rc = 0 ] || { echo "$out" | tail -15; break; }
  [ "$(fp)" != "$here" ]; ok "  $m changed the schema" $?
  after=$(fp)
  out=$(run_step "$APPLY" MIGRATIONS="$m" AUTHORIZE="$(phrase $m)"); [ $? != 0 ] && echo "$out" | grep -q "already applied" && [ "$(fp)" = "$after" ]
  ok "  $m again: refused" $?
  out=$(ro m12_postcheck $m); ok "  m12_postcheck $m passes" $?
  out=$(ro m12_preflight $m); [ $? != 0 ]; ok "  m12_preflight $m refuses once $m is applied" $?
done
[ "$(money)" = "$money0" ]; ok "payments and bookings unchanged by the whole sequence ($(money))" $?

# 6. a postcheck failure after the commit: says IS APPLIED and names the forward recovery (rehearsed on 0114's step,
# against a database rebuilt to 0110)
psql -q -d $S -c "delete from staging_meta.applied where name like '0114%'" >/dev/null
psql -q -d $S -v ON_ERROR_STOP=1 -c "set matchslot.undo_0114 = 'x'" -f supabase/rollback/0114_down.sql >/dev/null 2>&1 \
  || psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/rollback/0114_down.sql >/dev/null 2>&1
out=$(ro m12_preflight 0114)
if [ $? = 0 ]; then
  F=$(mktemp /tmp/pcm12.XXXXXX.sql); chmod 644 "$F"; echo "select 'forced failure (rehearsal)', false, ''" > "$F"
  out=$(env MIGRATIONS="0114" AUTHORIZE="$(phrase 0114)" bash -e -c "$(step "$APPLY" | sed "s|supabase/live/m12_\${n}_\${migm12}_postcheck.sql|$F|")" 2>&1); rc=$?; rm -f "$F"
  [ $rc != 0 ] && echo "$out" | grep -q "0114 IS APPLIED" && echo "$out" | grep -q "Recovery is forward" && psql -At -d $S -c "select count(*) from staging_meta.applied where name like '0114%'" | grep -qx 1
  ok "a postcheck failure after the commit: the job fails, says 0114 IS APPLIED (recorded) and names the forward recovery" $?
  out=$(ro m12_postcheck 0114); ok "  the real 0114 postcheck passes" $?
else
  echo "FAIL  (setup) could not return to 0110 with 0114_down for the postcheck-failure case"; FAILS=$((FAILS+1))
fi

echo; [ $FAILS = 0 ] && echo "STAGING M12 WORKFLOW REHEARSAL: PASS" || echo "STAGING M12 WORKFLOW REHEARSAL: $FAILS FAILED"
exit $((FAILS > 0))
