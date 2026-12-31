#!/usr/bin/env bash
# Rehearses the staging-db.yml gates for the 0.7.0 staging release 2 (0115 booking notices, 0116 coach reports, 0117 photo
# screening, 0118 refund backlog) and its follow-up (0119 notice delivery retry, 0121 conversations and read state, 0122 notifications Realtime) LOCALLY: the workflow's own step scripts against a scratch database at every migration
# up to 0114 + the demo seed, with uploads paused as on staging. Never touches staging.
#   sudo -u postgres env PATH=$PATH bash .github/tests/staging-0115-0118-steps.sh
set -u
cd "$(dirname "$0")/../.."
ROOT=$PWD
S=courtbook_wf0115; FAILS=0
export DB="postgresql:///$S" REF=localrehearsal GITHUB_SHA=0000000rehearsal
ok() { if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); fi; }
trap 'psql -q -d postgres -c "drop database if exists $S" >/dev/null 2>&1' EXIT
step() { python3 -c "import sys,yaml; w=yaml.safe_load(open(sys.argv[2] + '/.github/workflows/staging-db.yml')); r=[s['run'] for j in w['jobs'].values() for s in j['steps'] if s.get('name')==sys.argv[1]]; assert len(r)==1, sys.argv[1]; print(r[0])" "$1" "${2:-$ROOT}"; }
run_step() { local name=$1; shift; (env "$@" bash -e -c "$(step "$name")") 2>&1; }
APPLY="Apply exactly the migrations named"
RO="0115-0124 (staging release 2, follow-up and 0.8.0 confirmations and push) preflight or postcheck, read only (r070_preflight / r070_postcheck)"
HEALTH="Booking notices that could not be written, read only (notices_health)"
UNDO=$(python3 -c "import yaml; w=yaml.safe_load(open('.github/workflows/staging-db.yml')); print([s['name'] for j in w['jobs'].values() for s in j['steps'] if str(s.get('if','')).strip() == \"inputs.action == 'undo_0099_0101'\"][0])")
ro() { run_step "$RO" ACTION="$1" MIGRATIONS="$2"; }
applied() { psql -At -d $S -c "select coalesce(string_agg(left(name,4), ' ' order by name), '-') from staging_meta.applied where name >= '0115'"; }
fp() { psql -At -d $S -f supabase/tests/schema_fingerprint.sql | md5sum | cut -c1-12; }
P17="apply 0117 photo screening on staging"; P22="apply 0122 notifications realtime on staging"; P23="apply 0123 booking confirmations on staging"; P24="apply 0124 push infrastructure on staging"

psql -q -d postgres -c "drop database if exists $S" -c "create database $S" >/dev/null
psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
psql -q -d $S -v ON_ERROR_STOP=1 -c "alter table auth.users add column if not exists email_confirmed_at timestamptz, add column if not exists last_sign_in_at timestamptz, add column if not exists banned_until timestamptz" >/dev/null || exit 2
psql -q -d $S -c "create schema staging_meta; create table staging_meta.applied (name text primary key, applied_at timestamptz not null default now(), sha text)" >/dev/null
for f in $(ls supabase/migrations/*.sql | sort); do
  n=$(basename "$f"); [ "${n:0:4}" \< 0115 ] || continue
  { cat "$f"; echo; echo "insert into staging_meta.applied (name) values ('$n');"; } | psql -q -d $S -v ON_ERROR_STOP=1 -1 >/dev/null 2>&1 || { echo "setup failed: $n"; exit 2; }
done
psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null || exit 2
base=$(fp)
echo "start: every migration up to 0114 + seed; schema $base"

# 1. read-only checks before anything
out=$(ro r070_preflight 0115); ok "0115 preflight passes at 0114" $?
out=$(ro r070_postcheck 0115); [ $? != 0 ]; ok "0115 postcheck fails before 0115" $?
out=$(ro r070_preflight 0199); a=$?; out2=$(ro r070_preflight 0120); b=$?; [ $a != 0 ] && [ $b != 0 ] && echo "$out" | grep -q "exactly one of 0115"; ok "a number outside 0115-0124 (and the retired 0120) is refused by the check action" $?
[ "$(fp)" = "$base" ]; ok "read-only checks changed nothing" $?

# 2. order and one-at-a-time
out=$(run_step "$APPLY" MIGRATIONS="0115 0116"); [ $? != 0 ] && echo "$out" | grep -q "one at a time" && [ "$(applied)" = - ]; ok "0115 and 0116 together: refused, nothing applied" $?
out=$(run_step "$APPLY" MIGRATIONS="0116"); [ $? != 0 ] && echo "$out" | grep -q "needs 0115 applied first" && [ "$(fp)" = "$base" ]; ok "0116 before 0115: refused" $?
out=$(run_step "$APPLY" MIGRATIONS="0118"); [ $? != 0 ] && [ "$(fp)" = "$base" ]; ok "0118 before 0117: refused" $?

# 3. apply 0115 and 0116: preflight, applied, postcheck
for m in 0115 0116; do
  out=$(run_step "$APPLY" MIGRATIONS="$m"); rc=$?
  [ $rc = 0 ] && echo "$out" | grep -q "$m: running the preflight" && echo "$out" | grep -q "every required check ok" && echo "$out" | grep -q "$m: applied and recorded (committed); running the postcheck"
  ok "apply $m: preflight, applied, postcheck passed, recorded" $?; [ $rc = 0 ] || echo "$out" | tail -8
done
[ "$(applied)" = "0115 0116" ]; ok "staging_meta.applied records 0115 0116" $?
out=$(run_step "$APPLY" MIGRATIONS="0115"); [ $? != 0 ] && echo "$out" | grep -q "already applied"; ok "0115 again: refused" $?
out=$(run_step "$HEALTH"); ok "notices_health passes (no failure recorded)" $?
psql -q -d $S -c "insert into notice_failures (source, kind, sqlstate) values ('notify_booking_player', 'booking_cancelled', '23514')" >/dev/null
out=$(run_step "$HEALTH"); [ $? != 0 ] && echo "$out" | grep -q "STOP.*H1"; ok "notices_health STOPs on a failure in the last 24 hours" $?
psql -q -d $S -c "delete from notice_failures" >/dev/null

# 4. 0117: its own phrase, uploads paused
s16=$(fp)
out=$(run_step "$APPLY" MIGRATIONS="0117"); [ $? != 0 ] && echo "$out" | grep -q "needs its own authorization" && [ "$(fp)" = "$s16" ]; ok "0117 without its phrase: refused" $?
psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/recovery/0111_resume_photo_uploads.sql >/dev/null
out=$(run_step "$APPLY" MIGRATIONS="0117" AUTHORIZE="$P17"); [ $? != 0 ] && echo "$out" | grep -q "0117 preflight failed: nothing was applied" && [ "$(fp)" = "$s16" ]; ok "0117 with uploads NOT paused: the preflight refuses, nothing applied" $?
psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/recovery/0111_pause_photo_uploads.sql >/dev/null
out=$(run_step "$APPLY" MIGRATIONS="0117" AUTHORIZE="$P17"); rc=$?
[ $rc = 0 ] && echo "$out" | grep -q "photos_0117_postcheck.sql: every required check ok"; ok "apply 0117 (paused, authorized): applied, postcheck passed" $?; [ $rc = 0 ] || echo "$out" | tail -8
out=$(psql -X -d $S -c "select set_player_photo(gen_random_uuid(), '\\x00'::bytea, 64, 64)" 2>&1); echo "$out" | grep -q "permission denied\|uploads_paused"; ok "after 0117 the old writer can no longer publish" $?

# 5. 0118
out=$(run_step "$APPLY" MIGRATIONS="0118"); rc=$?
[ $rc = 0 ] && echo "$out" | grep -q "payments_0118_postcheck.sql: every required check ok"; ok "apply 0118: applied, postcheck passed" $?
[ "$(applied)" = "0115 0116 0117 0118" ]; ok "all four recorded, in order" $?
for m in 0115 0116 0117 0118; do out=$(ro r070_postcheck $m); ok "r070_postcheck $m passes after the release" $?; done

# 6. undo: newest first; 0117 has none
s18=$(fp)
out=$(run_step "$UNDO" CONFIRM=$REF MIGRATIONS=0115); [ $? != 0 ] && echo "$out" | grep -q "after 0115 are applied" && [ "$(fp)" = "$s18" ]; ok "undo 0115 while later ones are applied: refused" $?
out=$(run_step "$UNDO" CONFIRM=$REF MIGRATIONS=0117); [ $? != 0 ] && [ "$(fp)" = "$s18" ]; ok "0117 cannot be undone by the workflow" $?
out=$(run_step "$UNDO" CONFIRM=$REF MIGRATIONS=0118); [ $? = 0 ] && [ "$(applied)" = "0115 0116 0117" ]; ok "undo 0118: done, forgotten" $?
out=$(run_step "$APPLY" MIGRATIONS="0118"); [ $? = 0 ] && [ "$(applied)" = "0115 0116 0117 0118" ]; ok "0118 applied again after its undo" $?

# 7. follow-up: 0119 (notice delivery retry), 0121 (conversations), then 0122 (Realtime, its own phrase)
s18=$(fp)
out=$(run_step "$APPLY" MIGRATIONS="0121"); [ $? != 0 ] && echo "$out" | grep -q "needs 0119 applied first" && [ "$(fp)" = "$s18" ]; ok "0121 before 0119: refused" $?
out=$(run_step "$APPLY" MIGRATIONS="0122" AUTHORIZE="$P22"); [ $? != 0 ] && [ "$(fp)" = "$s18" ]; ok "0122 before 0121: refused" $?
out=$(run_step "$APPLY" MIGRATIONS="0119 0121"); [ $? != 0 ] && echo "$out" | grep -q "one at a time" && [ "$(fp)" = "$s18" ]; ok "0119 and 0121 together: refused" $?
out=$(run_step "$APPLY" MIGRATIONS="0119"); rc=$?
[ $rc = 0 ] && echo "$out" | grep -q "notices_0119_preflight.sql: every required check ok" && echo "$out" | grep -q "notices_0119_postcheck.sql: every required check ok"
ok "apply 0119: preflight, applied, postcheck passed" $?; [ $rc = 0 ] || echo "$out" | tail -8
out=$(run_step "$HEALTH"); ok "notices_health passes with 0119 (nothing waiting)" $?
# a queued row that has waited 40 minutes (the seed has no booking: written without the foreign-key check, superuser only)
psql -q -d $S -c "set session_replication_role = replica" -c "insert into notice_outbox (profile_id, booking_id, kind, created_at) values (gen_random_uuid(), gen_random_uuid(), 'booking_cancelled', now() - interval '40 minutes')" >/dev/null
out=$(run_step "$HEALTH"); [ $? != 0 ] && echo "$out" | grep -q "STOP.*H3"; ok "notices_health STOPs on a notice waiting over 30 minutes" $?
out=$(run_step "$UNDO" CONFIRM=$REF MIGRATIONS=0119); [ $? != 0 ] && echo "$out" | grep -q "refused or failed" && [ "$(applied)" = "0115 0116 0117 0118 0119" ]; ok "undo 0119 while a notice is pending: refused, nothing changed" $?
psql -q -d $S -c "delete from notice_outbox" >/dev/null
out=$(run_step "$APPLY" MIGRATIONS="0121"); rc=$?
[ $rc = 0 ] && echo "$out" | grep -q "conversations_0121_preflight.sql: every required check ok" && echo "$out" | grep -q "conversations_0121_postcheck.sql: every required check ok"
ok "apply 0121: preflight, applied, postcheck passed" $?; [ $rc = 0 ] || echo "$out" | tail -8
s21=$(fp)
out=$(run_step "$APPLY" MIGRATIONS="0122"); [ $? != 0 ] && echo "$out" | grep -q "needs its own authorization" && [ "$(fp)" = "$s21" ]; ok "0122 without its phrase: refused" $?
out=$(run_step "$APPLY" MIGRATIONS="0122" AUTHORIZE="$P22"); [ $? != 0 ] && echo "$out" | grep -q "0122 preflight failed: nothing was applied" && [ "$(applied)" = "0115 0116 0117 0118 0119 0121" ]; ok "0122 where Realtime is missing: the preflight refuses, nothing applied" $?
psql -q -d $S -c "create publication supabase_realtime" >/dev/null
out=$(run_step "$APPLY" MIGRATIONS="0122" AUTHORIZE="$P22"); rc=$?
[ $rc = 0 ] && echo "$out" | grep -q "realtime_0122_postcheck.sql: every required check ok" && [ "$(psql -At -d $S -c "select string_agg(tablename, ',') from pg_publication_tables where pubname = 'supabase_realtime'")" = notifications ]
ok "apply 0122 (authorized): notifications published, postcheck passed" $?; [ $rc = 0 ] || echo "$out" | tail -8
for m in 0119 0121 0122; do out=$(ro r070_postcheck $m); ok "r070_postcheck $m passes" $?; done
out=$(run_step "$UNDO" CONFIRM=$REF MIGRATIONS=0121); [ $? != 0 ] && echo "$out" | grep -q "after 0121 are applied"; ok "undo 0121 while 0122 is applied: refused" $?
out=$(run_step "$UNDO" CONFIRM=$REF MIGRATIONS=0122); [ $? = 0 ] && [ "$(psql -At -d $S -c "select count(*) from pg_publication_tables where pubname = 'supabase_realtime'")" = 0 ]; ok "undo 0122: unpublished, forgotten" $?
out=$(run_step "$UNDO" CONFIRM=$REF MIGRATIONS=0121); [ $? = 0 ] && [ "$(applied)" = "0115 0116 0117 0118 0119" ]; ok "undo 0121: forgotten (its rows stay, by design)" $?
out=$(run_step "$APPLY" MIGRATIONS="0121"); [ $? = 0 ] && [ "$(applied)" = "0115 0116 0117 0118 0119 0121" ]; ok "0121 applied again after its undo (re-apply continues from the kept rows)" $?

# 8. 0.8.0: 0123 (booking confirmations, its own phrase) after 0122; its undo refuses while a confirmation waits
out=$(run_step "$APPLY" MIGRATIONS="0123" AUTHORIZE="$P23"); [ $? != 0 ] && echo "$out" | grep -q "needs 0122 applied first" && [ "$(applied)" = "0115 0116 0117 0118 0119 0121" ]; ok "0123 before 0122: refused" $?
out=$(run_step "$APPLY" MIGRATIONS="0122" AUTHORIZE="$P22"); [ $? = 0 ]; ok "0122 applied again" $?
out=$(ro r070_preflight 0123); ok "0123 preflight passes at 0122" $?
out=$(ro r070_postcheck 0123); [ $? != 0 ]; ok "0123 postcheck fails before 0123" $?
s22=$(fp)
out=$(run_step "$APPLY" MIGRATIONS="0123"); [ $? != 0 ] && echo "$out" | grep -q "needs its own authorization" && [ "$(fp)" = "$s22" ]; ok "0123 without its phrase: refused, nothing changed" $?
out=$(run_step "$APPLY" MIGRATIONS="0123" AUTHORIZE="$P22"); [ $? != 0 ] && echo "$out" | grep -q "needs its own authorization" && [ "$(fp)" = "$s22" ]; ok "0123 with another migration's phrase: refused" $?
out=$(run_step "$APPLY" MIGRATIONS="0122 0123" AUTHORIZE="$P23"); [ $? != 0 ] && [ "$(fp)" = "$s22" ]; ok "0123 together with another number: refused" $?
out=$(run_step "$APPLY" MIGRATIONS="0123" AUTHORIZE="$P23"); rc=$?
[ $rc = 0 ] && echo "$out" | grep -q "confirmations_0123_preflight.sql: every required check ok" && echo "$out" | grep -q "confirmations_0123_postcheck.sql: every required check ok" \
  && [ "$(applied)" = "0115 0116 0117 0118 0119 0121 0122 0123" ]
ok "apply 0123 (authorized): preflight, applied, postcheck passed" $?; [ $rc = 0 ] || echo "$out" | tail -8
out=$(ro r070_postcheck 0123); ok "r070_postcheck 0123 passes" $?
out=$(ro r070_preflight 0123); [ $? != 0 ] && echo "$out" | grep -q "P1 nothing of 0123 is here yet"; ok "r070_preflight 0123 fails once applied" $?
out=$(run_step "$UNDO" CONFIRM=$REF MIGRATIONS=0122); [ $? != 0 ] && echo "$out" | grep -q "after 0122 are applied"; ok "undo 0122 while 0123 is applied: refused" $?
s23=$(fp)
psql -q -d $S -c "set session_replication_role = replica" -c "insert into notice_outbox (source, profile_id, booking_id, kind) values ('booking', gen_random_uuid(), gen_random_uuid(), 'booking_confirmed')" >/dev/null
out=$(run_step "$UNDO" CONFIRM=$REF MIGRATIONS=0123); [ $? != 0 ] && echo "$out" | grep -q "refused or failed" && [ "$(fp)" = "$s23" ] && [ "$(applied | awk '{print $NF}')" = 0123 ]; ok "undo 0123 while a confirmation waits in the queue: refused, nothing changed" $?
psql -q -d $S -c "delete from notice_outbox" >/dev/null
out=$(run_step "$UNDO" CONFIRM=$REF MIGRATIONS=0123); [ $? = 0 ] && [ "$(fp)" = "$s22" ] && [ "$(applied | awk '{print $NF}')" = 0122 ]; ok "undo 0123: schema back to 0122, forgotten" $?
out=$(run_step "$APPLY" MIGRATIONS="0123" AUTHORIZE="$P23"); [ $? = 0 ] && [ "$(fp)" = "$s23" ]; ok "0123 applied again after its undo (same schema)" $?

# 9. 0.8.0: 0124 (push infrastructure, own phrase) after 0123; its undo refuses once phones are registered
s23b=$(fp)
out=$(run_step "$APPLY" MIGRATIONS="0124"); [ $? != 0 ] && echo "$out" | grep -q "needs its own authorization" && [ "$(fp)" = "$s23b" ]; ok "0124 without its phrase: refused, nothing changed" $?
out=$(run_step "$APPLY" MIGRATIONS="0124" AUTHORIZE="$P23"); [ $? != 0 ] && [ "$(fp)" = "$s23b" ]; ok "0124 with 0123's phrase: refused" $?
out=$(ro r070_postcheck 0124); [ $? != 0 ]; ok "0124 postcheck fails before 0124" $?
out=$(run_step "$APPLY" MIGRATIONS="0124" AUTHORIZE="$P24"); rc=$?
[ $rc = 0 ] && echo "$out" | grep -q "push_0124_preflight.sql: every required check ok" && echo "$out" | grep -q "push_0124_postcheck.sql: every required check ok" \
  && [ "$(applied | awk '{print $NF}')" = 0124 ]
ok "apply 0124 (authorized): preflight, applied, postcheck passed" $?; [ $rc = 0 ] || echo "$out" | tail -8
s24=$(fp)
out=$(run_step "$UNDO" CONFIRM=$REF MIGRATIONS=0123); [ $? != 0 ] && echo "$out" | grep -q "after 0123 are applied"; ok "undo 0123 while 0124 is applied: refused" $?
P=$(psql -At -d $S -c "insert into auth.users (id, phone) values (gen_random_uuid(), '+96170000124') returning id" | head -1)
psql -q -d $S -c "insert into push_devices (installation, profile_id, secret_hash, binding_id, token, platform) values (gen_random_uuid(), '$P', sha256('x'::bytea), gen_random_uuid(), 'ExponentPushToken[rehearsal-device-01]', 'ios')" >/dev/null
out=$(run_step "$UNDO" CONFIRM=$REF MIGRATIONS=0124); [ $? != 0 ] && [ "$(fp)" = "$s24" ]; ok "undo 0124 with a phone registered today: refused, nothing changed" $?
psql -q -d $S -c "delete from push_devices; delete from auth.users where id = '$P'" >/dev/null
out=$(run_step "$UNDO" CONFIRM=$REF MIGRATIONS=0124); [ $? = 0 ] && [ "$(fp)" = "$s23b" ] && [ "$(applied | awk '{print $NF}')" = 0123 ]; ok "undo 0124: schema back to 0123, forgotten" $?
out=$(run_step "$APPLY" MIGRATIONS="0124" AUTHORIZE="$P24"); [ $? = 0 ] && [ "$(fp)" = "$s24" ]; ok "0124 applied again after its undo (same schema)" $?

echo; [ $FAILS = 0 ] && echo "STAGING 0115-0122 WORKFLOW REHEARSAL: PASS" || echo "STAGING 0115-0122 WORKFLOW REHEARSAL: $FAILS FAILED"
exit $((FAILS > 0))
