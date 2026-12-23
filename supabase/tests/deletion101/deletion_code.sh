#!/usr/bin/env bash
# Draft 0172 (account deletion code) on a copy of club090 (s9) with s10-s14 (0154-0165) and the draft applied. Local only.
# The route's MAC (HMAC-SHA256 with the server key) is computed here with pgcrypto and a TEST key, as the route would.
#   K1 begin stores one code for this account and session; a second request replaces it (the old code stops working)
#   K2 the nonce is given only to the same session; another session of the same account gets nothing and 'no_code'
#   K3 a wrong code counts (code_wrong, left 4..1); the fifth wrong locks it; then even the right code is 'code_locked'
#   K4 an expired code: 'code_expired', nothing closed
#   K5 the right code closes the account (an account_deletions row, the code used); a retry from the same session
#      answers 'already_closed'; the same code from another session 'no_code'
#   K6 limits: a fourth request in the hour is 'too_many'; ten wrong codes in a day lock even a fresh code
#   K7 a failure inside the closing (an admin account: admin_role) rolls back the "used" mark and the attempt count:
#      the code is still valid afterwards
#   K8 a voided code (the e-mail failed): no nonce, 'no_code'
#   K9 concurrency: two confirmations with the right code at the same moment: exactly one 'closed', one 'already_closed'
#   K10 privileges: neither table is readable or writable by a client role; anonymous callers are refused; the session
#       helper is not callable; no grant to anon
#   K11 the old path is untouched: close_my_account, close_account_internal, staff_close_internal byte for byte
#   K12 a closing account cannot start a new code ('already_closing'); a token without a session gets 'no_session'
#   PSQL="sudo -u postgres psql" bash supabase/tests/deletion101/deletion_code.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=del101; SRC=${SRC:-club090}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "drop database if exists ${T}b with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
db "create schema if not exists extensions; alter extension pgcrypto set schema extensions; grant usage on schema extensions to anon, authenticated, service_role" >/dev/null
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-5]_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/del101.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/del101.err; exit 2; }
done
OLD="select md5(string_agg(pg_get_functiondef(oid)::text, '' order by proname)) from pg_proc where proname in ('close_my_account', 'close_account_internal', 'staff_close_internal')"
B0=$(db "$OLD")
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f supabase/drafts/101-deletion-code/0172_account_deletion_code.sql >/dev/null 2>/tmp/del101.err || { echo "0172 did not apply"; grep -m3 ERROR /tmp/del101.err; exit 2; }
B1=$(db "$OLD")
# a fresh processing heartbeat, so 'app' closings are offered (as on staging with the worker running)
db "insert into deletion_worker_runs (finished_at) values (now())" >/dev/null 2>&1 || true
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
# as USER SESSION SQL: the claims PostgREST would set for that access token
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false), set_config('request.jwt.claims', json_build_object('sub', '$1', 'session_id', '$2')::text, false)" -c "$3" 2>&1 | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(CONTEXT|PL/pgSQL)' | tail -1; }
KEY="'test-key-not-a-secret'"
mac() { echo "extensions.hmac(convert_to('account_deletion|$1|$2|', 'UTF8') || decode('$3', 'hex') || convert_to('|$4', 'UTF8'), convert_to($KEY, 'UTF8'), 'sha256')"; }
begin() { local n; n=$(db "select encode(extensions.gen_random_bytes(16), 'hex')"); as "$1" "$2" "select deletion_code_begin(decode('$n', 'hex'), $(mac "$1" "$2" "$n" "$3"), 1::smallint)" >/dev/null; echo "$n"; }
confirm() { local n; n=$(as "$1" "$2" "select coalesce(encode(nonce, 'hex'), '') from deletion_code_nonce()"); [ -z "$n" ] && n=00000000000000000000000000000000
  as "$1" "$2" "select close_my_account_with_code($(mac "$1" "$2" "$n" "$3"), '${4:-web}')"; }
mk() { local u; u=$(db "insert into auth.users (id, email) values (gen_random_uuid(), '$1@example.test') returning id"); echo "$u"; }
S1=11111111-1111-4111-8111-111111111111; S2=22222222-2222-4222-8222-222222222222

A=$(mk alice)
N1=$(begin "$A" "$S1" 111111); N2=$(begin "$A" "$S1" 222222)
K1a=$(db "select count(*) || '/' || encode(nonce, 'hex') from account_deletion_codes where user_id = '$A' group by nonce")
K1b=$(confirm "$A" "$S1" 111111)
ok "K1 one code per account; a second request replaces the first (old code now wrong)" "$( [ "$K1a" = "1/$N2" ] && echo "$K1b" | grep -q '"code_wrong"' && echo yes)" "$K1a | $K1b"

K2a=$(as "$A" "$S2" "select count(*) from deletion_code_nonce() where nonce is not null"); K2b=$(confirm "$A" "$S2" 222222)
ok "K2 another session: no nonce, 'no_code' even with the right code" "$( [ "$K2a" = 0 ] && echo "$K2b" | grep -q '"no_code"' && echo yes)" "$K2a | $K2b"

for i in 2 3 4; do confirm "$A" "$S1" 99999$i >/dev/null; done
K3a=$(db "select attempts from account_deletion_codes where user_id = '$A'"); K3b=$(confirm "$A" "$S1" 999995); K3c=$(confirm "$A" "$S1" 222222)
K3d=$(db "select count(*) from account_deletions where subject_id = '$A'")
ok "K3 wrong codes count; the fifth locks; then the right code is refused too; nothing closed" "$( [ "$K3a" = 4 ] && echo "$K3b" | grep -q code_locked && echo "$K3c" | grep -q code_locked && [ "$K3d" = 0 ] && echo yes)" "$K3a | $K3b | $K3c | $K3d"

B=$(mk bob); begin "$B" "$S1" 333333 >/dev/null; db "update account_deletion_codes set expires_at = now() - interval '1 second' where user_id = '$B'" >/dev/null
K4=$(confirm "$B" "$S1" 333333); K4b=$(db "select count(*) from account_deletions where subject_id = '$B'")
ok "K4 expired: code_expired, nothing closed" "$(echo "$K4" | grep -q code_expired && [ "$K4b" = 0 ] && echo yes)" "$K4 | $K4b"

C=$(mk carol); begin "$C" "$S1" 444444 >/dev/null
K5a=$(confirm "$C" "$S1" 444444); K5b=$(db "select count(*) from account_deletions where subject_id = '$C' and status <> 'cancelled'")
K5c=$(db "select (used_at is not null)::text from account_deletion_codes where user_id = '$C'")
K5d=$(confirm "$C" "$S1" 444444); K5e=$(confirm "$C" "$S2" 444444)
ok "K5 right code closes (deletion record, code used); retry same session already_closed; other session no_code" \
  "$(echo "$K5a" | grep -q '"result": "closed"' && [ "$K5b" = 1 ] && [ "$K5c" = true ] && echo "$K5d" | grep -q already_closed && echo "$K5e" | grep -q no_code && echo yes)" "$K5a | $K5b | $K5c | $K5d | $K5e"

D=$(mk dan); for c in 1 2 3; do begin "$D" "$S1" 55555$c >/dev/null; done
K6a=$(as "$D" "$S1" "select deletion_code_begin(extensions.gen_random_bytes(16), extensions.gen_random_bytes(32), 1::smallint)")
E=$(mk erin); db "insert into account_deletion_code_events (user_id, kind) select '$E', 'wrong' from generate_series(1, 10)" >/dev/null
begin "$E" "$S1" 666666 >/dev/null; K6b=$(confirm "$E" "$S1" 666666)
ok "K6 a fourth request in an hour is too_many; ten wrong codes in a day lock even a fresh right code" "$( [ "$K6a" = too_many ] && echo "$K6b" | grep -q code_locked && echo yes)" "$K6a | $K6b"

F=$(mk fadi); db "update profiles set roles = array_append(roles, 'admin') where id = '$F'" >/dev/null; begin "$F" "$S1" 777777 >/dev/null
K7a=$(confirm "$F" "$S1" 777777); K7b=$(db "select coalesce(used_at::text, 'unused') || '/' || attempts from account_deletion_codes where user_id = '$F'")
db "update profiles set roles = array_remove(roles, 'admin') where id = '$F'" >/dev/null; K7c=$(confirm "$F" "$S1" 777777)
ok "K7 a refusal inside the closing (admin_role) rolls back: code unused, attempts 0, valid for a retry" "$(echo "$K7a" | grep -q admin_role && [ "$K7b" = "unused/0" ] && echo "$K7c" | grep -q '"result": "closed"' && echo yes)" "$K7a | $K7b | $K7c"

G=$(mk gina); NG=$(begin "$G" "$S1" 888888); as "$G" "$S1" "select deletion_code_void(decode('$NG', 'hex'))" >/dev/null
K8a=$(as "$G" "$S1" "select count(*) from deletion_code_nonce() where nonce is not null"); K8b=$(confirm "$G" "$S1" 888888)
ok "K8 a voided code (e-mail failed): no nonce, no_code" "$( [ "$K8a" = 0 ] && echo "$K8b" | grep -q no_code && echo yes)" "$K8a | $K8b"

H=$(mk hana); NH=$(begin "$H" "$S1" 121212)
CL="set role authenticated; select set_config('request.jwt.claim.sub', '$H', false), set_config('request.jwt.claims', json_build_object('sub', '$H', 'session_id', '$S1')::text, false);"
Q="select close_my_account_with_code($(mac "$H" "$S1" "$NH" 121212), 'web')->>'result'"
( $PSQL -X -At -q -d $T -c "$CL" -c "begin" -c "$Q" -c "select pg_sleep(1)" -c "commit" 2>&1 | grep -E '^(closed|already_closed|no_code|code_used)$' > /tmp/del101.k9a ) &
sleep 0.3
( $PSQL -X -At -q -d $T -c "$CL" -c "$Q" 2>&1 | grep -E '^(closed|already_closed|no_code|code_used)$' > /tmp/del101.k9b ) &
wait
K9="$(cat /tmp/del101.k9a)+$(cat /tmp/del101.k9b)"; K9n=$(db "select count(*) from account_deletions where subject_id = '$H'")
ok "K9 two confirmations at once: exactly one closes, the other answers already_closed" "$( [ "$K9" = "closed+already_closed" ] && [ "$K9n" = 1 ] && echo yes)" "$K9 | $K9n"

K10a=$(as "$A" "$S1" "select count(*) from account_deletion_codes"); K10b=$(as "$A" "$S1" "select count(*) from account_deletion_code_events")
K10c=$($PSQL -X -At -q -d $T -c "set role anon" -c "select deletion_code_begin(extensions.gen_random_bytes(16), extensions.gen_random_bytes(32), 1::smallint)" 2>&1 | tail -1)
K10d=$(as "$A" "$S1" "select deletion_code_session()")
K10e=$(db "select count(*) from information_schema.role_routine_grants where grantee = 'anon' and routine_name in ('deletion_code_begin', 'deletion_code_void', 'deletion_code_nonce', 'close_my_account_with_code', 'deletion_code_session')")
ok "K10 tables closed to clients; anonymous refused; session helper not callable; no grant to anon" \
  "$(echo "$K10a" | grep -q 'permission denied' && echo "$K10b" | grep -q 'permission denied' && echo "$K10c" | grep -q 'permission denied' && echo "$K10d" | grep -q 'permission denied' && [ "$K10e" = 0 ] && echo yes)" "$K10a | $K10b | $K10c | $K10d | $K10e"

ok "K11 the old path is byte for byte unchanged" "$( [ -n "$B0" ] && [ "$B0" = "$B1" ] && echo yes)" "$B0 $B1"

K12a=$(as "$C" "$S1" "select deletion_code_begin(extensions.gen_random_bytes(16), extensions.gen_random_bytes(32), 1::smallint)")
I=$(mk ivan); K12b=$($PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$I', false), set_config('request.jwt.claims', json_build_object('sub', '$I')::text, false)" -c "select deletion_code_begin(extensions.gen_random_bytes(16), extensions.gen_random_bytes(32), 1::smallint)" 2>&1 | tail -1)
ok "K12 a closing account cannot start a code; a token without a session gets no_session" "$( [ "$K12a" = already_closing ] && [ "$K12b" = no_session ] && echo yes)" "$K12a | $K12b"

K13=$(db "select count(*) from account_deletion_code_events e where e.user_id in ('$A', '$C') and e.kind in ('issued', 'wrong', 'locked', 'closed', 'replayed')")
K13b=$(db "select count(*) from information_schema.columns where table_name = 'account_deletion_code_events' and column_name not in ('id', 'user_id', 'at', 'kind')")
ok "K13 events record what happened, and only that (no code, MAC or nonce column)" "$( [ "$K13" -ge 8 ] && [ "$K13b" = 0 ] && echo yes)" "$K13 | $K13b"
echo "deletion code 0172 (draft): $pass passed, $fail failed"
[ $fail = 0 ]
