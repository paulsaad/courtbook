#!/usr/bin/env bash
# 0124 push infrastructure (PR #292 §2.1, §3; CONTRACT-080 §3-§5; Paul's assignment of 7 Dec, 4.1-4.9).
# On a scratch copy of courtbook_test (which run.sh builds with 0124). LOCAL ONLY. Nothing is sent: the Expo side is the
# sender's own test (src/lib/push/*.test.ts); here the database half, with Expo's answers fed to record_push_results.
#   PSQL="sudo -u postgres psql" bash supabase/tests/push/push.sh
# CONTROL=takeover   register lets another account take a binding without proof: R7/R8 must FAIL
# CONTROL=noclear    the badge pass sends a sync only when the count changes: B1 must FAIL
# CONTROL=noguard    the dirty-mark trigger has no exception handler: F3 must FAIL
# CONTROL=tokendelete register removes every installation holding the token, as 0124 did (0131): R12b must FAIL
# CONTROL=noproof    register as before 0135 (a claim pauses the live owner and binds the claimant): R12c must FAIL
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_push
cleanup() { $PSQL -q -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$T' and pid <> pg_backend_pid()" >/dev/null 2>&1; $PSQL -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1; }
cleanup
$PSQL -q -d postgres -c "create database $T template courtbook_test" >/dev/null 2>&1 || { echo "could not make the scratch copy (run run.sh first)"; exit 2; }
trap cleanup EXIT
$PSQL -q -d $T -X -At -c "select to_regclass('public.push_devices')" | grep -q push_devices || { echo "0124 is not in courtbook_test (run run.sh on this branch)"; exit 2; }
M=supabase/migrations/0124_push_infrastructure.sql
fn() { awk -v f="$1" '$0 ~ "^create or replace function "f"\\(" {p=1} p{print} p&&/^end \$\$;/{exit}' $M; }
case "${CONTROL:-}" in
  "") ;;
  takeover) fn register_push_device | sed 's/      raise exception '"'"'installation_bound'"'"';/      null;/' | $PSQL -q -d $T >/dev/null; echo "CONTROL: take-over without proof" ;;
  noclear)  fn push_prepare | sed 's/if dev.badge_sent is distinct from cnt or jsonb_array_length(items) > 0 then/if dev.badge_sent is distinct from cnt then/' | $PSQL -q -d $T >/dev/null; echo "CONTROL: sync only on a count change" ;;
  noguard)  fn push_mark_notices | sed 's/  exception when others then null;   -- never the user.s problem; the sweep re-derives//' | $PSQL -q -d $T >/dev/null; echo "CONTROL: no handler around the dirty mark" ;;
  tokendelete) $PSQL -q -d $T -v ON_ERROR_STOP=1 -f supabase/tests/push/fixtures/register_push_device_0124_original.sql >/dev/null; echo "CONTROL: a token removes another account's registration (0124)" ;;
  noproof) $PSQL -q -d $T -v ON_ERROR_STOP=1 -f supabase/tests/push/fixtures/register_push_device_0131.sql >/dev/null; echo "CONTROL: a claim pauses the live owner and binds the claimant (before 0135)" ;;
  *) echo "unknown CONTROL"; exit 2 ;;
esac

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

echo "== registration: bind, heartbeat, rotation (contract §3)"
r=$(reg $P1 $S1 $I1 "$TOK1"); SEC1=$(secret "$r")
match "R1 a new installation binds: exactly {badge, g, device_secret}, a 64-hex secret" "$(q "select string_agg(k, ',' order by k) from jsonb_object_keys('$r'::jsonb) k")|${#SEC1}" "^badge,device_secret,g\|64$"
expect "R1b only the secret's hash is stored (no copy of the secret anywhere in the row)" "$(q "select (secret_hash = sha256(convert_to('$SEC1', 'UTF8')))::text || '/' || (position('$SEC1' in push_devices::text) = 0)::text from push_devices where installation = '$I1'")" "true/true"
G1=$(echo "$r" | sed -n 's/.*"g": \([0-9]*\).*/\1/p')
r=$(reg $P1 $S1 $I1 "$TOK1")
match "R2 the same account and session: a heartbeat (no secret), a newer g" "$r" "\"device_secret\": null"
G2=$(echo "$r" | sed -n 's/.*"g": \([0-9]*\).*/\1/p'); [ "$G2" -gt "$G1" ] && ok "R2b g grows on each heartbeat ($G1 -> $G2)" || bad "R2b g grows" "$G1 -> $G2"
reg $P1 $S1 $I1 'ExponentPushToken[device-one-ROTATED-aa]' >/dev/null
expect "R2c token rotation on a heartbeat replaces the token, keeps the secret" "$(q "select token || '/' || (secret_hash = sha256(convert_to('$SEC1', 'UTF8')))::text from push_devices where installation = '$I1'")" "ExponentPushToken[device-one-ROTATED-aa]/true"
reg $P1 $S1 $I1 "$TOK1" >/dev/null
r=$(reg $P1 $S2 $I1 "$TOK1"); SEC1b=$(secret "$r")
[ ${#SEC1b} = 64 ] && [ "$SEC1b" != "$SEC1" ] && ok "R3 the same account under another auth session: a bind with a new secret" || bad "R3 new session binds" "$r"
expect "R3b the old secret no longer forgets it ('stale'); the row stays" "$(anon "select forget_push_device('$I1', '$SEC1')")|$(q "select count(*) from push_devices where installation = '$I1'")" "stale|1"
r=$(reg $P1 $S2 $I1 "$TOK1" ios "p_rotate => true"); SEC1=$(secret "$r")
[ ${#SEC1} = 64 ] && [ "$SEC1" != "$SEC1b" ] && ok "R4 p_rotate (a lost bind answer, an unstored secret): a new secret on the same session" || bad "R4 rotate" "$r"
match "R5 bad input refused: platform, token, build" "$(reg $P1 $S2 $I1 "$TOK1" web)|$(reg $P1 $S2 $I1 'not-a-token')|$(as $P1 $S2 "select register_push_device('$I1', '$TOK1', 'ios', repeat('x', 41))")" "ERR bad_input\|ERR bad_input\|ERR bad_input"
match "R5b visitors cannot register; anyone can forget only with the secret" "$(anon "select register_push_device('$I1', '$TOK1', 'ios', null)")" "ERR permission denied"

echo "== ownership: switch, delayed requests, offline sign-out (4.2, 4.3)"
r=$(reg $P2 $S3 $I1 "$TOK1")
expect "R6 another account cannot take the binding without proof: installation_bound; P1's row untouched" "$r|$(q "select profile_id from push_devices where installation = '$I1'")" "ERR installation_bound|$P1"
r=$(reg $P2 $S3 $I1 "$TOK1" ios "p_current_secret => '$SEC1'"); SECB=$(secret "$r")
expect "R7 with the secret the phone holds, P2 takes it over (O4) and gets its own secret" "$(q "select profile_id from push_devices where installation = '$I1'")|${#SECB}" "$P2|64"
r=$(reg $P1 $S2 $I1 "$TOK1")
expect "R8 a DELAYED registration of the previous account (P1, its old session) cannot take P2's binding back" "$r|$(q "select profile_id from push_devices where installation = '$I1'")" "ERR installation_bound|$P2"
r=$(reg $P1 $S2 $I1 "$TOK1" ios "p_current_secret => '$SEC1'")
expect "R8b nor with P1's old secret" "$r" "ERR installation_bound"
expect "R9 P1's delayed forget (old secret) after P2 bound: 'stale', P2's binding stays" "$(anon "select forget_push_device('$I1', '$SEC1')")|$(q "select profile_id from push_devices where installation = '$I1'")" "stale|$P2"
match "R9b wrong, malformed and empty secrets: 'stale', nothing removed" "$(anon "select forget_push_device('$I1', repeat('a', 64))")|$(anon "select forget_push_device('$I1', 'xyz')")|$(anon "select forget_push_device('$I1', '')")|$(q "select count(*) from push_devices")" "stale\|stale\|stale\|1"
# the required sequence: A registers; A signs out offline (nothing reaches the server); B registers the same phone; A's
# delayed forget arrives; B stays bound and receives its own later notices
q "delete from push_devices" >/dev/null
r=$(reg $P1 $S1 $I2 "$TOK2"); SECA=$(secret "$r")
r=$(reg $P2 $S3 $I2 "$TOK2")
expect "R10 offline sign-out of A, then B signs in on the phone: refused until the phone shows A's secret" "$r" "ERR installation_bound"
expect "R10b the phone sends A's stored forget first (O2): 'forgotten'" "$(anon "select forget_push_device('$I2', '$SECA')")" "forgotten"
r=$(reg $P2 $S3 $I2 "$TOK2"); SECB=$(secret "$r")
expect "R10c B binds" "$(q "select profile_id from push_devices where installation = '$I2'")|${#SECB}" "$P2|64"
expect "R10d A's delayed duplicate forget: 'stale'; B still bound" "$(anon "select forget_push_device('$I2', '$SECA')")|$(q "select profile_id from push_devices where installation = '$I2'")" "stale|$P2"
B=$(book $P2 $TEN1 3 10:00 11:00); as $STAFF $S1 "select club_cancel_booking('$B', false)" >/dev/null
prep >/dev/null
match "R10e B receives its own later notice on that phone" "$(claim)" "\"p\": \"$P2\""
okall
expect "R10f duplicate forget with B's secret: 'forgotten' then 'stale'" "$(anon "select forget_push_device('$I2', '$SECB')")|$(anon "select forget_push_device('$I2', '$SECB')")" "forgotten|stale"
reg $P1 $S1 $I2 "$TOK2" >/dev/null; q "update push_devices set last_seen = now() - interval '31 days' where installation = '$I2'" >/dev/null
expect "R11 a binding whose lease ended (no heartbeat for 30 days) can be taken over" "$(reg $P2 $S3 $I2 "$TOK2" | grep -c device_secret)|$(q "select profile_id from push_devices where installation = '$I2'")" "1|$P2"
# R12 (0131, review §3 7 Dec): the same Expo token on another installation. Before 0131 ANY account could remove another
# account's registration by presenting its token. Now: the caller's own installations are replaced (reinstall); another
# account's is only paused and resumes on its own next registration.
I4=bbbbbbbb-0000-4000-8000-000000000004; I5=bbbbbbbb-0000-4000-8000-000000000005
r=$(reg $P2 $S3 $I3 "$TOK2")
expect "R12 the same account reinstalls (new installation, same token): the old installation is replaced, one row" \
  "$(q "select string_agg(installation::text || ':' || profile_id, ',') from push_devices where token = '$TOK2'")" "$I3:$P2"
q "delete from push_devices" >/dev/null
SECV=$(secret "$(reg $P1 $S1 $I1 "$TOK1")")
B=$(book $P1 $TEN1 4 10:00 11:00); as $STAFF $S1 "select club_cancel_booking('$B', false)" >/dev/null; prep >/dev/null
QUEUED=$(q "select count(*) from push_outbox where installation = '$I1' and status = 'pending'")
r=$(reg $P3 $S2 $I4 "$TOK1")
expect "R12b an UNRELATED account presenting P1's token: P1's registration is kept (same owner, same secret), not removed" \
  "$(q "select profile_id || '/' || (secret_hash = sha256(convert_to('$SECV', 'UTF8')))::text from push_devices where installation = '$I1'")" "$P1/true"
# 0135 (P-801): a token is proved by receiving a push. P1 (alive) is NOT paused; the claimant waits for its proof.
expect "R12c 0135: P1 is NOT paused and keeps its $QUEUED queued pushes; the claimant's installation is bound UNPROVEN and told 'proof: pending'" \
  "$(q "select coalesce(disabled_reason, 'enabled') from push_devices where installation = '$I1'")|$(q "select count(*) from push_outbox where installation = '$I1' and status = 'pending'")|$(q "select token_proven from push_devices where installation = '$I4'")|$(echo "$r" | grep -o '"proof": "[a-z]*"')" \
  "enabled|$QUEUED|f|\"proof\": \"pending\""
B=$(book $P3 $TEN2 4 12:00 13:00); as $STAFF $S1 "select club_cancel_booking('$B', false)" >/dev/null
B=$(book $P1 $TEN1 4 12:00 13:00); as $STAFF $S1 "select club_cancel_booking('$B', false)" >/dev/null; prep >/dev/null
CL=$(claim)
match "R12d P1's notices still go to P1's phone; nothing of the claimant's (P3) is sent anywhere but its challenge" \
  "$(echo "$CL" | grep -c "\"p\": \"$P1\"")|$(echo "$CL" | grep -c "\"p\": \"$P3\"")|$(echo "$CL" | grep -c '"t": "v"')|$(jobs $I4 "kind <> 'v'")" "^[1-9][0-9]*\|0\|1\|.*skipped:unproven"
NONCE=$(echo "$CL" | grep '"t": "v"' | sed -n 's/.*"n": "\([0-9a-f]*\)".*/\1/p')
match "R12d2 the challenge is data-only (no title, no body, 10 minutes), to P1's token, naming the claimant's installation and a 64-hex nonce" \
  "$(echo "$CL" | grep '"t": "v"' | cut -d'|' -f3,4,6)|$(echo "$CL" | grep '"t": "v"' | grep -c "\"i\": \"$I4\"")|${#NONCE}" "^-\|-\|600\|1\|64$"
okall
expect "R12e P1's own heartbeat changes nothing for anyone (P1 enabled; the claimant still unproven, not paused)" \
  "$(reg $P1 $S1 $I1 "$TOK1" >/dev/null; q "select coalesce(disabled_reason, 'enabled') || '/' || token_proven from push_devices where installation = '$I1'")|$(q "select coalesce(disabled_reason, 'enabled') || '/' || token_proven from push_devices where installation = '$I4'")" "enabled/true|enabled/false"
SEC4=$(secret "$r")
expect "R14a the claimant cannot prove without the nonce (a guess: mismatch, counted)" \
  "$(as $P3 $S2 "select confirm_push_token('$I4', '$SEC4', repeat('a', 64))")|$(q "select failed_answers from push_token_challenges where installation = '$I4' order by created_at desc limit 1")|$(q "select token_proven from push_devices where installation = '$I4'")" "mismatch|1|f"
expect "R14b the victim's app, if it answered with its own installation, proves nothing (its installation has no pending challenge)" \
  "$(as $P1 $S1 "select confirm_push_token('$I1', '$SECV', '$NONCE')")|$(q "select token_proven from push_devices where installation = '$I4'")|$(q "select coalesce(disabled_reason, 'enabled') from push_devices where installation = '$I1'")" "not_pending|f|enabled"
expect "R14c another account holding the nonce cannot use the claimant's installation (owner and secret must match)" \
  "$(as $P2 $S3 "select confirm_push_token('$I4', '$SEC4', '$NONCE')")|$(as $P3 $S2 "select confirm_push_token('$I4', repeat('b', 64), '$NONCE')")" "mismatch|mismatch"
expect "R14d visitors cannot call it" "$(anon "select confirm_push_token('$I4', '$SEC4', '$NONCE')" | grep -c 'permission denied')" "1"
q "update push_token_challenges set expires_at = now() - interval '1 second' where installation = '$I4'" >/dev/null
expect "R14e an expired challenge proves nothing ('expired'), even with its nonce" "$(as $P3 $S2 "select confirm_push_token('$I4', '$SEC4', '$NONCE')")|$(q "select token_proven from push_devices where installation = '$I4'")" "expired|f"
for i in 1 2 3; do r=$(reg $P3 $S2 $I4 "$TOK1"); q "update push_token_challenges set expires_at = now() - interval '1 second' where installation = '$I4'" >/dev/null; done
expect "R14f repeated claims of one token: at most 3 challenges an hour, then 'proof: limited' and nothing more is sent to that phone" \
  "$(echo "$r" | grep -o '"proof": "[a-z]*"')|$(q "select count(*) from push_token_challenges where token = '$TOK1' and created_at > now() - interval '1 hour'")" "\"proof\": \"limited\"|3"
expect "R12f repeated claims from other installations never remove, pause or rebind P1" \
  "$(q "select count(*) || '/' || min(profile_id::text) || '/' || bool_and(secret_hash = sha256(convert_to('$SECV', 'UTF8'))) || '/' || coalesce(min(disabled_reason), 'enabled') from push_devices where installation = '$I1'")" "1/$P1/true/enabled"
reg $P1 $S1 $I1 'ExponentPushToken[device-one-ROTATED-aa]' >/dev/null
expect "R12g token rotation still works for the owner (a heartbeat with a new token replaces it; proven: it is the owner's own installation)" \
  "$(q "select token || '/' || coalesce(disabled_reason, 'enabled') || '/' || token_proven from push_devices where installation = '$I1'")" "ExponentPushToken[device-one-ROTATED-aa]/enabled/true"
# R12h: the legitimate case. A phone reinstalled and signed in to ANOTHER account: the challenge reaches that very phone,
# whose app is the claimant's, so it proves at once; then the old account's installation stops.
SECA=$(secret "$(reg $P2 $S3 $I2 "$TOK3")"); r=$(reg $P3 $S2 $I3 "$TOK3"); SEC3=$(secret "$r")
prep >/dev/null; CL=$(claim); N3=$(echo "$CL" | grep '"t": "v"' | grep "\"i\": \"$I3\"" | sed -n 's/.*"n": "\([0-9a-f]*\)".*/\1/p'); okall
expect "R12h a phone reinstalled and signed in to ANOTHER account: its challenge is answered by its own app: proven; only now the old account's installation stops" \
  "$(q "select coalesce(disabled_reason, 'enabled') from push_devices where installation = '$I2'")|$(as $P3 $S2 "select confirm_push_token('$I3', '$SEC3', '$N3')")|$(q "select token_proven from push_devices where installation = '$I3'")|$(q "select disabled_reason from push_devices where installation = '$I2'")" \
  "enabled|proven|t|token_moved"
B=$(book $P3 $TEN2 5 12:00 13:00); as $STAFF $S1 "select club_cancel_booking('$B', false)" >/dev/null; prep >/dev/null
match "R12i after the proof the new account's notices reach that phone" "$(claim)" "\"p\": \"$P3\""
okall
expect "R12j the proof is single-use: the same nonce again is 'not_pending'" "$(as $P3 $S2 "select confirm_push_token('$I3', '$SEC3', '$N3')")" "not_pending"
q "update push_devices set last_seen = now() - interval '31 days' where installation = '$I3'" >/dev/null
r=$(reg $P1 $S1 $I5 "$TOK3")
expect "R12k a DEAD holder (no heartbeat for 30 days) protects nobody: the claim is proven at once, the old one paused" \
  "$(q "select token_proven from push_devices where installation = '$I5'")|$(q "select disabled_reason from push_devices where installation = '$I3'")|$(echo "$r" | grep -c proof)" "t|token_moved|0"
# two sessions of one account register at once: one row, and exactly one secret (the last bind's) is valid
q "delete from push_devices" >/dev/null
for s in $S1 $S2 $S1 $S2; do ( reg $P1 $s $I1 "$TOK1" > /tmp/push_conc_${s}_$RANDOM ) & done; wait
expect "R13 concurrent registrations of one account: one row" "$(q "select count(*) from push_devices where installation = '$I1'")" "1"
rm -f /tmp/push_conc_*

echo "== preferences (contract §3)"
expect "P1 defaults: all on" "$(as $P1 $S1 "select messages || '/' || games || '/' || bookings from push_preferences()")" "true/true/true"
expect "P2 set returns the row" "$(as $P1 $S1 "select messages || '/' || games || '/' || bookings from set_push_preferences(true, false, true)")" "true/false/true"
match "P3 null refused; visitors refused" "$(as $P1 $S1 "select * from set_push_preferences(null, true, true)")|$(anon "select * from push_preferences()")" "ERR bad_input\|ERR permission denied"
as $P1 $S1 "select * from set_push_preferences(true, true, true)" >/dev/null

echo "== notice pushes: queued from the source, every right re-checked at claim (4.4)"
q "delete from push_devices; delete from push_outbox; delete from notifications" >/dev/null
r=$(reg $P1 $S1 $I1 "$TOK1" ios); SEC1=$(secret "$r")
B=$(book $P1 $TEN1 4 10:00 11:00)
prep >/dev/null
expect "N1 the player's OWN booking confirmation: in-app only, no push" "$(jobs $I1 "kind = 'n'")" "-"
as $STAFF $S1 "select club_cancel_booking('$B', true)" >/dev/null
NID=$(q "select id from notifications where booking_id = '$B' and kind = 'booking_cancelled'")
prep >/dev/null
c=$(claim | grep '"t": "n"')
match "N2 the club's cancellation: one alert, fixed title and text, TTL 24 h, collapse n:<id>, badge" "$c" "\|ios\|MatchSlot\|You have a booking update\.\|.*\|86400\|n:$NID\|[0-9]+$"
d=$(echo "$c" | cut -d'|' -f5)
expect "N2b the payload carries exactly v, t, id, r, k, b, p, g (no text, no name, no amount)" "$(q "select string_agg(k, ',' order by k) from jsonb_object_keys('$d'::jsonb) k")" "b,g,id,k,p,r,t,v"
okall
prep >/dev/null
expect "N3 one job per (device, notice, rev): a second prepare adds none" "$(jobs $I1 "kind = 'n'")" "n:sent"
# a desk booking for the player (made by staff): a push
B2=$(as $STAFF $S1 "select staff_book('$CLUB', '$TEN2', $(at 4 12:00), $(at 4 13:00), 'Desk for P1', null)" | tail -1)
q "update bookings set player_id = '$P1' where id = '$B2'" >/dev/null
q "insert into notifications (profile_id, kind, booking_id, body) values ('$P1', 'booking_confirmed', '$B2', 'x')" >/dev/null
prep >/dev/null
expect "N4 a confirmation of a booking someone else made for the player: queued" "$(jobs $I1 "kind = 'n' and status = 'pending'")" "n:pending"
q "update notifications set read_at = now() where booking_id = '$B2'" >/dev/null
claim >/dev/null
expect "N5 read between queueing and sending: skipped (read), never sent" "$(jobs $I1 "kind = 'n' and notice_id = (select id from notifications where booking_id = '$B2')")" "n:skipped:read"
mk() { q "insert into notifications (profile_id, kind, booking_id, match_id, actor_id, body) values ('$1', '$2', ${3:-null}, ${4:-null}, ${5:-null}, 'x') returning id" | head -1; }
X=$(mk $P1 booking_changed "'$B'"); prep >/dev/null
q "update notifications set rev = rev + 1, created_at = now() where id = '$X'" >/dev/null
claim >/dev/null
expect "N6 refreshed to a newer rev before sending: the old rev skipped (newer_rev)" "$(jobs $I1 "notice_id = '$X'")" "n:skipped:newer_rev"
prep >/dev/null; c=$(claim); okall
match "N6b the newer rev gets its own job and is sent with r = 2" "$c" "\"r\": 2"
X=$(mk $P1 booking_changed "'$B'"); prep >/dev/null
as $P1 $S1 "select * from set_push_preferences(true, true, false)" >/dev/null
claim >/dev/null
expect "N7 Bookings switched off: the queued booking push is not sent" "$(jobs $I1 "notice_id = '$X'")" "n:skipped:preference"
match "N7b ...and the in-app notice is untouched (unread)" "$(q "select read_at is null from notifications where id = '$X'")" "^t$"
as $P1 $S1 "select * from set_push_preferences(true, true, true)" >/dev/null
for case in "lease_expired:update push_devices set last_seen = now() - interval '31 days' where installation = '$I1':update push_devices set last_seen = now() where installation = '$I1'" \
            "device_disabled:update push_devices set disabled_at = now() where installation = '$I1':update push_devices set disabled_at = null where installation = '$I1'" \
            "suspended:insert into account_suspensions (profile_id, reason) values ('$P1', 'test'):delete from account_suspensions"; do
  why=${case%%:*}; rest=${case#*:}; doit=${rest%%:*}; undo=${rest#*:}
  X=$(mk $P1 booking_changed "'$B'"); prep >/dev/null; q "$doit" >/dev/null; claim >/dev/null; q "$undo" >/dev/null
  expect "N8 changed after queueing, re-checked at claim: $why" "$(jobs $I1 "notice_id = '$X'")" "n:skipped:$why"
done
X=$(mk $P1 booking_changed "'$B'"); prep >/dev/null; q "update push_outbox set created_at = now() - interval '25 hours' where notice_id = '$X'" >/dev/null; claim >/dev/null
expect "N9 a job older than 24 h expires unsent" "$(jobs $I1 "notice_id = '$X'")" "n:skipped:expired"
X=$(mk $P1 booking_changed "'$B'"); q "update notifications set created_at = now() - interval '25 hours' where id = '$X'" >/dev/null; prep >/dev/null
expect "N9b a notice older than 24 h is never queued" "$(jobs $I1 "notice_id = '$X'")" "-"
X=$(mk $P1 booking_changed "'$B'"); prep >/dev/null; q "delete from notifications where id = '$X'" >/dev/null; claim >/dev/null
expect "N10 a notice deleted before sending: never sent (skipped: gone)" "$(jobs $I1 "notice_id = '$X'")" "n:skipped:gone"
G=$(q "insert into matches (club_id, sport, organizer_id, start_at, end_at, players_needed, status, join_mode) values ('$CLUB', 'tennis', '$P1', now() + interval '3 days', now() + interval '3 days 1 hour', 3, 'open', 'open') returning id" | head -1)
q "insert into match_players (match_id, profile_id, status, joined_at) values ('$G', '$P2', 'pending', now())" >/dev/null
X=$(mk $P1 join_request null "'$G'" "'$P2'"); prep >/dev/null
q "insert into player_blocks (blocker_id, blocked_id) values ('$P1', '$P2')" >/dev/null; claim >/dev/null; q "delete from player_blocks" >/dev/null
expect "N11 the recipient blocked the actor after queueing: skipped (blocked)" "$(jobs $I1 "notice_id = '$X'")" "n:skipped:blocked"
X=$(mk $P1 player_joined null "'$G'" "'$P2'"); prep >/dev/null
q "insert into match_hidden (profile_id, match_id) values ('$P1', '$G')" >/dev/null; claim >/dev/null; q "delete from match_hidden" >/dev/null
expect "N12 the recipient hid the game after queueing: skipped (hidden)" "$(jobs $I1 "notice_id = '$X'")" "n:skipped:hidden"
reg $P3 $S2 $I3 "$TOK3" >/dev/null
X=$(mk $P3 player_joined null "'$G'" "'$P2'"); prep >/dev/null; claim >/dev/null
expect "N13 a game notice to someone no longer in the game: skipped (not_member)" "$(jobs $I3 "notice_id = '$X'")" "n:skipped:not_member"

echo "== queue: claims, contention, a sender that dies (4.5)"
q "delete from push_outbox" >/dev/null
for i in 1 2 3 4 5 6; do mk $P1 booking_changed "'$B'" >/dev/null; done; prep >/dev/null
NQ=$(q "select count(*) from push_outbox where status = 'pending'"); PIDS=$(q "select coalesce(string_agg(id::text, ','), '0') from push_outbox where status = 'pending'")
a=$( (sender "begin; select job_id from claim_push_work(4); select pg_sleep(0.6); commit;" > /tmp/push_c1) & sleep 0.2; sender "select job_id from claim_push_work(100)"; wait)
b=$(grep -E '^[0-9]+$' /tmp/push_c1)
expect "Q1 two senders at once claim disjoint jobs (SKIP LOCKED); claimed + skipped at claim = all $NQ" "$( (echo "$a"; echo "$b") | grep -E '^[0-9]+$' | sort | uniq -d | wc -l)|$(( $( (echo "$a"; echo "$b") | grep -cE '^[0-9]+$') + $(q "select count(*) from push_outbox where id in ($PIDS) and status = 'skipped'") ))" "0|$NQ"
expect "Q2 a claimed job is not claimed again while held (the sender may still be sending)" "$(sender "select count(*) from claim_push_work(100)")" "0"
q "update push_outbox set claimed_until = now() - interval '1 second' where status = 'pending'" >/dev/null
expect "Q3 the sender died before recording (lost answer): after 2 minutes the job is claimed again (at least once)" "$(sender "select count(*) from claim_push_work(100)")|$(q "select min(attempts) from push_outbox where status = 'pending'")" "$(q "select count(*) from push_outbox where id in ($PIDS) and status = 'pending'")|2"
J=$(q "select id from push_outbox where status = 'pending' order by id limit 1")
sender "select record_push_results('[{\"job\": $J, \"ok\": false, \"error\": \"MessageRateExceeded\", \"transient\": true}]')" >/dev/null
expect "Q4 a transient refusal: retried later with backoff" "$(q "select status || '/' || (next_attempt_at > now() + interval '30 seconds')::text || '/' || error_code from push_outbox where id = $J")" "pending/true/MessageRateExceeded"
q "update push_outbox set attempts = 5, next_attempt_at = now(), claimed_until = null where id = $J" >/dev/null
sender "select record_push_results('[{\"job\": $J, \"ok\": false, \"error\": \"MessageRateExceeded\", \"transient\": true}]')" >/dev/null
expect "Q5 bounded: after 5 attempts it fails for good" "$(q "select status from push_outbox where id = $J")" "failed"
J2=$(q "select id from push_outbox where status = 'pending' order by id limit 1 offset 0")
sender "select record_push_results('[{\"job\": $J2, \"ok\": false, \"error\": \"InvalidCredentials\", \"transient\": false}]')" >/dev/null
expect "Q6 a permanent refusal: failed at once, never retried" "$(q "select status from push_outbox where id = $J2")" "failed"
J3=$(q "select id from push_outbox where status = 'pending' order by id limit 1")
sender "select record_push_results('[{\"job\": $J3, \"ok\": false, \"error\": \"DeviceNotRegistered\", \"transient\": false}]')" >/dev/null
match "Q7 DeviceNotRegistered: the device is disabled; the other jobs on it are skipped at claim" "$(q "select disabled_reason from push_devices where installation = '$I1'")|$(q "update push_outbox set claimed_until = null where status = 'pending'"; sender "select count(*) from claim_push_work(100)")|$(jobs $I1 "status = 'skipped'" | tr ',' '\n' | sort -u | paste -sd,)" "^device_not_registered\|0\|n:skipped:device_disabled(,r:skipped:device_disabled)?$"
expect "Q8 a failing job never blocks the others (failed and skipped rows are not claimed again)" "$(q "select count(*) from push_outbox where status = 'pending'")" "0"
reg $P1 $S1 $I1 'ExponentPushToken[device-one-NEWTOKEN-a]' >/dev/null
expect "Q9 the phone's next heartbeat with a new token re-enables it" "$(q "select coalesce(disabled_reason, 'enabled') from push_devices where installation = '$I1'")" "enabled"
q "update push_outbox set ticket_id = 'TK', sent_at = now() - interval '20 minutes', status = 'sent' where id = $J2" >/dev/null
expect "Q10 receipts: due after 15 min; DeviceNotRegistered in a receipt disables the device" "$(sender "select count(*) from push_receipts_due(10)")|$(sender "select record_push_receipts('[{\"job\": $J2, \"ok\": false, \"error\": \"DeviceNotRegistered\"}]')")|$(q "select disabled_reason from push_devices where installation = '$I1'")" "1|1|device_not_registered"
reg $P1 $S1 $I1 'ExponentPushToken[device-one-NEWTOKEN-b]' >/dev/null
expect "Q11 two runs at once: the second answers busy and does nothing" "$( (sender "begin; select busy from push_prepare(1); select pg_sleep(0.6); commit;" >/dev/null) & sleep 0.2; sender "select busy from push_prepare(1)"; wait)" "t"

echo "== chat: trailing send, never a lost later message (4.6)"
q "delete from push_outbox; delete from match_players; update matches set status = 'cancelled'" >/dev/null
C=$(q "insert into matches (club_id, sport, organizer_id, start_at, end_at, players_needed, status, join_mode) values ('$CLUB', 'tennis', '$P1', now() + interval '3 days', now() + interval '3 days 1 hour', 3, 'open', 'open') returning id" | head -1)
q "insert into match_players (match_id, profile_id, status, joined_at) values ('$C', '$P2', 'accepted', now() - interval '1 hour')" >/dev/null
say() { as $P2 $S3 "insert into match_messages (match_id, profile_id, body) values ('$C', '$P2', '${1:-hi}') returning seq" | tail -1; }
s1=$(say one); prep >/dev/null; c=$(claim)
match "H1 one message: one alert 'You have a new message.', collapse c:<game>, s = its seq" "$c" "You have a new message\.\|.*\"s\": $s1.*\|86400\|c:$C"
okall
s2=$(say two); prep >/dev/null
expect "H2 a message within 30 s of the last alert: held until the window ends (not dropped)" "$(q "select (not_before > now() + interval '20 seconds')::text from push_outbox where kind = 'c' and status = 'pending'")|$(sender "select count(*) from claim_push_work(100)")" "true|0"
s3=$(say three); prep >/dev/null
expect "H3 another message in the window: the same held job now carries the latest seq" "$(q "select count(*) || '/' || max(seq) from push_outbox where kind = 'c' and status = 'pending'")" "1/$s3"
q "update push_outbox set not_before = now(), next_attempt_at = now() where kind = 'c' and status = 'pending'" >/dev/null
c=$(claim)
match "H4 at the window's end: one trailing alert, grouped text, s = the latest" "$c" "You have new messages\.\|.*\"s\": $s3"
okall
s4=$(say four); prep >/dev/null
as $P1 $S1 "select * from mark_conversation_read('$C', $s4)" >/dev/null
q "update push_outbox set not_before = now(), next_attempt_at = now() where kind = 'c' and status = 'pending'" >/dev/null; claim >/dev/null
expect "H5 read before the trailing send: skipped (read)" "$(q "select status || ':' || coalesce(skip_reason, '') from push_outbox where kind = 'c' and seq = $s4")" "skipped:read"
s5=$(say five); prep >/dev/null
expect "H6 after a read, the next message alerts at once (no window)" "$(q "select (not_before <= now())::text from push_outbox where kind = 'c' and seq = $s5")" "true"
q "update match_players set status = 'removed' where match_id = '$C' and profile_id = '$P2'" >/dev/null
q "insert into match_messages (match_id, profile_id, body) values ('$C', '$P3', 'x')" >/dev/null 2>&1
q "update match_players set status = 'accepted' where match_id = '$C' and profile_id = '$P2'" >/dev/null
q "insert into match_hidden (profile_id, match_id) values ('$P1', '$C')" >/dev/null; claim >/dev/null; q "delete from match_hidden" >/dev/null
expect "H7 the recipient lost access before sending (hid the game): skipped (no_access)" "$(q "select skip_reason from push_outbox where kind = 'c' and seq = $s5")" "no_access"
s6=$(say six); prep >/dev/null
q "insert into player_blocks (blocker_id, blocked_id) values ('$P1', '$P2')" >/dev/null; claim >/dev/null; q "delete from player_blocks" >/dev/null
expect "H8 the recipient blocked the sender before sending: skipped (nothing unread from others)" "$(q "select skip_reason from push_outbox where kind = 'c' and seq = $s6")" "read"
s7=$(say seven); prep >/dev/null
as $P1 $S1 "select * from set_push_preferences(false, true, true)" >/dev/null
expect "H9 Messages switched off: the held chat push is not sent" "$(q "select skip_reason from push_outbox where kind = 'c' and seq = $s7")" "preference"
as $P1 $S1 "select * from set_push_preferences(true, true, true)" >/dev/null
C2=$(q "insert into matches (club_id, sport, organizer_id, start_at, end_at, players_needed, status, join_mode) values ('$CLUB', 'tennis', '$P1', now() + interval '4 days', now() + interval '4 days 1 hour', 3, 'open', 'open') returning id" | head -1)
q "insert into match_players (match_id, profile_id, status, joined_at) values ('$C2', '$P2', 'accepted', now() - interval '1 hour')" >/dev/null
as $P2 $S3 "insert into match_messages (match_id, profile_id, body) values ('$C2', '$P2', 'other game')" >/dev/null
say again >/dev/null
q "update push_outbox set not_before = now(), next_attempt_at = now() where status = 'pending'" >/dev/null
prep >/dev/null; for i in 1 2 3; do ( prep >/dev/null ) & done; wait
expect "H10 several conversations: one job each; concurrent prepares never duplicate a (device, conversation, seq)" "$(q "select count(distinct match_id) || '/' || count(*) from push_outbox where kind = 'c' and status = 'pending'")|$(q "select count(*) from (select installation, match_id, seq from push_outbox where kind = 'c' group by 1, 2, 3 having count(*) > 1) d")" "2/2|0"

echo "== badge and cross-device clearing (4.7)"
q "delete from push_outbox; delete from push_devices; delete from push_accounts; delete from notifications; update matches set status = 'cancelled'" >/dev/null
reg $P1 $S1 $I1 "$TOK1" ios >/dev/null; reg $P1 $S2 $I2 "$TOK2" android >/dev/null
X=$(mk $P1 booking_changed "'$B'"); prep >/dev/null; claim >/dev/null; okall
prep >/dev/null; okall   # settle: both devices at badge 1
expect "B0 setup: one unread; both devices were sent the alert and hold badge 1" "$(q "select string_agg(badge_sent::text, ',' order by installation) from push_devices")|$(q "select count(*) from push_outbox where kind = 'n' and status = 'sent'")" "1,1|2"
as $P1 $S2 "select mark_notices_read_v('[{\"id\": \"$X\", \"rev\": 1}]', 'app-booking')" >/dev/null   # device B reads X
Y=$(mk $P1 booking_changed "'$B'")                                                                   # a different notice arrives
expect "B1a the total stays one" "$(q "select push_unread_count('$P1')")" "1"
prep >/dev/null
r=$(q "select clear::text || '|' || badge from push_outbox where installation = '$I1' and kind = 'r' and status = 'pending'")
expect "B1 device A gets a sync although the count did not change: badge 1, clear [X at rev 1]" "$r" "[{\"n\": \"$X\", \"r\": 1}]|1"
expect "B1b ...and Y is queued as an alert (stays unread)" "$(q "select count(*) from push_outbox where installation = '$I1' and kind = 'n' and notice_id = '$Y' and status = 'pending'")|$(q "select read_at is null from notifications where id = '$Y'")" "1|t"
claim >/dev/null; okall
expect "B1c the sync accepted: X's alert recorded as cleared on A; the next pass sends no second sync" "$(q "select (cleared_at is not null)::text from push_outbox where installation = '$I1' and notice_id = '$X'")|$(prep >/dev/null; q "select count(*) from push_outbox where installation = '$I1' and kind = 'r' and status = 'pending'")" "true|0"
Z=$(mk $P1 booking_changed "'$B'"); prep >/dev/null; claim >/dev/null; okall
q "update notifications set rev = 2, created_at = now() where id = '$Z'" >/dev/null
expect "B2 an old revision's acknowledgement cannot mark a newer revision read" "$(as $P1 $S1 "select mark_notices_read_v('[{\"id\": \"$Z\", \"rev\": 1}]', 'app-activity')")|$(q "select read_at is null from notifications where id = '$Z'")" "{\"stale\": [\"$Z\"], \"marked\": 0, \"unknown\": []}|t"
prep >/dev/null
expect "B2b nor clear its alert on another phone (rev 1 alert stays while rev 2 is unread)" "$(q "select count(*) from push_outbox where kind = 'r' and status = 'pending' and clear @> '[{\"n\": \"$Z\"}]'")" "0"
q "delete from push_outbox where kind = 'r' and status = 'pending'; update push_devices set badge_sent = 99" >/dev/null
prep >/dev/null; J=$(q "select id from push_outbox where installation = '$I1' and kind = 'r' and status = 'pending'")
claim >/dev/null; sender "select record_push_results('[{\"job\": $J, \"ok\": false, \"error\": \"InvalidCredentials\", \"transient\": false}]')" >/dev/null
expect "B3 a sync that failed for good: the device's badge is forced to resync next pass" "$(q "select coalesce(badge_sent::text, 'null') from push_devices where installation = '$I1'")|$(prep >/dev/null; q "select count(*) from push_outbox where installation = '$I1' and kind = 'r' and status = 'pending'")" "null|1"
gs=$(q "select string_agg(g::text, ',' order by id) from push_outbox where installation = '$I1' and kind = 'r'")
expect "B4 generations only grow per account" "$(echo "$gs" | tr ',' '\n' | sort -n | paste -sd,)" "$gs"
expect "B5 a badge sync carries no text: TTL 0, no title or body" "$(claim | grep '"t": "r"' | head -1 | awk -F'|' '{print $3 "|" $4 "|" $6}')" "-|-|0"

echo "== read provenance (§2.1)"
as $P1 $S2 "select mark_notices_read_v('[{\"id\": \"$Y\", \"rev\": 1}]', 'web-bell')" >/dev/null
expect "A1 a mark records via and session only" "$(q "select via || '/' || session_id from notice_read_audit where notice_id = '$Y'")" "web-bell/$S2"
match "A2 an unknown via is refused; old callers (items only) still work" "$(as $P1 $S1 "select mark_notices_read_v('[]', 'push')")|$(as $P1 $S1 "select mark_notices_read_v('[]')")" "ERR bad_items\|\{\"stale\": \[\], \"marked\": 0, \"unknown\": \[\]\}"
match "A3 players and visitors cannot read or write it; the direct read_at update is gone" "$(as $P1 $S1 "select count(*) from notice_read_audit")|$(anon "select count(*) from notice_read_audit")|$(as $P1 $S1 "update notifications set read_at = now() where profile_id = '$P1'")" "ERR permission denied.*\|ERR permission denied.*\|ERR permission denied"
match "A4 only the service role traces a notice" "$(as $P1 $S1 "select * from notice_read_trace('$Y')")|$(q "set role service_role; select via from notice_read_trace('$Y')")" "ERR permission denied.*\|web-bell"
q "insert into notice_read_audit (notice_id, profile_id, via, read_at) values ('$Y', '$P1', 'web-bell', now() - interval '32 days')" >/dev/null
expect "A5 a row past 31 days shows in push_health; push_maintenance deletes rows past 30 days" "$(q "set role service_role; select audit_over_31d from push_health()")|$(sender "select push_maintenance()->>'audit'")|$(q "select count(*) from notice_read_audit where read_at < now() - interval '30 days'")" "1|1|0"
W=$(mk $P1 booking_changed "'$B'")
( q "begin; lock table notice_read_audit in access exclusive mode; select pg_sleep(2); commit;" >/dev/null ) & sleep 0.3
t0=$(date +%s%N); r=$(as $P1 $S1 "select mark_notices_read_v('[{\"id\": \"$W\", \"rev\": 1}]', 'app-activity')->>'marked'"); ms=$(( ($(date +%s%N) - t0) / 1000000 )); wait
expect "A6 the audit table locked: the mark still commits, without waiting long ($( [ $ms -lt 600 ] && echo fast || echo "${ms}ms"))" "$r|$(q "select read_at is not null from notifications where id = '$W'")|$( [ $ms -lt 600 ] && echo fast || echo slow)" "1|t|fast"

echo "== the sender's rights (4.8): only its own functions, no table, no booking or money path"
allowed="claim_push_work(integer),push_health(),push_maintenance(),push_prepare(integer),push_receipts_due(integer),record_push_receipts(jsonb),record_push_results(jsonb)"
got=$(q "select string_agg(p.oid::regprocedure::text, ',' order by p.proname)
          from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('push_sender', p.oid, 'execute')
           and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')" | sed 's/p_limit integer/integer/g; s/p_accounts integer/integer/g; s/p_results jsonb/jsonb/g; s/p_receipts jsonb/jsonb/g')
expect "S1 push_sender can execute exactly the seven sender functions (every function in the schema checked)" "$got" "$allowed"
expect "S2 push_sender has no right on any table or view" "$(q "select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p')
   and (has_table_privilege('push_sender', c.oid, 'select') or has_table_privilege('push_sender', c.oid, 'insert') or has_table_privilege('push_sender', c.oid, 'update') or has_table_privilege('push_sender', c.oid, 'delete'))")" "0"
match "S3 as push_sender: booking, cancellation, payment confirmation and refund calls are refused" \
  "$(sender "select t_book_at_desk('$TEN1', now() + interval '2 days', now() + interval '2 days 1 hour', gen_random_uuid())")|$(sender "select cancel_booking('$B', true)")|$(sender "select confirm_payment(gen_random_uuid(), 'x', 1)")|$(sender "update bookings set status = 'cancelled'")|$(sender "select * from payments")" \
  "ERR permission denied.*\|ERR permission denied.*\|ERR permission denied.*\|ERR permission denied.*\|ERR permission denied"
expect "S4 the sender's functions never write a booking or money table (static, function bodies)" "$(q "select count(*) from pg_proc where proname in ('push_prepare','claim_push_work','record_push_results','push_receipts_due','record_push_receipts','push_maintenance','push_health')
   and prosrc ~* '(update|insert into|delete from)\s+(bookings|payments|credit_transactions|fee_charges|club_payouts|payment_attempts|refunds?)\M'")" "0"

echo "== a push problem never fails a booking, cancellation, payment, chat or mark (4.9)"
q "delete from push_outbox" >/dev/null
( q "begin; lock table push_events in access exclusive mode; select pg_sleep(3); commit;" >/dev/null ) & sleep 0.3
t0=$(date +%s%N); B3=$(book $P1 $TEN2 6 10:00 11:00); ms=$(( ($(date +%s%N) - t0) / 1000000 ))
t1=$(date +%s%N); as $STAFF $S1 "select club_cancel_booking('$B3', true)" >/dev/null; ms2=$(( ($(date +%s%N) - t1) / 1000000 )); wait
expect "F1 push_events locked exclusively: the booking and the club's cancellation commit (booking ${ms} ms, cancellation ${ms2} ms)" "$(q "select status from bookings where id = '$B3'")|$( [ $ms -lt 1000 ] && [ $ms2 -lt 1000 ] && echo bounded || echo slow)" "cancelled|bounded"
( q "begin; lock table push_events in access exclusive mode; lock table notice_read_audit in access exclusive mode; select pg_sleep(3); commit;" >/dev/null ) & sleep 0.3
W2=$(mk $P1 booking_changed "'$B'")
t0=$(date +%s%N); r=$(as $P1 $S1 "select mark_notices_read_v('[{\"id\": \"$W2\", \"rev\": 1}]', 'app-activity')->>'marked'"); ms=$(( ($(date +%s%N) - t0) / 1000000 )); wait
expect "F8 two strong locks at once (events and audit): a mark commits; ${ms} ms (each wait ≤ 100 ms per acquisition)" "$r|$( [ $ms -lt 800 ] && echo bounded || echo slow)" "1|bounded"
q "create function zz_fail() returns trigger language plpgsql as \$\$ begin raise exception 'injected push failure'; end \$\$; create trigger zz_fail before insert on push_events for each row execute function zz_fail();" >/dev/null
B4=$(book $P1 $TEN2 6 12:00 13:00)
r=$(as $STAFF $S1 "select club_cancel_booking('$B4', true)" | tail -1)
C3=$(q "insert into matches (club_id, sport, organizer_id, start_at, end_at, players_needed, status, join_mode) values ('$CLUB', 'tennis', '$P1', now() + interval '5 days', now() + interval '5 days 1 hour', 3, 'open', 'open') returning id" | head -1)
q "insert into match_players (match_id, profile_id, status, joined_at) values ('$C3', '$P2', 'accepted', now() - interval '1 hour')" >/dev/null
s8=$(as $P2 $S3 "insert into match_messages (match_id, profile_id, body) values ('$C3', '$P2', 'with push broken') returning seq" | tail -1)
expect "F3 the dirty mark always fails: booking, cancellation and chat message all commit" "$(q "select status from bookings where id = '$B4'")|$(echo "$s8" | grep -cE '^[0-9]+$')" "cancelled|1"
q "drop trigger zz_fail on push_events; drop function zz_fail()" >/dev/null
lat() {  # <on|off>: p50/p95 of book_at_desk + cancel in ms, 40 rounds, one session
  q "alter table notifications ${1/on/enable}${1/off/disable} trigger push_mark_notices_ins" >/dev/null 2>&1
  $PSQL -d $T -X -q -At -c "set role authenticated; set request.jwt.claim.sub = '$P1'" -c "
    do \$\$ declare t timestamptz; d float8[] := '{}'; b uuid; i int; begin
      for i in 1..40 loop
        t := clock_timestamp();
        select booking_id into b from t_book_at_desk('$TEN2', $(at 8 08:00) + make_interval(hours => (i % 14)), $(at 8 08:00) + make_interval(hours => (i % 14) + 1), gen_random_uuid());
        perform cancel_booking(b, false);
        d := d || extract(epoch from clock_timestamp() - t) * 1000;
      end loop;
      raise notice 'LAT %/%', round((select percentile_cont(0.5) within group (order by x) from unnest(d) x)::numeric, 2), round((select percentile_cont(0.95) within group (order by x) from unnest(d) x)::numeric, 2);
    end \$\$" 2>&1 | sed -n 's/.*LAT //p'
}
q "alter table notifications enable trigger push_mark_notices_ins" >/dev/null
on=$(lat on); off=$(q "alter table notifications disable trigger push_mark_notices_ins; alter table notifications disable trigger push_mark_notices_upd" >/dev/null; lat off)
q "alter table notifications enable trigger push_mark_notices_ins; alter table notifications enable trigger push_mark_notices_upd" >/dev/null
echo "info F6 latency, book + cancel (p50/p95 ms): push marks on $on, off $off"
p95on=${on#*/}; p95off=${off#*/}
expect "F6 the push marks add little to a booking + cancellation (p95 difference under 5 ms)" "$(awk -v a="$p95on" -v b="$p95off" 'BEGIN { print (a - b < 5) ? "small" : "large" }')" "small"

echo "== lock-screen privacy (WS14, 9 Dec): only four fixed texts, only booking/game/chat kinds, no content in the payload"
PUSHABLE="booking_confirmed booking_changed booking_cancelled booking_cancelled_platform join_request join_accepted join_declined player_removed player_left player_joined match_cancelled match_full_waiting booking_moved booking_unlinked court_resolved court_lost"
inlist=$(echo $PUSHABLE | sed "s/[a-z_]*/'&'/g; s/ /,/g")
expect "L1 every pushable kind maps to one of the two fixed texts (no kind falls through to null)" \
  "$(q "select string_agg(distinct coalesce(push_text(k), 'NULL'), '|' order by coalesce(push_text(k), 'NULL')) from unnest(array[$inlist]) k")" \
  "You have a booking update.|You have a game update."
# 0157 (18 Dec): account alerts (club applications, the administrators' review notice, photo reviews) are category
# 'account' with their own fixed text; every other kind below stays in-app only
ACCOUNT="'club_application','club_application_submitted','photo_approved','photo_declined'"
expect "L1a account kinds: category account, the fixed account text" \
  "$(q "select string_agg(distinct push_category(k) || ':' || push_text(k), '|') from unnest(array[$ACCOUNT]) k")" "account:You have an account update."
expect "L1b the only texts push_text can produce: five (chat single and grouped, game, booking, account)" \
  "$(q "select string_agg(distinct t, '|' order by t) from (select push_text(k) t from unnest(array[$inlist, $ACCOUNT, 'chat']) k union select push_text('chat', true)) x")" \
  "You have a booking update.|You have a game update.|You have a new message.|You have an account update.|You have new messages."
NONPUSH="match_message photo_reported refund_due account_suspended account_deleted payment_received credit_purchased club_cancelled staff_role walk_in desk_booking some_future_kind"
expect "L2 every other kind (reported photos, refunds, payments, credits, staff, account, chat notices, unknown ones) has no category" \
  "$(q "select count(*) from unnest(array[$(echo $NONPUSH | sed "s/[a-z_]*/'&'/g; s/ /,/g")]) k where push_category(k) is not null")" "0"
q "delete from push_outbox; delete from notifications where profile_id = '$P1'" >/dev/null
q "delete from push_devices where profile_id = '$P1' or installation = '$I1'" >/dev/null; r=$(reg $P1 $S1 $I1 "$TOK1" ios)
for k in $NONPUSH; do mk $P1 $k >/dev/null; done
prep >/dev/null
expect "L3 those notices queue no alert at all (in-app only)" "$(jobs $I1 "kind = 'n'")" "-"
q "insert into notifications (profile_id, kind, body) values ('$P1', 'booking_changed', 'Maya Haddad moved your booking at Batroun Tennis 1 to 18:00, 25 USD due')" >/dev/null
prep >/dev/null
c=$(claim | grep '"t": "n"')
expect "L4 a notice whose own text names a person, club, court, time and amount: the alert says only the fixed words" \
  "$(echo "$c" | cut -d'|' -f3,4)" "MatchSlot|You have a booking update."
# words only: digits such as 25 or 18 occur inside ids by chance; L5 proves every payload value is an id, a number or the kind
expect "L4b nothing of that text is in the payload either (names, club, court, currency)" "$(echo "$c" | grep -ciE 'maya|haddad|batroun|tennis|usd')" "0"
L5=$(echo "$c" | cut -d'|' -f5)
expect "L5 payload values are ids, revisions and the kind only (every value a uuid, an integer or a known kind)" \
  "$(q "select count(*) from jsonb_each_text('$L5'::jsonb) e where not (e.value ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or e.value ~ '^[0-9]+$' or e.value in ('n', 'booking_changed'))")" "0"
okall

echo "== time limits (Paul 7 Dec 4.9, 10.5): what bounds the sender"
q "create or replace function zz_st() returns int language plpgsql set statement_timeout = '500ms' as \$\$ begin perform pg_sleep(1.2); return 1; end \$\$" >/dev/null
t0=$(date +%s%N); r=$(q "select zz_st()"); ms=$(( ($(date +%s%N) - t0) / 1000000 ))
expect "T1 a function-level statement_timeout does NOT bound the function (it ran ${ms} ms past a 500 ms setting): the bound must come from the role" "$r|$( [ $ms -ge 1100 ] && echo unbounded || echo bounded)" "1|unbounded"
expect "T2 push_sender's own role settings: statement_timeout 10s, lock_timeout 1s, idle in transaction 15s (PostgREST applies them per request)" \
  "$(q "select array_to_string(setconfig, ',') from pg_db_role_setting s join pg_roles r on r.oid = s.setrole where r.rolname = 'push_sender' and s.setdatabase = 0")" \
  "statement_timeout=10s,lock_timeout=1s,idle_in_transaction_session_timeout=15s"
expect "T3 no 0124 function claims a statement_timeout of its own" "$(q "select count(*) from pg_proc where proname like '%push%' and array_to_string(proconfig, ',') like '%statement_timeout%'")" "0"

echo "== account closing (§3.2)"
reg $P2 $S3 $I3 "$TOK3" >/dev/null; mk $P2 booking_changed "'$B'" >/dev/null; prep >/dev/null
q "insert into notice_read_audit (notice_id, profile_id, via) values (gen_random_uuid(), '$P2', 'web-bell')" >/dev/null
q "insert into account_deletions (subject_id, requested_via) values ('$P2', 'app')" >/dev/null
expect "D1 closing starts: the account's devices, queued pushes and read provenance are gone at once" "$(q "select count(*) from push_devices where profile_id = '$P2'")|$(q "select count(*) from push_outbox where profile_id = '$P2'")|$(q "select count(*) from notice_read_audit where profile_id = '$P2'")" "0|0|0"
expect "D2 a closing account cannot register again" "$(reg $P2 $S3 $I3 "$TOK3")" "ERR forbidden"

echo "== retention (WS24 R24-1, R24-2): push_maintenance prunes spent challenges and what a closing account still has"
q "delete from push_devices where profile_id = '$P1'" >/dev/null; reg $P1 $S1 $I1 "$TOK1" ios >/dev/null
q "insert into push_token_challenges (installation, profile_id, token, nonce, created_at, expires_at)
   select '$I1'::uuid, '$P1'::uuid, '$TOK1', repeat('a', 64), now() - interval '2 days', now() - interval '2 days' + interval '10 minutes' union all
   select '$I1'::uuid, '$P1'::uuid, '$TOK1', repeat('b', 64), now() - interval '5 minutes', now() + interval '5 minutes'" >/dev/null
m=$(q "select push_maintenance()")
expect "M1 a challenge older than a day is pruned, a fresh one is kept (R24-1)" \
  "$(q "select count(*) filter (where nonce = repeat('a', 64)) || '/' || count(*) filter (where nonce = repeat('b', 64)) from push_token_challenges where installation = '$I1'")|$(echo "$m" | grep -o '"challenges": [0-9]*')" '0/1|"challenges": 1'
# a device row left behind by a closing account (the immediate removal at closing is best effort): put back by the owner
q "alter table push_devices disable trigger closed_account_lockout" >/dev/null
q "insert into push_devices (installation, profile_id, binding_id, token, platform, build, session_id, secret_hash, last_seen, owner_since, token_proven)
   select gen_random_uuid(), '$P2', gen_random_uuid(), 'ExponentPushToken[left-behind-closing-dd]', 'ios', '0.8.0', '$S3', sha256('x'), now(), now(), true" >/dev/null
q "alter table push_devices enable trigger closed_account_lockout" >/dev/null
left=$(q "select count(*) from push_devices where profile_id = '$P2'")
q "insert into notice_read_audit (notice_id, profile_id, via) values (gen_random_uuid(), '$P2', 'web-bell')" >/dev/null
m=$(q "select push_maintenance()")
expect "M2 the next maintenance removes a closing account's leftover device and read provenance (R24-2)" \
  "$left|$(q "select count(*) from push_devices where profile_id = '$P2'")/$(q "select count(*) from notice_read_audit where profile_id = '$P2'")" "1|0/0"
expect "M3 an account that is not closing keeps its device" \
  "$(q "select count(*) from push_devices where profile_id = '$P1'")" "1"

echo
[ $status = 0 ] && echo "PASSED $n of $n" || echo "FAILED (see above)"
exit $status
