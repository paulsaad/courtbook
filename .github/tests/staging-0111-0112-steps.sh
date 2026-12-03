#!/usr/bin/env bash
# Rehearses the staging-db.yml gates for 0111 (photo pre-approval) and 0112 (Apple token storage) LOCALLY: the
# workflow's own step scripts against a scratch database at every migration before 0111 (payments 0105–0110 excluded:
# the workflow refuses them) + the demo seed, where staging will be when M4 is due. Never touches staging.
#   PGHOST=127.0.0.1 PGUSER=postgres PGPASSWORD=<local password> bash .github/tests/staging-0111-0112-steps.sh
#   (or, as the postgres user: sudo -u postgres env PATH=$PATH bash .github/tests/staging-0111-0112-steps.sh)
set -u
cd "$(dirname "$0")/../.."
ROOT=$PWD
S=courtbook_wf0111; FAILS=0
export DB="postgresql:///$S" REF=localrehearsal GITHUB_SHA=0000000rehearsal
ok() { if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); fi; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"; psql -q -d postgres -c "drop database if exists $S" >/dev/null 2>&1' EXIT
step() { python3 -c "import sys,yaml; w=yaml.safe_load(open(sys.argv[2] + '/.github/workflows/staging-db.yml')); r=[s['run'] for j in w['jobs'].values() for s in j['steps'] if s.get('name')==sys.argv[1]]; assert len(r)==1, sys.argv[1]; print(r[0])" "$1" "${2:-$ROOT}"; }
run_in() { local name=$1 dir=$2; shift 2; (cd "$dir" && env "$@" bash -e -c "$(step "$name" "$dir")") 2>&1; }
run_step() { local name=$1; shift; run_in "$name" "$ROOT" "$@"; }
APPLY="Apply exactly the migrations named"
RO="0111 (photo pre-approval) or 0112 (Apple token storage) preflight or postcheck, read only"
UNDO=$(python3 -c "import yaml; w=yaml.safe_load(open('.github/workflows/staging-db.yml')); print([s['name'] for j in w['jobs'].values() for s in j['steps'] if str(s.get('if','')).strip() == \"inputs.action == 'undo_0099_0101'\"][0])")
ro() { env bash -e -c "$(step "$RO" | sed "s/\${{ inputs.action }}/$1/")" 2>&1; }
applied() { psql -At -d $S -c "select coalesce(string_agg(left(name,4), ' ' order by name), '-') from staging_meta.applied where name >= '0111'"; }
fp() { psql -At -d $S -f supabase/tests/schema_fingerprint.sql | md5sum | cut -c1-12; }
P11="apply 0111 photo pre-approval on staging"; P12="apply 0112 apple token storage on staging"

psql -q -d postgres -c "drop database if exists $S" -c "create database $S" >/dev/null
psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
# the auth.users columns real Supabase has and the 0111 activation gate reads (the shim leaves them out)
psql -q -d $S -v ON_ERROR_STOP=1 -c "alter table auth.users add column if not exists email_confirmed_at timestamptz, add column if not exists last_sign_in_at timestamptz, add column if not exists banned_until timestamptz" >/dev/null || exit 2
psql -q -d $S -c "create schema staging_meta; create table staging_meta.applied (name text primary key, applied_at timestamptz not null default now(), sha text)" >/dev/null
for f in $(ls supabase/migrations/*.sql | sort); do
  n=$(basename "$f"); [ "${n:0:4}" \< 0111 ] || continue
  case ${n:0:4} in 0105|0106|0107|0108|0109|0110) continue ;; esac
  { cat "$f"; echo; echo "insert into staging_meta.applied (name) values ('$n');"; } | psql -q -d $S -v ON_ERROR_STOP=1 -1 >/dev/null 2>&1 || { echo "setup failed: $n"; exit 2; }
done
psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null || exit 2
MOD=5a0e0111-0000-4000-8000-000000000002
psql -q -d $S -v ON_ERROR_STOP=1 -c "insert into auth.users (id, email) values ('$MOD', 'wf0111@courtbook.test')" >/dev/null || exit 2
base=$(fp)
echo "start: every migration before 0111 except payments, + seed (last applied: $(psql -At -d $S -c "select max(left(name,4)) from staging_meta.applied")); schema $base"

# 1. read-only checks at the start
out=$(ro preapproval_0111_preflight); [ $? != 0 ] && echo "$out" | grep -q "STOP   F5 activation gate" && echo "$out" | grep -q "STOP   F6 held"
ok "0111 preflight STOPs on the activation gate (no operational moderator) and the hold (uploads not paused)" $?
[ "$(echo "$out" | grep -c '^STOP')" = 2 ]; ok "  … and on nothing else" $?
out=$(ro preapproval_0111_postcheck); [ $? != 0 ]; ok "0111 postcheck fails before 0111" $?
out=$(ro apple_0112_preflight); ok "0112 preflight passes before 0112" $?
out=$(ro apple_0112_postcheck); [ $? != 0 ]; ok "0112 postcheck fails before 0112" $?
[ "$(fp)" = "$base" ]; ok "read-only checks changed nothing" $?

# 2. a migration without a reviewed step is refused, never applied by the generic path
mkdir -p "$TMP/co"; cp -r .github supabase "$TMP/co/"
echo "create table rehearsal_planted (x int);" > "$TMP/co/supabase/migrations/0115_rehearsal_planted.sql"
out=$(run_in "$APPLY" "$TMP/co" MIGRATIONS="0115"); [ $? != 0 ] && echo "$out" | grep -q "has no reviewed step" && [ "$(fp)" = "$base" ]
ok "a new migration (0115) without its own step: refused, nothing applied" $?
out=$(run_in "$APPLY" "$TMP/co" MIGRATIONS="0111 0115" AUTHORIZE="$P11"); [ $? != 0 ] && [ "$(fp)" = "$base" ] && [ "$(applied)" = - ]
ok "0111 together with an unwired migration: refused, nothing applied" $?

# 3. 0111 and 0112: one at a time, each with its own phrase
out=$(run_step "$APPLY" MIGRATIONS="0111 0112" AUTHORIZE="$P11"); [ $? != 0 ] && echo "$out" | grep -q "one at a time" && [ "$(applied)" = - ]
ok "0111 and 0112 together refused" $?
out=$(run_step "$APPLY" MIGRATIONS="0111"); [ $? != 0 ] && echo "$out" | grep -q "needs its own authorization" && [ "$(fp)" = "$base" ]
ok "0111 without authorization: refused, nothing applied" $?
out=$(run_step "$APPLY" MIGRATIONS="0111" AUTHORIZE="apply 0111 photo pre-approval on live"); [ $? != 0 ] && echo "$out" | grep -q "needs its own authorization" && [ "$(fp)" = "$base" ]
ok "0111 with the LIVE phrase: refused on staging, nothing applied" $?
out=$(run_step "$APPLY" MIGRATIONS="0111" AUTHORIZE="$P12"); [ $? != 0 ] && [ "$(fp)" = "$base" ]
ok "0111 with 0112's phrase: refused, nothing applied" $?
out=$(run_step "$APPLY" MIGRATIONS="0111" AUTHORIZE="$P11"); [ $? != 0 ] && echo "$out" | grep -q "0111 preflight failed: nothing was applied" && [ "$(fp)" = "$base" ]
ok "0111 authorized but no photo moderator: the preflight refuses, nothing applied" $?

# 4. the activation gate counts OPERATIONAL moderators, not assignments
gate() { out=$(ro preapproval_0111_preflight); rc=$?; echo "$out" | grep -q "^$1 *F5"; }
psql -q -d $S -v ON_ERROR_STOP=1 -c "insert into photo_moderators (profile_id, note) values ('$MOD', 'rehearsal')" >/dev/null
gate STOP; ok "assigned but not an admin: F5 STOPs (1 assigned, 0 operational)" $?
psql -q -d $S -v ON_ERROR_STOP=1 -c "update profiles set roles = array_append(roles, 'admin') where id = '$MOD'" >/dev/null
gate STOP; ok "an admin who has never signed in: F5 STOPs" $?
psql -q -d $S -v ON_ERROR_STOP=1 -c "update auth.users set email_confirmed_at = now() - interval '30 days', last_sign_in_at = now() - interval '20 days' where id = '$MOD'" >/dev/null
gate STOP; ok "last sign-in 20 days ago: F5 STOPs" $?
psql -q -d $S -v ON_ERROR_STOP=1 -c "update auth.users set last_sign_in_at = now() - interval '1 hour', banned_until = now() + interval '1 day' where id = '$MOD'" >/dev/null
gate STOP; ok "a banned account: F5 STOPs" $?
psql -q -d $S -v ON_ERROR_STOP=1 -c "insert into account_suspensions (profile_id, reason) values ('$MOD', 'rehearsal')" >/dev/null 2>&1 && susp=1 || susp=0
psql -q -d $S -v ON_ERROR_STOP=1 -c "update auth.users set banned_until = null where id = '$MOD'" >/dev/null
if [ $susp = 1 ]; then gate STOP; ok "a suspended account: F5 STOPs" $?; psql -q -d $S -c "delete from account_suspensions where profile_id = '$MOD'" >/dev/null; fi
gate ok && echo "$out" | grep -q "1 assigned, 1 operational"; ok "an admin moderator, email confirmed, signed in an hour ago: F5 ok (1 assigned, 1 operational)" $?
out=$(ro preapproval_0111_preflight); [ $? != 0 ] && echo "$out" | grep -q "STOP   F6 held" && [ "$(echo "$out" | grep -c '^STOP')" = 1 ]
ok "with an operational moderator, only the hold still STOPs" $?
out=$(run_step "$APPLY" MIGRATIONS="0111" AUTHORIZE="$P11"); [ $? != 0 ] && echo "$out" | grep -q "0111 preflight failed: nothing was applied" && [ "$(applied)" = - ]
ok "0111 authorized, moderator operational, but uploads not paused: refused, nothing applied" $?
psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/recovery/0111_pause_photo_uploads.sql >/dev/null
out=$(ro preapproval_0111_preflight); ok "0111 preflight passes: operational moderator, uploads held" $?

# 5. a postcheck failure after the commit says 0111 IS APPLIED and names the forward recovery
s0=$(fp)
F=$(mktemp /tmp/pc0111.XXXXXX.sql); chmod 644 "$F"; echo "select 'forced failure (rehearsal)', '', 'STOP'" > "$F"
out=$(env MIGRATIONS="0111" AUTHORIZE="$P11" bash -e -c "$(step "$APPLY" | sed "s|supabase/live/preapproval_0111_postcheck.sql|$F|")" 2>&1); rc=$?; rm -f "$F"
[ $rc != 0 ] && echo "$out" | grep -q "0111 IS APPLIED" && echo "$out" | grep -q "0111_pause_photo_uploads.sql" && echo "$out" | grep -q "Never run 0111_down" && [ "$(applied)" = 0111 ]
ok "a postcheck failure after the commit: the job fails, says 0111 IS APPLIED (recorded) and names the forward recovery" $?
[ $rc != 0 ] || echo "$out" | tail -10
s11=$(fp); [ "$s11" != "$s0" ]; ok "0111 changed the schema" $?
out=$(ro preapproval_0111_postcheck); ok "0111 postcheck passes" $?
psql -q -d $S -c "update auth.users set last_sign_in_at = now() - interval '15 days' where id = '$MOD'" >/dev/null
out=$(ro preapproval_0111_postcheck); [ $? != 0 ] && echo "$out" | grep -q "^STOP *P9"; ok "0111 postcheck STOPs when no moderator is operational any more (P9)" $?
psql -q -d $S -c "update auth.users set last_sign_in_at = now() where id = '$MOD'" >/dev/null
out=$(ro preapproval_0111_preflight); [ $? != 0 ]; ok "0111 preflight STOPs once 0111 is applied" $?
out=$(run_step "$APPLY" MIGRATIONS="0111" AUTHORIZE="$P11"); [ $? != 0 ] && echo "$out" | grep -q "already applied" && [ "$(fp)" = "$s11" ]
ok "0111 again refused" $?

# 6. 0112: own phrase, preflight, applied, postcheck
out=$(run_step "$APPLY" MIGRATIONS="0112" AUTHORIZE="$P11"); [ $? != 0 ] && echo "$out" | grep -q "needs its own authorization" && [ "$(fp)" = "$s11" ]
ok "0112 with 0111's phrase: refused, nothing applied" $?
out=$(run_step "$APPLY" MIGRATIONS="0112" AUTHORIZE="$P12"); rc=$?
[ $rc = 0 ] && echo "$out" | grep -q "0112: authorized; running the preflight" && echo "$out" | grep -q "apple_0112_preflight.sql: every required check ok" \
  && echo "$out" | grep -q "apple_0112_postcheck.sql: every required check ok" && [ "$(applied)" = "0111 0112" ]
ok "apply 0112: authorized, preflight, applied, postcheck passed, recorded" $?; [ $rc = 0 ] || echo "$out" | tail -10
s12=$(fp)
out=$(run_step "$APPLY" MIGRATIONS="0112" AUTHORIZE="$P12"); [ $? != 0 ] && echo "$out" | grep -q "already applied" && [ "$(fp)" = "$s12" ]
ok "0112 again refused" $?
out=$(ro apple_0112_postcheck); ok "0112 postcheck passes" $?
out=$(ro apple_0112_preflight); [ $? != 0 ]; ok "0112 preflight STOPs once 0112 is applied" $?
echo "$out" | grep -q "STOP   F2" ; ok "  … on F2 (already applied)" $?

# 7. no undo from the workflow; their down files refuse without the local-development acknowledgement
for m in 0111 0112; do
  out=$(run_step "$UNDO" CONFIRM=$REF MIGRATIONS=$m); [ $? != 0 ] && [ "$(fp)" = "$s12" ]; ok "the workflow cannot undo $m; nothing changed" $?
done
for m in 0111 0112; do
  out=$(psql -X -d $S -v ON_ERROR_STOP=1 -1 -f supabase/rollback/${m}_down.sql 2>&1); [ $? != 0 ] && echo "$out" | grep -q "local-development" && [ "$(fp)" = "$s12" ]
  ok "${m}_down refuses on a shared database (no acknowledgement); nothing changed" $?
done

# 8. held, then activated, then paused again as forward recovery: one setting each time; the postchecks pass throughout
IMG="'\\x52494646'::bytea || '\\x00000000'::bytea || '\\x57454250'::bytea || decode(repeat('00', 52), 'hex')"
psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/recovery/0111_pause_photo_uploads.sql >/dev/null
out=$(psql -X -d $S -c "select set_player_photo('$MOD', $IMG, 64, 64)" 2>&1); echo "$out" | grep -q uploads_paused; ok "0111 paused: a new upload is refused (uploads_paused)" $?
out=$(ro preapproval_0111_postcheck); [ $? = 0 ] && echo "$out" | grep -q "photo_uploads_paused = on"; ok "0111 postcheck passes while paused and reports it" $?
psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/recovery/0111_resume_photo_uploads.sql >/dev/null
out=$(psql -X -At -d $S -c "select set_player_photo('$MOD', $IMG, 64, 64) > 0" 2>&1); [ "$out" = t ]; ok "0111 resumed: the upload is accepted (pending review)" $?
[ "$(psql -At -d $S -c "select count(*) from player_photo_pending")/$(psql -At -d $S -c "select count(*) from player_photos")" = 1/0 ]
ok "  … it waits in player_photo_pending; nothing is published" $?
psql -q -d $S -c "delete from player_photo_pending" >/dev/null
psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/recovery/0112_pause_capture.sql >/dev/null
out=$(psql -X -d $S -c "select apple_token_store('$MOD', 'rehearsal.sub', decode(repeat('00', 32), 'hex'), decode(repeat('00', 12), 'hex'), 'k1')" 2>&1)
echo "$out" | grep -q capture_paused; ok "0112 paused: storing a token is refused (capture_paused)" $?
out=$(ro apple_0112_postcheck); [ $? = 0 ] && echo "$out" | grep -q "apple_token_capture_paused = on"; ok "0112 postcheck passes while paused and reports it" $?
psql -q -d $S -v ON_ERROR_STOP=1 -f supabase/recovery/0112_resume_capture.sql >/dev/null
out=$(ro apple_0112_postcheck); echo "$out" | grep -q "apple_token_capture_paused = off\|apple_token_capture_paused = (absent)"; ok "0112 resumed" $?

# 9. a revocation past its deadline makes the 0112 postcheck fail (P7: the retention sweep is not running)
psql -q -d $S -v ON_ERROR_STOP=1 -c "insert into apple_tokens (profile_id, apple_sub, ciphertext, nonce, key_id, revoke_after, revoke_deadline, next_attempt_at)
  values ('$MOD', 'overdue.sub', decode(repeat('00', 32), 'hex'), decode(repeat('00', 12), 'hex'), 'k1', now() - interval '80 hours', now() - interval '8 hours', now())" >/dev/null
out=$(ro apple_0112_postcheck); [ $? != 0 ] && echo "$out" | grep -q "STOP   P7"; ok "an overdue revocation (sweep not running) fails the 0112 postcheck" $?
psql -q -d $S -c "delete from apple_tokens" >/dev/null
out=$(ro apple_0112_postcheck); ok "  … and passes again once swept" $?

echo; [ $FAILS = 0 ] && echo "STAGING 0111/0112 WORKFLOW REHEARSAL: PASS" || echo "STAGING 0111/0112 WORKFLOW REHEARSAL: $FAILS FAILED"
exit $((FAILS > 0))
