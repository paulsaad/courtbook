#!/usr/bin/env bash
# 0119 notice delivery retry (docs/notifications/CONTRACT.md, "Delivery and retry"): a booking notice that cannot be written
# at the moment of the booking change is queued and delivered later, exactly once, from the booking's current state.
# On a scratch copy of courtbook_test (which run.sh builds with 0119). LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/notifications/retry.sh
#   WITHOUT_DRAFT=1 ...   negative control: 0119 undone first (supabase/rollback/0119_down.sql); the queue checks must fail
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_notice_retry; DOWN=supabase/rollback/0119_down.sql
$PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T template courtbook_test" >/dev/null 2>&1 \
  || { echo "could not make the scratch copy (run run.sh first)"; exit 2; }
trap '$PSQL -q -d postgres -c "drop database if exists courtbook_notice_retry" >/dev/null 2>&1' EXIT
$PSQL -q -d $T -X -At -c "select to_regclass('public.notice_outbox')" | grep -q notice_outbox || { echo "0119 is not in courtbook_test (run run.sh on this branch)"; exit 2; }
$PSQL -q -d $T -X -c "delete from notice_outbox" >/dev/null   # run.sh's own races may have queued some
[ -z "${WITHOUT_DRAFT:-}" ] || $PSQL -q -d $T -X -v ON_ERROR_STOP=1 -1 -f $DOWN >/dev/null 2>&1 || { echo "the undo does not apply"; exit 2; }

P1=11111111-1111-1111-1111-111111111111; P2=22222222-2222-2222-2222-222222222222
STAFF=66666666-cccc-4ccc-8ccc-666666666666; ADMIN=33333333-3333-3333-3333-333333333333
q()  { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
CLUB=$(q "select id from clubs where slug = 'batroun'")
TEN1=$(q "select id from courts where club_id = '$CLUB' and name = 'Tennis 1'"); TEN2=$(q "select id from courts where club_id = '$CLUB' and name = 'Tennis 2'")
for v in "$CLUB" "$TEN1" "$TEN2"; do echo "$v" | grep -qE '^[0-9a-f-]{36}$' || { echo "fixture lookup failed: [$CLUB] [$TEN1] [$TEN2]"; exit 2; }; done
as()  { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "set role authenticated; set request.jwt.claim.sub = '$1'" -c "$2" 2>&1; }
svc() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "set role service_role; set request.jwt.claim.sub = ''" -c "$1" 2>&1; }
at() { echo "(date_trunc('day', now() at time zone 'Asia/Beirut') + interval '$1 days' + time '$2') at time zone 'Asia/Beirut'"; }
book() { as "$1" "select (book_at_desk('$2', $(at "$3" "$4"), $(at "$3" "$5"), gen_random_uuid())).booking_id" | tail -1; }
# another transaction holds a profile FOR UPDATE (as hold_slot and book_at_desk do while they wait for a court)
hold() { $PSQL -d $T -X -q -c "begin" -c "select 1 from profiles where id = '$1' for update" -c "select pg_sleep(${2:-3})" -c "commit" >/dev/null 2>&1 & HOLDER=$!; sleep 0.7; }
release() { wait $HOLDER 2>/dev/null; }
# the club cancels while the player's profile is busy: the notice is queued, never waited for
queued_cancel() { hold $P1 3; t0=$(date +%s%N); r=$($PSQL -d $T -X -q -At -c "set role authenticated; set request.jwt.claim.sub = '$STAFF'; set statement_timeout = '2s'" -c "select cancel_booking('$1', false)" 2>&1); ms=$(( ($(date +%s%N) - t0) / 1000000 )); release; }
deliver() { svc "select delivered || '/' || superseded || '/' || dropped || '/' || retrying || '/' || failed from deliver_pending_notices(${1:-100})"; }
due_now() { q "update notice_outbox set next_attempt_at = now() where status = 'pending'" >/dev/null; }
outbox() { q "select coalesce(string_agg(status, ',' order by id), '-') from notice_outbox where booking_id = '$1'"; }
notices() { q "select count(*) from notifications where booking_id = '$1'${2:+ and kind = '$2'}"; }

status=0; n=0
ok() { n=$((n + 1)); echo "ok   $1"; }
bad() { n=$((n + 1)); echo "FAIL $1${2:+: $2}"; status=1; }
expect() { [ "$2" = "$3" ] && ok "$1" || bad "$1" "wanted [$3], got [$2]"; }
has() { echo "$2" | grep -q -- "$3" && ok "$1" || bad "$1" "wanted '$3' in [$2]"; }

q "update profiles set name = coalesce(name, 'Player ' || left(id::text, 4)), phone = coalesce(phone, '+9617' || right(replace(id::text, '-', ''), 7)),
     age_confirmed_at = coalesce(age_confirmed_at, now()), age_confirmed_via = coalesce(age_confirmed_via, 'web')
   where id in ('$P1', '$P2')" >/dev/null 2>&1 || q "update profiles set name = coalesce(name, 'Player ' || left(id::text, 4)) where id in ('$P1', '$P2')" >/dev/null
for s in "update clubs set active = true, max_upcoming_bookings = 20, booking_window_days = 30, timezone = 'Asia/Beirut' where id = '$CLUB'" "update courts set active = true where id in ('$TEN1', '$TEN2')" "update matches set status = 'cancelled'" "update bookings set status = 'cancelled', cancelled_at = now() where status in ('confirmed', 'pending') and start_at > now()" "delete from blocks where end_at > now()" "delete from notifications" "delete from account_deletions where subject_id in ('$P1', '$P2')"; do
  r=$(q "$s") || { echo "setup failed: $s: $r"; exit 2; }
done

echo "== the original deadlock: the club's change never waits for a busy player row, and the notice is kept"
B=$(book $P1 $TEN1 3 10:00 11:00); echo "$B" | grep -qE '^[0-9a-f-]{36}$' || { echo "could not book: $B"; exit 2; }
queued_cancel $B
expect "D1 the cancellation stands, without waiting for the busy row" "$(q "select status from bookings where id = '$B'")|$([ $ms -lt 1500 ] && echo fast || echo "waited ${ms}ms: $r")" "cancelled|fast"
expect "D2 no notice yet, one queued event (not lost)" "$(notices $B)|$(outbox $B)|$(q "select count(*) from notice_failures where at > now() - interval '1 minute'")" "0|pending|0"
expect "D3 the queue keeps ids, the kind, the actor and the SQLSTATE only (no text)" "$(q "select kind || '/' || (actor_id = '$STAFF') || '/' || last_sqlstate from notice_outbox where booking_id = '$B'")" "booking_cancelled/true/55P03"
expect "D4 no column of the queue holds text a person wrote" "$(q "select count(*) from information_schema.columns where table_name = 'notice_outbox' and column_name in ('body', 'text', 'note', 'message')")" "0"

echo "== automatic retry: delivered once, from the booking as it is now"
expect "R1 the retry delivers it" "$(deliver)" "1/0/0/0/0"
r=$(q "select kind || '|' || (actor_id = '$STAFF') || '|' || body from notifications where booking_id = '$B'")
has "R1b one cancellation notice to the player, with the actor, naming the club and the time" "$r" "^booking_cancelled|true|.* cancelled your booking for .*, 10:00\.$"
expect "R1c the event is finished and its actor id cleared" "$(q "select status || '/' || coalesce(actor_id::text, 'null') || '/' || attempts from notice_outbox where booking_id = '$B'")" "delivered/null/1"
expect "R2 running it again delivers nothing more (idempotent)" "$(deliver)|$(notices $B)" "0/0/0/0/0|1"

echo "== a row still busy at retry time is retried later, with backoff"
B=$(book $P1 $TEN1 4 10:00 11:00); queued_cancel $B
hold $P1 3; r=$(deliver); release
expect "R3 busy again: not delivered, one retry scheduled" "$r|$(notices $B)" "0/0/0/1/0|0"
expect "R3b the attempt is counted and the next one is later" "$(q "select attempts || '/' || (next_attempt_at > now()) from notice_outbox where booking_id = '$B'")" "1/true"
expect "R3c not due yet: the next run leaves it" "$(deliver)" "0/0/0/0/0"
due_now; expect "R3d once due, delivered" "$(deliver)|$(notices $B)" "1/0/0/0/0|1"

echo "== the player's own count delivers their waiting notices first (the bell is current when they look)"
B=$(book $P1 $TEN1 5 10:00 11:00); queued_cancel $B
before=$(q "select count(*) from notifications where profile_id = '$P1' and read_at is null")
expect "U1 another player's count does not deliver mine" "$(as $P2 "select unread_notice_count()" >/dev/null; outbox $B)" "pending"
expect "U2 my count includes it, and it is delivered" "$(as $P1 "select unread_notice_count()")|$(outbox $B)" "$((before + 1))|delivered"

echo "== concurrent retries never deliver twice"
for i in 1 2 3 4 5 6 7 8 9 10 11 12; do b=$(book $P1 $TEN2 $((6 + i / 4)) $(printf '%02d:00' $((8 + (i % 4) * 2))) $(printf '%02d:00' $((9 + (i % 4) * 2)))); echo "$b"; done > /tmp/retry_bookings.txt
grep -cE '^[0-9a-f-]{36}$' /tmp/retry_bookings.txt | grep -qx 12 || { echo "could not book 12: $(head -3 /tmp/retry_bookings.txt)"; exit 2; }
hold $P1 4
while read -r b; do $PSQL -d $T -X -q -At -c "set role authenticated; set request.jwt.claim.sub = '$STAFF'" -c "select cancel_booking('$b', false)" >/dev/null 2>&1; done < /tmp/retry_bookings.txt
release
expect "C0 twelve club cancellations while the row was busy: twelve queued" "$(q "select count(*) from notice_outbox where status = 'pending'")" "12"
for w in 1 2 3 4; do svc "select delivered from deliver_pending_notices(5)" > /tmp/retry_w$w.txt 2>&1 & done; wait
sum=$(cat /tmp/retry_w*.txt | awk '{s += $1} END {print s + 0}')
for _ in 1 2 3 4 5 6 7 8 9 10; do [ "$(q "select count(*) from notice_outbox where status = 'pending'")" = 0 ] && break; d=$(deliver | cut -d/ -f1); case "$d" in ''|*[!0-9]*) break;; esac; sum=$((sum + d)); done
expect "C1 four workers at once, then until empty: twelve delivered in total" "$sum" "12"
expect "C2 exactly one notice per booking (no duplicate)" "$(q "select count(*) || '/' || count(distinct booking_id) from notifications where booking_id in ($(sed "s/.*/'&'/" /tmp/retry_bookings.txt | paste -sd,))")" "12/12"

echo "== superseded events: the player is told the latest state only"
B=$(book $P1 $TEN1 9 10:00 11:00)
hold $P1 3
as $STAFF "select move_booking_priced('$B', '$TEN1', $(at 9 12:00), $(at 9 13:00), quote_price('$TEN1', $(at 9 12:00), $(at 9 13:00)), '$TEN1', $(at 9 10:00), $(at 9 11:00))" >/dev/null
release
as $STAFF "select cancel_booking('$B', false)" >/dev/null   # written at once: the row is free now
expect "S1 a queued change, then a cancellation written at once" "$(outbox $B)|$(notices $B)" "pending|1"
due_now; expect "S1b the change is superseded, not delivered after the cancellation" "$(deliver)|$(notices $B)|$(notices $B booking_changed)" "0/1/0/0/0|1|0"
B=$(book $P1 $TEN1 10 10:00 11:00)
hold $P1 4
as $STAFF "select move_booking_priced('$B', '$TEN1', $(at 10 12:00), $(at 10 13:00), quote_price('$TEN1', $(at 10 12:00), $(at 10 13:00)), '$TEN1', $(at 10 10:00), $(at 10 11:00))" >/dev/null
as $STAFF "select cancel_booking('$B', false)" >/dev/null
release
expect "S2 two queued events for one booking (changed, then cancelled)" "$(outbox $B)" "pending,pending"
expect "S2b the older is superseded, the newer delivered: one cancellation notice" "$(deliver)|$(notices $B)|$(notices $B booking_cancelled)" "1/1/0/0/0|1|1"
B=$(book $P1 $TEN1 11 10:00 11:00)
q "update bookings set status = 'pending' where id = '$B'" >/dev/null
hold $P1 3; svc "update bookings set status = 'confirmed' where id = '$B'" >/dev/null; release
as $P1 "select cancel_booking('$B', false)" >/dev/null   # the player's own cancellation: no notice of its own
expect "S3 a queued confirmation whose booking the player has since cancelled is superseded" "$(deliver)|$(notices $B)" "0/1/0/0/0|0"

echo "== deleted or closing accounts, reassigned bookings, game bookings"
B=$(book $P1 $TEN1 12 10:00 11:00); queued_cancel $B
q "insert into account_deletions (subject_id, requested_via) values ('$P1', 'web')" >/dev/null
expect "X1 the player's account is closing: dropped, no notice" "$(deliver)|$(notices $B)|$(outbox $B)" "0/0/1/0/0|0|dropped"
q "delete from account_deletions where subject_id = '$P1'" >/dev/null
B=$(book $P1 $TEN1 13 10:00 11:00); queued_cancel $B
q "update notice_outbox set profile_id = gen_random_uuid() where booking_id = '$B'" >/dev/null   # an account that no longer exists
expect "X2 an account that no longer exists (or a booking now someone else's): dropped" "$(deliver)|$(notices $B)" "0/0/1/0/0|0"
B=$(book $P1 $TEN1 14 10:00 11:00)
hold $P1 3
as $STAFF "select move_booking_priced('$B', '$TEN1', $(at 14 12:00), $(at 14 13:00), quote_price('$TEN1', $(at 14 12:00), $(at 14 13:00)), '$TEN1', $(at 14 10:00), $(at 14 11:00))" >/dev/null
release
M=$(as $P1 "select post_match('$CLUB', 'tennis', $(at 14 12:00), $(at 14 13:00), 1, 10, 2, null, '$B', 'open', gen_random_uuid())" | tail -1)
expect "X3 a queued change, then the player opens the booking to a game" "$(outbox $B)|$(q "select count(*) from matches where booking_id = '$B' and status <> 'cancelled'")" "pending|1"
expect "X3b dropped at delivery: the game's own notices cover a game's booking" "$(deliver)|$(notices $B)" "0/0/1/0/0|0"
q "update matches set status = 'cancelled' where booking_id = '$B'" >/dev/null

echo "== the platform-fault cancellation keeps only its own notice, also when the generic one was queued"
B=$(book $P1 $TEN1 15 10:00 11:00)
hold $P1 3; r=$(as $ADMIN "select admin_platform_fault('$B', 'test')"); release
if echo "$r" | grep -q ERROR; then echo "skip PF (admin_platform_fault: $r)"; else
  expect "PF the queued generic cancellation is superseded in the same transaction; no generic notice later" "$(outbox $B)|$(deliver)|$(notices $B booking_cancelled)" "superseded|0/0/0/0/0|0"
fi

echo "== a notice that keeps failing: failed after 10 attempts, admins told once, health STOP"
B=$(book $P1 $TEN1 16 10:00 11:00); B2=$(book $P1 $TEN2 16 10:00 11:00); queued_cancel $B
q "update clubs set timezone = 'Not/A_Zone' where id = '$CLUB'" >/dev/null
q "update notice_outbox set attempts = 8 where booking_id = '$B'" >/dev/null
expect "F1 attempt 9 fails: retrying" "$(deliver)" "0/0/0/1/0"
due_now; expect "F2 attempt 10 fails: failed" "$(deliver)|$(q "select status || '/' || attempts || '/' || last_sqlstate from notice_outbox where booking_id = '$B'")" "0/0/0/0/1|failed/10/22023"
expect "F3 each admin gets one in-app notice" "$(q "select count(*) from notifications where profile_id = '$ADMIN' and kind = 'notice_delivery_failed'")" "1"
queued_cancel $B2; q "update notice_outbox set attempts = 9 where booking_id = '$B2'" >/dev/null
expect "F4 a second failure while that notice is unread: no second admin notice" "$(deliver)|$(q "select count(*) from notifications where profile_id = '$ADMIN' and kind = 'notice_delivery_failed'")" "0/0/0/0/1|1"
has "F5 the health check STOPs on it (H4)" "$($PSQL -d $T -X -At -F'|' -f supabase/live/notices_health.sql 2>&1)" "H4.*|STOP"
q "update clubs set timezone = 'Asia/Beirut' where id = '$CLUB'" >/dev/null
B=$(book $P1 $TEN1 17 10:00 11:00); queued_cancel $B; q "update notice_outbox set created_at = now() - interval '40 minutes' where booking_id = '$B'" >/dev/null
has "F6 a notice waiting more than 30 minutes: health STOP (H3)" "$($PSQL -d $T -X -At -F'|' -f supabase/live/notices_health.sql 2>&1)" "H3.*over 30 min: 1|STOP"
deliver >/dev/null

echo "== lost only if the queue itself fails, and then recorded"
B=$(book $P1 $TEN1 18 10:00 11:00)
q "alter table notice_outbox add constraint test_block_queue check (kind <> 'booking_cancelled') not valid" >/dev/null
queued_cancel $B
q "alter table notice_outbox drop constraint test_block_queue" >/dev/null
expect "L1 the cancellation still stands, and the lost notice is recorded (health H1 STOP)" "$(q "select status from bookings where id = '$B'")|$(q "select source || '/' || kind from notice_failures order by id desc limit 1")" "cancelled|notify_booking_player/booking_cancelled"

echo "== privacy and access"
has "A1 a player cannot read the queue" "$(as $P1 "select count(*) from notice_outbox")" "permission denied"
has "A2 a player cannot run the retry" "$(as $P1 "select * from deliver_pending_notices(10)")" "permission denied"
has "A3 a visitor cannot run the retry" "$($PSQL -d $T -X -q -At -c "set role anon" -c "select * from deliver_pending_notices(10)" 2>&1)" "permission denied"
has "A4 a player cannot call the internal steps" "$(as $P1 "select put_booking_notice('$P2', 'booking_cancelled', null, null, 'fake')")" "permission denied"
expect "A5 a player's count is their own" "$(as $P2 "select unread_notice_count()")" "$(q "select count(*) from notifications where profile_id = '$P2' and read_at is null")"

echo "== undo"
B=$(book $P1 $TEN1 19 10:00 11:00); queued_cancel $B
has "Z1 the undo is refused while a notice is waiting" "$($PSQL -d $T -X -q -v ON_ERROR_STOP=1 -1 -f $DOWN 2>&1)" "refused: 1 booking notice"
deliver >/dev/null
expect "Z2 once delivered, the undo applies and the 0115 trigger is back" "$($PSQL -d $T -X -q -v ON_ERROR_STOP=1 -1 -f $DOWN >/dev/null 2>&1; echo $?)|$(q "select to_regclass('public.notice_outbox') is null")|$(q "select count(*) from pg_proc where proname = 'notify_booking_player' and prosrc like '%nowait%' and prosrc not like '%notice_outbox%'")" "0|t|1"

[ $status -eq 0 ] && echo "PASSED $n of $n" || echo "FAILED (see above)"
exit $status
