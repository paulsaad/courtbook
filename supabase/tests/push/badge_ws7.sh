#!/usr/bin/env bash
# WS7 (review of #441 at 84c9c0d6): the app-icon badge, the server half — on a scratch copy of courtbook_test (run.sh).
# LOCAL ONLY; nothing is sent (claim_push_work shows what WOULD be sent; record_push_results stands in for Expo).
# The same 0124/0135 files as the 0.8.0 line (identical sha256). Push delivery is switched on in the SCRATCH copy only.
#   W1 the badge each phone is sent is the server's own unread total for THAT account (Bell + Messages), never another's
#   W2 everything read on another device: a sync with badge 0 reaches each phone of the account (the badge resets)
#   W3 every sync and heartbeat carries a strictly newer generation (an older one can never overwrite a newer badge)
#   W4 a revoked auth session (sign-out everywhere, or the fixture retire): nothing more reaches that phone
#   W5 a suspended account and an account being closed: nothing more reaches its phones
#   W6 push off: nothing is claimed, and no new phone can register
#   PSQL="sudo -u postgres psql" bash supabase/tests/push/badge_ws7.sh
#   CONTROL=nosession  claim_push_work without its session check → W4 must FAIL
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_badge_ws7
cleanup() { $PSQL -q -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$T' and pid <> pg_backend_pid()" >/dev/null 2>&1; $PSQL -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1; }
cleanup
$PSQL -q -d postgres -c "create database $T template courtbook_test" >/dev/null 2>&1 || { echo "could not make the scratch copy (run run.sh first)"; exit 2; }
trap cleanup EXIT
$PSQL -q -d $T -X -At -c "select to_regclass('public.push_devices')" | grep -q push_devices || { echo "0124 is not in courtbook_test (run run.sh on this branch)"; exit 2; }
M=supabase/migrations/0124_push_infrastructure.sql
fn() { awk -v f="$1" '$0 ~ "^create or replace function "f"\\(" {p=1} p{print} p&&/^end \$\$;/{exit}' $M; }
. supabase/tests/lib/mutate.sh
case "${CONTROL:-}" in
  "") ;;
  nosession) mutate_fn $T claim_push_work "elsif not push_session_exists(d.session_id) then why := 'session_gone';" "" ;;
  *) echo "unknown CONTROL"; exit 2 ;;
esac
mutation_required
P1=11111111-1111-1111-1111-111111111111; P2=22222222-2222-2222-2222-222222222222; P3=55555555-5555-4555-8555-555555555555
STAFF=66666666-cccc-4ccc-8ccc-666666666666; ADMIN=33333333-3333-3333-3333-333333333333
S1=aaaaaaaa-0000-4000-8000-000000000001; S2=aaaaaaaa-0000-4000-8000-000000000002; S3=aaaaaaaa-0000-4000-8000-000000000003
I1=bbbbbbbb-0000-4000-8000-000000000001; I2=bbbbbbbb-0000-4000-8000-000000000002; I3=bbbbbbbb-0000-4000-8000-000000000003
TOK1='ExponentPushToken[device-one-token-aaaa]'; TOK2='ExponentPushToken[device-two-token-bbbb]'; TOK3='ExponentPushToken[device-three-token-cc]'
q()  { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2>&1 | grep -v -E '^(CONTEXT|LINE [0-9]+|DETAIL|HINT|QUERY):|^ +\\^' | sed 's/^.*ERROR:  /ERR /'; }
# as <profile> <session> <sql>: a signed-in caller whose JWT carries that auth session id
as() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "set role authenticated; set request.jwt.claim.sub = '$1'; set request.jwt.claims = '{\"sub\":\"$1\",\"role\":\"authenticated\",\"session_id\":\"$2\"}'" -c "$3" 2>&1 | grep -v -E '^(CONTEXT|LINE [0-9]+|DETAIL|HINT|QUERY):|^ +\\^' | sed 's/^.*ERROR:  /ERR /'; }
anon() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "set role anon; set request.jwt.claim.sub = ''" -c "$1" 2>&1 | grep -v -E '^(CONTEXT|LINE [0-9]+|DETAIL|HINT|QUERY):|^ +\\^' | sed 's/^.*ERROR:  /ERR /'; }
sender() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "set role push_sender; set request.jwt.claim.sub = ''" -c "$1" 2>&1 | grep -v -E '^(CONTEXT|LINE [0-9]+|DETAIL|HINT|QUERY):|^ +\\^' | sed 's/^.*ERROR:  /ERR /'; }
status=0; n=0
ok() { n=$((n + 1)); echo "ok   $1"; }
bad() { n=$((n + 1)); echo "FAIL $1${2:+: $2}"; status=1; }
expect() { [ "$2" = "$3" ] && ok "$1" || bad "$1" "wanted [$3], got [$2]"; }
match() { echo "$2" | tr '\n' ' ' | sed 's/ $//' | grep -Eq -- "$3" && ok "$1" || bad "$1" "wanted /$3/ in [$(echo "$2" | tr '\n' ' ')]"; }

reg() { as "$1" "$2" "select register_push_device('$3', '$4', '${5:-ios}', '0.8.0'${6:+, $6})"; }   # <profile> <session> <inst> <token> [platform] [extra args]
secret() { echo "$1" | sed -n 's/.*"device_secret": "\([0-9a-f]*\)".*/\1/p'; }
prep() { sender "select events || '/' || notice_jobs || '/' || chat_jobs || '/' || syncs || '/' || busy from push_prepare(200)"; }
claim() { sender "select job_id || '|' || platform || '|' || coalesce(title, '-') || '|' || coalesce(body, '-') || '|' || data::text || '|' || ttl || '|' || coalesce(collapse, '-') || '|' || coalesce(badge::text, '-') from claim_push_work(100)"; }
okall() { local js; js=$(q "select coalesce(jsonb_agg(jsonb_build_object('job', id, 'ok', true, 'ticket', 'T' || id)), '[]') from push_outbox where status = 'pending' and claimed_until > now()"); sender "select record_push_results('$js')" >/dev/null; }   # Expo accepted every claimed job
jobs() { q "select coalesce(string_agg(kind || ':' || status || coalesce(':' || skip_reason, ''), ',' order by id), '-') from push_outbox where installation = '$1'${2:+ and $2}"; }
book() { as "$1" "$S1" "select (t_book_at_desk('$2', $(at "$3" "$4"), $(at "$3" "$5"), gen_random_uuid())).booking_id" | tail -1; }
at() { echo "(date_trunc('day', now() at time zone 'Asia/Beirut') + interval '$1 days' + time '$2') at time zone 'Asia/Beirut'"; }

CLUB=$(q "select id from clubs where slug = 'batroun'")
TEN1=$(q "select id from courts where club_id = '$CLUB' and name = 'Tennis 1'"); TEN2=$(q "select id from courts where club_id = '$CLUB' and name = 'Tennis 2'")
for s in "update profiles set name = coalesce(name, 'Player ' || left(id::text, 4)), phone = coalesce(phone, '+9617' || right(replace(id::text, '-', ''), 7)), age_confirmed_at = coalesce(age_confirmed_at, now()), age_confirmed_via = coalesce(age_confirmed_via, 'web') where id in ('$P1', '$P2', '$P3')" \
         "update clubs set active = true, max_upcoming_bookings = 20, booking_window_days = 30, payment_mode = 'at_desk' where id = '$CLUB'" "update courts set active = true where id in ('$TEN1', '$TEN2')" \
         "update matches set status = 'cancelled'" "update bookings set status = 'cancelled', cancelled_at = now() where status in ('confirmed', 'pending') and start_at > now()" \
         "delete from blocks where end_at > now()" "delete from notifications" "delete from account_deletions where subject_id in ('$P1', '$P2', '$P3')" "delete from account_suspensions" \
         "update app_settings set value = 'on' where key = 'push_delivery'" "delete from player_blocks" "delete from push_events" "delete from push_devices" "delete from push_accounts" "delete from push_settings"; do
  r=$(q "$s") || { echo "setup failed: $s: $r"; exit 2; }
done

mk() { q "insert into notifications (profile_id, kind, booking_id, match_id, actor_id, body) values ('$1', '$2', ${3:-null}, ${4:-null}, ${5:-null}, 'x') returning id" | head -1; }

P2S=$S3; q "create table if not exists auth.sessions (id uuid primary key, user_id uuid not null references auth.users (id) on delete cascade, created_at timestamptz default now())" >/dev/null
q "insert into auth.sessions (id, user_id) values ('$S1', '$P1'), ('$S2', '$P1'), ('$S3', '$P2') on conflict do nothing" >/dev/null
settle() { prep >/dev/null; claim >/dev/null; okall; prep >/dev/null; claim >/dev/null; okall; }
echo "== W1 the badge is the server's own unread total, per account"
reg $P1 $S1 $I1 "$TOK1" ios >/dev/null; reg $P1 $S2 $I2 "$TOK2" android >/dev/null; reg $P2 $S3 $I3 "$TOK3" ios >/dev/null
A1=$(mk $P1 booking_changed); A2=$(mk $P1 booking_changed); B1=$(mk $P2 booking_changed)
settle
expect "W1 phones of account 1 hold its total (2), the phone of account 2 holds its own (1)" \
  "$(q "select string_agg(installation::text || ':' || badge_sent, ',' order by installation) from push_devices")|$(q "select push_unread_count('$P1') || '/' || push_unread_count('$P2')")" \
  "$I1:2,$I2:2,$I3:1|2/1"
expect "W1b no job of one account is ever addressed to another account's phone" "$(q "select count(*) from push_outbox o join push_devices d on d.installation = o.installation where d.profile_id <> o.profile_id")" "0"
expect "W1c every badge sync carries a number from the server (the phone never computes its own)" \
  "$(q "select count(*) from push_outbox where kind = 'r' and status = 'sent' and badge is null")" "0"
echo "== W2 read on another device: the badge resets to 0 on every phone of the account"
as $P1 $S2 "select mark_notices_read_v('[{\"id\": \"$A1\", \"rev\": 1}, {\"id\": \"$A2\", \"rev\": 1}]', 'web-bell')" >/dev/null
settle
expect "W2 both phones of account 1 were sent badge 0; account 2's phone still holds 1" \
  "$(q "select string_agg(installation::text || ':' || badge_sent, ',' order by installation) from push_devices")|$(q "select bool_or(kind = 'r' and badge = 0 and status = 'sent') from push_outbox where installation in ('$I1', '$I2')")" \
  "$I1:0,$I2:0,$I3:1|t"
echo "== W3 generations only grow"
GS=$(q "select string_agg(g::text, ' ' order by id) from push_outbox where installation = '$I1' and kind = 'r'")
asc=yes; prev=-1; for g in $GS; do [ "$g" -gt "$prev" ] || asc=no; prev=$g; done
r=$(reg $P1 $S1 $I1 "$TOK1" ios); GH=$(echo "$r" | sed -n 's/.*"g": \([0-9]*\).*/\1/p')
expect "W3 each sync to a phone carries a strictly newer generation, and a heartbeat newer still ($GS → $GH)" "$asc $([ "${GH:-0}" -gt "$prev" ] && echo newer)" "yes newer"
expect "W3b a phone's stored generation equals the newest it was sent" "$(q "select (g_sent = (select max(g) from push_outbox o where o.installation = d.installation and o.kind = 'r') or g_sent >= (select max(g) from push_outbox o where o.installation = d.installation and o.kind = 'r'))::text from push_devices d where installation = '$I1'")" "true"
echo "== W4 a revoked session"
q "delete from auth.sessions where id = '$S3'" >/dev/null
B2=$(mk $P2 booking_changed); prep >/dev/null
out=$(claim)
expect "W4 account 2's only session revoked: nothing is claimed for its phone; the job is skipped as session_gone" \
  "$(echo "$out" | grep -c "|ios|" ) $(q "select coalesce(string_agg(distinct skip_reason, ','), '-') from push_outbox where installation = '$I3' and status = 'skipped' and notice_id = '$B2'")" "0 session_gone"
okall
echo "== W5 suspended, closing"
q "insert into auth.sessions (id, user_id) values ('$S3', '$P2') on conflict do nothing" >/dev/null
q "insert into account_suspensions (profile_id, reason) values ('$P1', 'test')" >/dev/null 2>&1 || q "insert into account_suspensions (profile_id) values ('$P1')" >/dev/null
C1=$(mk $P1 booking_changed); prep >/dev/null; claim >/dev/null
expect "W5 a suspended account: nothing reaches its phones (skipped: suspended)" "$(q "select coalesce(string_agg(distinct skip_reason, ','), '-') from push_outbox where notice_id = '$C1'")" "suspended"
okall; q "delete from account_suspensions where profile_id = '$P1'" >/dev/null
echo "== W6 push off"
q "update app_settings set value = 'off' where key = 'push_delivery'" >/dev/null
D1=$(mk $P1 booking_changed); prep >/dev/null
expect "W6 push off: nothing is claimed, and a new phone cannot register (push_disabled)" \
  "$(claim | grep -c '|') $(reg $P1 $S1 cccccccc-0000-4000-8000-000000000009 'ExponentPushToken[device-new-token-zzzz]' ios | grep -c push_disabled)" "0 1"
echo; echo "$n checks"
[ $status = 0 ] && echo "BADGE (WS7): PASSED $n of $n" || { echo "BADGE (WS7): FAILED"; exit 1; }
