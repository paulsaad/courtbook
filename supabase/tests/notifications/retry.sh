#!/usr/bin/env bash
# 0119 notice delivery retry (docs/notifications/CONTRACT.md, "Delivery and retry"): a booking notice that cannot be written
# at the moment of the booking change is queued and delivered later, exactly once, from the booking's current state.
# On a scratch copy of courtbook_test (which run.sh builds with 0119). LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/notifications/retry.sh
#   WITHOUT_DRAFT=1 ...   negative control: 0119 undone first (supabase/rollback/0119_down.sql); the queue checks must fail
#   CONTROL=<file> ...    negative control: an earlier 0119 over this one (see below)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_notice_retry; DOWN=supabase/rollback/0119_down.sql
$PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T template courtbook_test" >/dev/null 2>&1 \
  || { echo "could not make the scratch copy (run run.sh first)"; exit 2; }
trap '$PSQL -q -d postgres -c "drop database if exists courtbook_notice_retry" >/dev/null 2>&1' EXIT
$PSQL -q -d $T -X -At -c "select to_regclass('public.notice_outbox')" | grep -q notice_outbox || { echo "0119 is not in courtbook_test (run run.sh on this branch)"; exit 2; }
$PSQL -q -d $T -X -c "delete from notice_outbox" >/dev/null   # run.sh's own races may have queued some
[ -z "${WITHOUT_DRAFT:-}" ] || $PSQL -q -d $T -X -v ON_ERROR_STOP=1 -1 -f $DOWN >/dev/null 2>&1 || { echo "the undo does not apply"; exit 2; }
# CONTROL=<file>: an earlier 0119 applied over this one (e.g. git show 314c574e:supabase/migrations/0119_notice_delivery_retry.sql,
# the version ChatGPT reviewed on 5 Dec); the escalation, game-notice and lock checks must then fail
[ -z "${CONTROL:-}" ] || { $PSQL -q -d $T -X -c "drop function if exists deliver_pending_notices(int, uuid)" >/dev/null; $PSQL -q -d $T -X -v ON_ERROR_STOP=1 -f "$CONTROL" >/dev/null 2>&1; } || { echo "the control does not apply"; exit 2; }

P1=11111111-1111-1111-1111-111111111111; P2=22222222-2222-2222-2222-222222222222; P3=55555555-5555-4555-8555-555555555555
STAFF=66666666-cccc-4ccc-8ccc-666666666666; ADMIN=33333333-3333-3333-3333-333333333333
q()  { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
CLUB=$(q "select id from clubs where slug = 'batroun'")
TEN1=$(q "select id from courts where club_id = '$CLUB' and name = 'Tennis 1'"); TEN2=$(q "select id from courts where club_id = '$CLUB' and name = 'Tennis 2'")
for v in "$CLUB" "$TEN1" "$TEN2"; do echo "$v" | grep -qE '^[0-9a-f-]{36}$' || { echo "fixture lookup failed: [$CLUB] [$TEN1] [$TEN2]"; exit 2; }; done
as()  { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "set role authenticated; set request.jwt.claim.sub = '$1'" -c "$2" 2>&1; }
# 0149 (0.9.0, internal helper grants): unread_conversation_count is the server's; players read the number through
# unread_notice_counts (website src/lib/noticeCounts.ts, app mobile/lib/conversations.ts). At that stage the reference
# count is taken as the server for the player's id, which is what unread_notice_counts runs (14 Dec, rc2 numbered CI).
H0149=$(ls supabase/migrations | grep -c "_internal_helper_grants\.sql" || true)
uc() { if [ "$H0149" != 0 ]; then $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "set role service_role; set request.jwt.claim.sub = '$1'" -c "select unread_conversation_count()" 2>&1; else as "$1" "select unread_conversation_count()"; fi; }
svc() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "set role service_role; set request.jwt.claim.sub = ''" -c "$1" 2>&1; }
at() { echo "(date_trunc('day', now() at time zone 'Asia/Beirut') + interval '$1 days' + time '$2') at time zone 'Asia/Beirut'"; }
book() { as "$1" "select (t_book_at_desk('$2', $(at "$3" "$4"), $(at "$3" "$5"), gen_random_uuid())).booking_id" | tail -1; }
# another transaction holds a profile FOR UPDATE (as hold_slot and book_at_desk do while they wait for a court)
hold() { $PSQL -d $T -X -q -c "begin" -c "select 1 from profiles where id = '$1' for update" -c "select pg_sleep(${2:-3})" -c "commit" >/dev/null 2>&1 & HOLDER=$!; sleep 0.7; }
release() { wait $HOLDER 2>/dev/null; }
# the club cancels while the player's profile is busy: the notice is queued, never waited for
queued_cancel() { hold $P1 3; t0=$(date +%s%N); r=$($PSQL -d $T -X -q -At -c "set role authenticated; set request.jwt.claim.sub = '$STAFF'; set statement_timeout = '2s'" -c "select club_cancel_booking('$1', false)" 2>&1); ms=$(( ($(date +%s%N) - t0) / 1000000 )); release; }
deliver() { svc "select delivered || '/' || superseded || '/' || dropped || '/' || retrying from deliver_pending_notices(${1:-100})"; }
stats() { svc "select escalated || '/' || unalerted || '/' || waiting from deliver_pending_notices(0)"; }   # current totals (a 0-row run)
due_now() { q "update notice_outbox set next_attempt_at = now() where status = 'pending'" >/dev/null; }
outbox() { q "select coalesce(string_agg(status, ',' order by id), '-') from notice_outbox where booking_id = '$1'"; }
# 0123: every booking of a player is also confirmed once, at commit (supabase/tests/confirmations covers that). These
# checks are about the other booking notices: without a kind, a count leaves the confirmation out (NC).
Q123=$(q "select to_regclass('public.booking_confirmations') is not null")
NC=$([ "$Q123" = t ] && echo " and kind <> 'booking_confirmed'")
notices() { q "select count(*) from notifications where booking_id = '$1'${2:+ and kind = '$2'}$([ -z "${2:-}" ] && echo "$NC")"; }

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
expect "D4 a queued booking event holds no text at all (its text is built at delivery)" "$(q "select count(*) from notice_outbox where booking_id = '$B' and body is null")" "1"

echo "== automatic retry: delivered once, from the booking as it is now"
expect "R1 the retry delivers it" "$(deliver)" "1/0/0/0"
r=$(q "select kind || '|' || (actor_id = '$STAFF') || '|' || body from notifications where booking_id = '$B'$NC")
has "R1b one cancellation notice to the player, with the actor, naming the club and the time" "$r" "^booking_cancelled|true|.* cancelled your booking for .*, 10:00\.$"
expect "R1c the event is finished and its actor id cleared" "$(q "select status || '/' || coalesce(actor_id::text, 'null') || '/' || attempts from notice_outbox where booking_id = '$B'")" "delivered/null/1"
expect "R2 running it again delivers nothing more (idempotent)" "$(deliver)|$(notices $B)" "0/0/0/0|1"

echo "== a row still busy at retry time is retried later, with backoff"
B=$(book $P1 $TEN1 4 10:00 11:00); queued_cancel $B
hold $P1 3; r=$(deliver); release
expect "R3 busy again: not delivered, one retry scheduled" "$r|$(notices $B)" "0/0/0/1|0"
expect "R3b the attempt is counted and the next one is later" "$(q "select attempts || '/' || (next_attempt_at > now()) from notice_outbox where booking_id = '$B'")" "1/true"
expect "R3c not due yet: the next run leaves it" "$(deliver)" "0/0/0/0"
due_now; expect "R3d once due, delivered" "$(deliver)|$(notices $B)" "1/0/0/0|1"

echo "== the player's own count delivers their waiting notices first (the bell is current when they look)"
B=$(book $P1 $TEN1 5 10:00 11:00); queued_cancel $B
before=$(q "select count(*) from notifications where profile_id = '$P1' and read_at is null")
expect "U1 another player's count does not deliver mine" "$(as $P2 "select unread_notice_count()" >/dev/null; outbox $B)" "pending"
expect "U2 my count includes it, and it is delivered" "$(as $P1 "select unread_notice_count()")|$(outbox $B)" "$((before + 1))|delivered"

echo "== concurrent retries never deliver twice"
for i in 1 2 3 4 5 6 7 8 9 10 11 12; do b=$(book $P1 $TEN2 $((6 + i / 4)) $(printf '%02d:00' $((8 + (i % 4) * 2))) $(printf '%02d:00' $((9 + (i % 4) * 2)))); echo "$b"; done > /tmp/retry_bookings.txt
grep -cE '^[0-9a-f-]{36}$' /tmp/retry_bookings.txt | grep -qx 12 || { echo "could not book 12: $(head -3 /tmp/retry_bookings.txt)"; exit 2; }
hold $P1 4
while read -r b; do $PSQL -d $T -X -q -At -c "set role authenticated; set request.jwt.claim.sub = '$STAFF'" -c "select club_cancel_booking('$b', false)" >/dev/null 2>&1; done < /tmp/retry_bookings.txt
release
expect "C0 twelve club cancellations while the row was busy: twelve queued" "$(q "select count(*) from notice_outbox where status = 'pending'")" "12"
for w in 1 2 3 4; do svc "select delivered from deliver_pending_notices(5)" > /tmp/retry_w$w.txt 2>&1 & done; wait
sum=$(cat /tmp/retry_w[1-4].txt | awk '{s += $1} END {print s + 0}')
for _ in 1 2 3 4 5 6 7 8 9 10; do [ "$(q "select count(*) from notice_outbox where status = 'pending'")" = 0 ] && break; d=$(deliver | cut -d/ -f1); case "$d" in ''|*[!0-9]*) break;; esac; sum=$((sum + d)); done
expect "C1 four workers at once, then until empty: twelve delivered in total" "$sum" "12"
expect "C2 exactly one notice per booking (no duplicate)" "$(q "select count(*) || '/' || count(distinct booking_id) from notifications where booking_id in ($(sed "s/.*/'&'/" /tmp/retry_bookings.txt | paste -sd,))$NC")" "12/12"

echo "== superseded events: the player is told the latest state only"
B=$(book $P1 $TEN1 9 10:00 11:00)
hold $P1 3
as $STAFF "select move_booking_priced('$B', '$TEN1', $(at 9 12:00), $(at 9 13:00), quote_price('$TEN1', $(at 9 12:00), $(at 9 13:00)), '$TEN1', $(at 9 10:00), $(at 9 11:00))" >/dev/null
release
as $STAFF "select club_cancel_booking('$B', false)" >/dev/null   # written at once: the row is free now
expect "S1 a queued change, then a cancellation written at once" "$(outbox $B)|$(notices $B)" "pending|1"
due_now; expect "S1b the change is superseded, not delivered after the cancellation" "$(deliver)|$(notices $B)|$(notices $B booking_changed)" "0/1/0/0|1|0"
B=$(book $P1 $TEN1 10 10:00 11:00)
hold $P1 4
as $STAFF "select move_booking_priced('$B', '$TEN1', $(at 10 12:00), $(at 10 13:00), quote_price('$TEN1', $(at 10 12:00), $(at 10 13:00)), '$TEN1', $(at 10 10:00), $(at 10 11:00))" >/dev/null
as $STAFF "select club_cancel_booking('$B', false)" >/dev/null
release
expect "S2 two queued events for one booking (changed, then cancelled)" "$(outbox $B)" "pending,pending"
expect "S2b the older is superseded, the newer delivered: one cancellation notice" "$(deliver)|$(notices $B)|$(notices $B booking_cancelled)" "1/1/0/0|1|1"
B=$(book $P1 $TEN1 11 10:00 11:00)
q "update bookings set status = 'pending' where id = '$B'" >/dev/null
# 0123: make it a hold that was never confirmed (no ledger row, no confirmation yet), as a real hold is
[ "$Q123" = t ] && q "delete from booking_confirmations where booking_id = '$B'; delete from notifications where booking_id = '$B'" >/dev/null
hold $P1 3; svc "update bookings set status = 'confirmed' where id = '$B'" >/dev/null; release
as $P1 "select cancel_booking('$B', false)" >/dev/null   # the player's own cancellation: no notice of its own
expect "S3 a queued confirmation whose booking the player has since cancelled is superseded" "$(deliver)|$(q "select count(*) from notifications where booking_id = '$B'")" "0/1/0/0|0"

echo "== deleted or closing accounts, reassigned bookings, game bookings"
B=$(book $P1 $TEN1 12 10:00 11:00); queued_cancel $B
q "insert into account_deletions (subject_id, requested_via) values ('$P1', 'web')" >/dev/null
expect "X1 the player's account is closing: dropped at once (0121's closing trigger), no notice" "$(deliver)|$(notices $B)|$(outbox $B)" "0/0/0/0|0|dropped"
q "delete from account_deletions where subject_id = '$P1'" >/dev/null
B=$(book $P1 $TEN1 13 10:00 11:00); queued_cancel $B
q "update notice_outbox set profile_id = gen_random_uuid() where booking_id = '$B'" >/dev/null   # an account that no longer exists
expect "X2 an account that no longer exists (or a booking now someone else's): dropped" "$(deliver)|$(notices $B)" "0/0/1/0|0"
B=$(book $P1 $TEN1 14 10:00 11:00)
hold $P1 3
as $STAFF "select move_booking_priced('$B', '$TEN1', $(at 14 12:00), $(at 14 13:00), quote_price('$TEN1', $(at 14 12:00), $(at 14 13:00)), '$TEN1', $(at 14 10:00), $(at 14 11:00))" >/dev/null
release
M=$(as $P1 "select post_match('$CLUB', 'tennis', $(at 14 12:00), $(at 14 13:00), 1, 10, 2, null, '$B', 'open', gen_random_uuid())" | tail -1)
expect "X3 a queued change, then the player opens the booking to a game" "$(outbox $B)|$(q "select count(*) from matches where booking_id = '$B' and status <> 'cancelled'")" "pending|1"
expect "X3b dropped at delivery: the game's own notices cover a game's booking" "$(deliver)|$(notices $B)" "0/0/1/0|0"
q "update matches set status = 'cancelled' where booking_id = '$B'" >/dev/null

echo "== the platform-fault cancellation keeps only its own notice, also when the generic one was queued (mandatory)"
B=$(book $P1 $TEN1 15 10:00 11:00)
hold $P1 3; t0=$(date +%s%N); r=$(as $ADMIN "set statement_timeout = '2s'; select admin_platform_fault('$B', 'test')"); ms=$(( ($(date +%s%N) - t0) / 1000000 )); release
expect "PF0 the platform-fault cancellation runs, without waiting for the player's busy row" "$(echo "$r" | grep -c ERROR)|$([ $ms -lt 1500 ] && echo fast || echo "waited ${ms}ms: $r")" "0|fast"
expect "PF the queued generic cancellation is superseded in the same transaction; the platform notice is queued, not lost" "$(q "select string_agg(source || ':' || kind || ':' || status, ',' order by id) from notice_outbox where booking_id = '$B' or (source = 'notice' and kind = 'booking_cancelled_platform' and status = 'pending')")" "booking:booking_cancelled:superseded,notice:booking_cancelled_platform:pending"
expect "PF2 delivered: only the platform notice, once; no generic cancellation" "$(deliver)|$(q "select count(*) from notifications where profile_id = '$P1' and kind = 'booking_cancelled_platform' and created_at > now() - interval '1 minute'")|$(notices $B booking_cancelled)" "1/0/0/0|1|0"

echo "== a notice that keeps failing is never given up: escalated after 10 attempts, admins told, still retried (findings 1 and 2)"
B=$(book $P1 $TEN1 16 10:00 11:00); B2=$(book $P1 $TEN2 16 10:00 11:00); queued_cancel $B
q "update clubs set timezone = 'Not/A_Zone' where id = '$CLUB'" >/dev/null
q "update notice_outbox set attempts = 8 where booking_id = '$B'" >/dev/null
expect "E1 attempt 9 fails: retrying, not escalated" "$(deliver)|$(q "select coalesce(escalated_at::text, 'no') from notice_outbox where booking_id = '$B'")" "0/0/0/1|no"
due_now; expect "E2 attempt 10 fails: escalated but STILL pending" "$(deliver)|$(q "select status || '/' || attempts || '/' || last_sqlstate || '/' || (escalated_at is not null) from notice_outbox where booking_id = '$B'")" "0/0/0/1|pending/10/22023/true"
expect "E3 each admin gets one in-app notice; the row is marked alerted" "$(q "select count(*) from notifications where profile_id = '$ADMIN' and kind = 'notice_delivery_failed'")|$(q "select alerted_at is not null from notice_outbox where booking_id = '$B'")" "1|t"
expect "E4 the worker's totals report it on every run (Sentry), whatever path escalated it" "$(stats)" "1/0/1"
due_now; expect "E5 still retried after escalation (hourly)" "$(deliver)|$(q "select attempts || '/' || (next_attempt_at > now() + interval '50 minutes') from notice_outbox where booking_id = '$B'")" "0/0/0/1|11/true"
q "update clubs set timezone = 'Asia/Beirut' where id = '$CLUB'" >/dev/null
due_now; expect "E6 once the cause is gone, the next attempt delivers it: recovered automatically" "$(deliver)|$(notices $B booking_cancelled)|$(outbox $B)" "1/0/0/0|1|delivered"
echo "-- the tenth failure reached through the PLAYER's own count (finding 2)"
q "update notifications set read_at = now() where profile_id = '$ADMIN' and kind = 'notice_delivery_failed'" >/dev/null
queued_cancel $B2; q "update notice_outbox set attempts = 9 where booking_id = '$B2'" >/dev/null
q "update clubs set timezone = 'Not/A_Zone' where id = '$CLUB'" >/dev/null
as $P1 "select unread_notice_count()" >/dev/null
expect "E7 escalated by the player's count: admins told just the same" "$(q "select (escalated_at is not null) || '/' || (alerted_at is not null) from notice_outbox where booking_id = '$B2'")|$(q "select count(*) from notifications where profile_id = '$ADMIN' and kind = 'notice_delivery_failed' and read_at is null")" "true/true|1"
expect "E8 and the scheduled worker reports it (Sentry), although it made no attempt itself" "$(stats)" "1/0/1"
expect "E9 the health check STOPs while it is escalated, at any age (H4)" "$(q "update notice_outbox set escalated_at = now() - interval '60 days', created_at = now() - interval '60 days' where booking_id = '$B2'" >/dev/null; $PSQL -d $T -X -At -F'|' -f supabase/live/notices_health.sql 2>&1 | grep '^H4' | cut -d'|' -f3)" "STOP"
expect "E10 retention never deletes a pending (escalated) notice, even 60 days old" "$(deliver >/dev/null; outbox $B2)" "pending"
has "E11 the undo refuses while it is pending" "$($PSQL -d $T -X -q -v ON_ERROR_STOP=1 -1 -f $DOWN 2>&1)" "refused: 1 booking notice"
echo "-- an admin alert that cannot be written now is written later (no admin notice lost)"
q "insert into notice_outbox (profile_id, booking_id, kind, attempts, escalated_at, last_sqlstate) select player_id, id, 'booking_changed', 10, now(), '55P03' from bookings where id = '$B2'" >/dev/null
q "update notifications set read_at = now() where profile_id = '$ADMIN' and kind = 'notice_delivery_failed'" >/dev/null
hold $ADMIN 3; svc "select 1 from deliver_pending_notices(0)" >/dev/null; release
expect "E12 the admin's row was busy: the alert is still owed (H6)" "$(q "select count(*) from notice_outbox where status = 'pending' and escalated_at is not null and alerted_at is null")|$($PSQL -d $T -X -At -F'|' -f supabase/live/notices_health.sql 2>&1 | grep '^H6' | cut -d'|' -f3)" "1|STOP"
svc "select 1 from deliver_pending_notices(0)" >/dev/null
expect "E13 written on the next run" "$(stats | cut -d/ -f2)|$(q "select count(*) from notifications where profile_id = '$ADMIN' and kind = 'notice_delivery_failed' and read_at is null")" "0|1"

echo "-- two workers escalate at the same moment, each holding its own row: neither waits (review of #285, finding 1)"
# gates: an exclusive advisory lock held by a named session; the workers wait on the SHARED lock, so one release frees both
gate_close() { $PSQL -d $T -X -q -c "set application_name = 'gate_$1'" -c "select pg_advisory_lock(hashtext('$1'))" -c "select pg_sleep(600)" >/dev/null 2>&1 &
  for _ in $(seq 1 200); do [ "$(q "select count(*) from pg_locks l join pg_stat_activity a on a.pid = l.pid where a.application_name = 'gate_$1' and l.locktype = 'advisory' and l.granted")" = 1 ] && return 0; sleep 0.05; done; echo "gate $1 did not close"; exit 2; }
gate_open() { q "select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'gate_$1'" >/dev/null; }
wait_blocked() { for _ in $(seq 1 200); do [ "$(q "select count(*) from pg_stat_activity where application_name = '$1' and wait_event_type = 'Lock'")" = 1 ] && return 0; sleep 0.05; done; echo "session $1 never blocked"; exit 2; }
wait_gone() { for _ in $(seq 1 400); do [ "$(q "select count(*) from pg_stat_activity where application_name = '$1'")" = 0 ] && return 0; sleep 0.05; done; echo "session $1 never finished"; exit 2; }
# a worker: holds row $2 (as deliver_pending_notices does mid-loop), waits at gate ea, runs the alert with a 1 s lock limit,
# then keeps its transaction (and its row) open at gate ea2 until both workers have run it
worker() { $PSQL -d $T -X -q -At -c "set application_name = '$1'; set role service_role; set lock_timeout = '1s'" -c "begin" \
  -c "select 1 from notice_outbox where id = $2 for update" -c "select pg_advisory_lock_shared(hashtext('ea'))" \
  -c "select 'alert=' || notice_alert_admins()" -c "select pg_advisory_lock_shared(hashtext('ea2'))" -c "commit" > /tmp/retry_ea_$1.txt 2>&1 & }
q "update notifications set read_at = now() where profile_id = '$ADMIN' and kind = 'notice_delivery_failed'" >/dev/null
q "delete from notice_outbox where status = 'pending' and booking_id = '$B2' and alerted_at is null" >/dev/null
R1=$(q "insert into notice_outbox (profile_id, booking_id, kind, attempts, escalated_at, last_sqlstate) select player_id, id, 'booking_changed', 10, now(), '55P03' from bookings where id = '$B' returning id")
R2=$(q "insert into notice_outbox (profile_id, booking_id, kind, attempts, escalated_at, last_sqlstate) select player_id, id, 'booking_changed', 10, now(), '55P03' from bookings where id = '$B2' returning id")
rm -f /tmp/retry_ea_wa.txt /tmp/retry_ea_wb.txt; gate_close ea; gate_close ea2
worker wa "$R1"; worker wb "$R2"; wait_blocked wa; wait_blocked wb
gate_open ea                                   # both run the alert now, each still holding its own row
for w in wa wb; do for _ in $(seq 1 200); do grep -q 'alert=\|ERROR' /tmp/retry_ea_$w.txt && break; sleep 0.05; done; done
EA=$(cat /tmp/retry_ea_wa.txt /tmp/retry_ea_wb.txt)
gate_open ea2; wait_gone wa; wait_gone wb
expect "EA1 neither worker waited or failed (no lock timeout, no deadlock)" "$(echo "$EA" | grep -c 'ERROR')|$(echo "$EA" | grep -o 'alert=[0-9]*' | sort | tr '\n' ' ')" "0|alert=0 alert=1 "
expect "EA2 one admin notice, not two; the other worker's row is owed, not lost (H6)" "$(q "select count(*) from notifications where profile_id = '$ADMIN' and kind = 'notice_delivery_failed' and read_at is null")|$(q "select count(*) from notice_outbox where id in ($R1, $R2) and alerted_at is null")" "1|1"
svc "select 1 from deliver_pending_notices(0)" >/dev/null
expect "EA3 the next run marks it, still without a second admin notice" "$(q "select count(*) from notice_outbox where id in ($R1, $R2) and alerted_at is null")|$(q "select count(*) from notifications where profile_id = '$ADMIN' and kind = 'notice_delivery_failed' and read_at is null")" "0|1"
q "delete from notice_outbox where id in ($R1, $R2)" >/dev/null

echo "== recovery by an admin: list, retry now, resolve (protected, idempotent)"
has "V1 a player cannot list escalated notices" "$(as $P1 "select count(*) from escalated_notices()")" "forbidden"
r=$(as $ADMIN "select kind || '|' || coalesce(club, '-') || '|' || attempts from escalated_notices() order by id")
has "V2 the admin sees kind, club and attempts (no player details)" "$r" "booking_cancelled|Batroun"
expect "V2b the list holds no profile id or text" "$(q "select count(*) from information_schema.routines r join information_schema.parameters p on p.specific_name = r.specific_name where r.routine_name = 'escalated_notices' and p.parameter_name in ('profile_id', 'body', 'actor_id')")" "0"
ID=$(q "select id from notice_outbox where booking_id = '$B2' and kind = 'booking_cancelled'")
expect "V3 retry now makes it due; a second call changes nothing (idempotent)" "$(as $ADMIN "select retry_notice_now($ID)")|$(as $ADMIN "select retry_notice_now($ID)")" "1|0"
has "V4 a player cannot retry or resolve" "$(as $P1 "select retry_notice_now($ID)" | tr '\n' ' ')$(as $P1 "select resolve_notice($ID, 'not_needed')" | tr '\n' ' ')" "forbidden.*forbidden"
has "V5 a reason is required" "$(as $ADMIN "select resolve_notice($ID, 'because')")" "bad_reason"
expect "V6 the admin resolves it once; again changes nothing" "$(as $ADMIN "select resolve_notice($ID, 'club_told_player')")|$(as $ADMIN "select resolve_notice($ID, 'club_told_player')")|$(q "select status || '/' || resolution || '/' || (resolved_by = '$ADMIN') from notice_outbox where id = $ID")" "t|f|resolved/club_told_player/true"
NID=$(q "select id from notice_outbox where status = 'pending' and escalated_at is null limit 1")
if [ -z "$NID" ]; then B4=$(q "update clubs set timezone = 'Asia/Beirut' where id = '$CLUB'"; book $P1 $TEN1 20 10:00 11:00); queued_cancel $B4; NID=$(q "select id from notice_outbox where booking_id = '$B4'"); fi
has "V7 a notice still being retried normally cannot be resolved by hand" "$(as $ADMIN "select resolve_notice($NID, 'not_needed')")" "not_escalated"
q "update clubs set timezone = 'Asia/Beirut' where id = '$CLUB'" >/dev/null
while [ "$(q "select count(*) from notice_outbox where status = 'pending'")" != 0 ]; do due_now; deliver >/dev/null; c=$((${c:-0} + 1)); [ $c -gt 5 ] && break; done
B=$(book $P1 $TEN1 17 10:00 11:00); queued_cancel $B; q "update notice_outbox set created_at = now() - interval '40 minutes' where booking_id = '$B'" >/dev/null
has "F6 a notice waiting more than 30 minutes: health STOP (H3)" "$($PSQL -d $T -X -At -F'|' -f supabase/live/notices_health.sql 2>&1)" "H3.*over 30 min: 1|STOP"
deliver >/dev/null

echo "== the complete notice path never waits (finding 3): read-state changes, game notices, account closing, concurrency"
holdsql() { $PSQL -d $T -X -q -c "begin" -c "$1" -c "select pg_sleep(${2:-3})" -c "commit" >/dev/null 2>&1 & HOLDER=$!; sleep 0.7; }
timed() { t0=$(date +%s%N); r=$($PSQL -d $T -X -q -At -c "set role authenticated; set request.jwt.claim.sub = '$1'; set statement_timeout = '2s'" -c "$2" 2>&1); ms=$(( ($(date +%s%N) - t0) / 1000000 )); }
B=$(book $P1 $TEN1 21 10:00 11:00)
as $STAFF "select move_booking_priced('$B', '$TEN1', $(at 21 12:00), $(at 21 13:00), quote_price('$TEN1', $(at 21 12:00), $(at 21 13:00)), '$TEN1', $(at 21 10:00), $(at 21 11:00))" >/dev/null
expect "K0 a club move writes one unread notice" "$(notices $B booking_changed)" "1"
holdsql "select 1 from notifications where booking_id = '$B' for update"   # a device marking it read, mid-transaction
timed $STAFF "select move_booking_priced('$B', '$TEN1', $(at 21 14:00), $(at 21 15:00), quote_price('$TEN1', $(at 21 14:00), $(at 21 15:00)), '$TEN1', $(at 21 12:00), $(at 21 13:00))"
expect "K1 moved again while that notice row is held: the move does not wait, and the refresh is queued" "$([ $ms -lt 1500 ] && echo fast || echo "waited ${ms}ms: $r")|$(q "select to_char(start_at at time zone 'Asia/Beirut', 'HH24:MI') from bookings where id = '$B'")|$(outbox $B)" "fast|14:00|pending"
t0=$(date +%s%N); r=$(deliver); ms=$(( ($(date +%s%N) - t0) / 1000000 ))
expect "K2 the worker meanwhile does not wait either: retry later" "$r|$([ $ms -lt 1500 ] && echo fast || echo slow)" "0/0/0/1|fast"
release; due_now
expect "K3 then delivered: still ONE unread notice, now showing 14:00" "$(deliver)|$(notices $B booking_changed)|$(q "select body like '%14:00.' from notifications where booking_id = '$B'$NC")" "1/0/0/0|1|t"
echo "-- game notices while the club cancels a game's booking (sync_match_with_booking)"
B=$(book $P1 $TEN1 22 10:00 11:00)
M=$(as $P1 "select post_match('$CLUB', 'tennis', $(at 22 10:00), $(at 22 11:00), 1, 10, 2, null, '$B', 'open', gen_random_uuid())" | tail -1)
q "insert into match_players (match_id, profile_id, status) values ('$M', '$P2', 'accepted') on conflict do nothing" >/dev/null
expect "G0 a game on the booking, with another player" "$(q "select count(*) from match_players where match_id = '$M' and profile_id = '$P2'")" "1"
hold $P2 3
timed $STAFF "select club_cancel_booking('$B', false)"
release
expect "G1 the club cancels while the other player's row is busy: no wait, the cancellation stands" "$([ $ms -lt 1500 ] && echo fast || echo "waited ${ms}ms: $r")|$(q "select status from bookings where id = '$B'")" "fast|cancelled"
expect "G2 the organiser's game notice is written; the busy player's is queued, not lost" "$(q "select count(*) from notifications where match_id = '$M' and profile_id = '$P1' and kind = 'booking_unlinked'")|$(q "select status from notice_outbox where source = 'notice' and match_id = '$M' and profile_id = '$P2'")" "1|pending"
expect "G3 delivered exactly once, with its fixed text" "$(deliver)|$(deliver)|$(q "select count(*) || '/' || bool_and(body like 'The court booking for this match was cancelled%') from notifications where match_id = '$M' and profile_id = '$P2' and kind = 'booking_unlinked'")" "1/0/0/0|0/0/0/0|1/true"
expect "G4 a delivered game notice keeps no text in the queue" "$(q "select count(*) from notice_outbox where match_id = '$M' and body is not null")" "0"
echo "-- account closing holds the player's notices"
B=$(book $P1 $TEN1 23 10:00 11:00)
holdsql "update notifications set body = body where profile_id = '$P1' and booking_id is not null"   # as the closing pipeline rewrites them
timed $STAFF "select move_booking_priced('$B', '$TEN1', $(at 23 12:00), $(at 23 13:00), quote_price('$TEN1', $(at 23 12:00), $(at 23 13:00)), '$TEN1', $(at 23 10:00), $(at 23 11:00))"
release
expect "A0 a club move while the player's notices are being rewritten: no wait" "$([ $ms -lt 1500 ] && echo fast || echo "waited ${ms}ms: $r")|$(q "select to_char(start_at at time zone 'Asia/Beirut', 'HH24:MI') from bookings where id = '$B'")" "fast|12:00"
expect "A1 and its notice is written or queued, never lost" "$(q "select (select count(*) from notifications where booking_id = '$B'$NC) + (select count(*) from notice_outbox where booking_id = '$B' and status = 'pending' and kind <> 'booking_confirmed')")" "1"
deliver >/dev/null
echo "-- everything at once: club changes, devices marking read, players booking, four retry workers"
# (devices mark through mark_notices_read_v, the only path since 0124 revoked the direct read_at update)
for i in 1 2 3 4 5 6 7 8; do echo "$(book $P1 $TEN2 $((24 + i / 5)) $(printf '%02d:00' $((8 + (i % 5) * 2))) $(printf '%02d:00' $((9 + (i % 5) * 2))))"; done > /tmp/retry_k.txt
grep -cE '^[0-9a-f-]{36}$' /tmp/retry_k.txt | grep -qx 8 || { echo "could not book 8: $(head -2 /tmp/retry_k.txt)"; exit 2; }
( for b in $(cat /tmp/retry_k.txt); do $PSQL -d $T -X -q -At -c "set role authenticated; set request.jwt.claim.sub = '$STAFF'" -c "select club_cancel_booking('$b', false)" 2>&1; done ) > /tmp/k_staff.log &
( for j in $(seq 1 25); do $PSQL -d $T -X -q -At -c "set role authenticated; set request.jwt.claim.sub = '$P1'" -c "select mark_notices_read_v(coalesce((select jsonb_agg(jsonb_build_object('id', id, 'rev', rev)) from notifications where profile_id = auth.uid() and read_at is null), '[]'))" -c "select unread_notice_count()" 2>&1; done ) > /tmp/k_read.log &
( for j in $(seq 1 15); do $PSQL -d $T -X -q -c "begin" -c "select 1 from profiles where id = '$P1' for update" -c "select pg_sleep(0.05)" -c "commit" 2>&1; done ) > /tmp/k_hold.log &
for w in 1 2 3 4; do ( for j in $(seq 1 15); do svc "select delivered from deliver_pending_notices(5)" 2>&1; done ) > /tmp/k_w$w.log & done
wait
expect "K4 no deadlock and no error anywhere" "$(cat /tmp/k_*.log | grep -ciE 'deadlock|ERROR')" "0"
expect "K5 every cancellation stands" "$(q "select count(*) from bookings where id in ($(sed "s/.*/'&'/" /tmp/retry_k.txt | paste -sd,)) and status = 'cancelled'")" "8"
for _ in 1 2 3 4 5; do due_now; deliver >/dev/null; done
expect "K6 afterwards: nothing waiting, exactly one cancellation notice per booking" "$(q "select count(*) from notice_outbox where status = 'pending'")|$(q "select count(*) || '/' || count(distinct booking_id) from notifications where kind = 'booking_cancelled' and booking_id in ($(sed "s/.*/'&'/" /tmp/retry_k.txt | paste -sd,))")" "0|8/8"

echo "== the two indicators: Bell (every notice except chat messages) and Messages"
q "update notifications set read_at = now() where profile_id = '$P1'" >/dev/null
q "insert into notifications (profile_id, kind, body) values ('$P1', 'booking_changed', 'x'), ('$P1', 'join_request', 'y'), ('$P1', 'match_message', 'z')" >/dev/null
expect "I1 the Bell excludes chat notices; Messages counts unread conversations (0121); the legacy total is unchanged" "$(as $P1 "select notices from unread_notice_counts()")|$( [ "$(as $P1 "select messages from unread_notice_counts()")" = "$(uc $P1)" ] && echo t || echo f )|$(as $P1 "select unread_notice_count()")" "2|t|3"
MM=$(q "select id from matches limit 1")
q "update notifications set read_at = null, match_id = '$MM' where profile_id = '$P1' and kind in ('join_request', 'match_message')" >/dev/null
expect "I3 the legacy chat-notice call clears that game's chat notices only; the Bell keeps the game's other notice" "$(as $P1 "select mark_messages_read('$MM')")|$(as $P1 "select notices from unread_notice_counts()")" "1|2"
expect "I4 another player's call marks none of mine" "$(q "update notifications set read_at = null where profile_id = '$P1' and kind = 'match_message'" >/dev/null; as $P2 "select mark_messages_read('$MM')")|$(q "select count(*) from notifications where profile_id = '$P1' and kind = 'match_message' and read_at is null")" "0|1"
has "I2 visitors cannot call it" "$($PSQL -d $T -X -q -At -c "set role anon" -c "select * from unread_notice_counts()" 2>&1)" "permission denied"

echo "== interrupted runs, worker downtime, failing admin alerts (overnight review 3.3)"
B=$(book $P1 $TEN1 25 10:00 11:00); queued_cancel $B
r=$(svc "set statement_timeout = 1; select delivered from deliver_pending_notices(100)")
has "W1 a run cut off mid-way (timeout) fails as a whole" "$r" "canceling statement due to statement timeout"
expect "W1b nothing half-done: the notice is still pending, no attempt counted, nothing written" "$(q "select status || '/' || attempts from notice_outbox where booking_id = '$B'")|$(notices $B)" "pending/0|0"
expect "W1c the next run delivers it once" "$(deliver)|$(notices $B)" "1/0/0/0|1"
B=$(book $P1 $TEN1 26 10:00 11:00); queued_cancel $B
q "update notice_outbox set created_at = now() - interval '2 days', next_attempt_at = now() - interval '2 days' where booking_id = '$B'" >/dev/null
expect "W2 after two days of worker downtime: delivered on the first run back, never escalated for the wait itself" "$(deliver)|$(q "select status || '/' || (escalated_at is null) from notice_outbox where booking_id = '$B'")" "1/0/0/0|delivered/true"
q "insert into notice_outbox (source, profile_id, kind, match_id, body, attempts, escalated_at) values ('notice', '$P2', 'player_joined', null, 'x', 10, now())" >/dev/null
q "update notifications set read_at = now() where kind = 'notice_delivery_failed'" >/dev/null
q "alter table notifications add constraint test_block_alert check (kind <> 'notice_delivery_failed') not valid" >/dev/null
before=$(q "select count(*) from notice_outbox")
for _ in 1 2 3; do svc "select 1 from deliver_pending_notices(0)" >/dev/null; done
expect "W3 an admin alert that keeps failing creates no queued notice (no loop) and stays owed" "$(q "select count(*) from notice_outbox")|$(stats | cut -d/ -f2)" "$before|1"
expect "W3b nothing is recorded as a lost notice (the alert is only owed; health H6 shows it)" "$(q "select count(*) from notice_failures where source = 'notice_alert_admins' and at > now() - interval '1 minute'")" "0"
q "alter table notifications drop constraint test_block_alert" >/dev/null
svc "select 1 from deliver_pending_notices(0)" >/dev/null
expect "W3c once alerts can be written again, the alert goes out" "$(stats | cut -d/ -f2)" "0"
q "update notice_outbox set status = 'resolved', resolution = 'other', done_at = now() where source = 'notice' and profile_id = '$P2' and kind = 'player_joined' and status = 'pending'" >/dev/null

echo "== queued game events: delivered as they happened, unless a later state made them misleading (0121)"
GM=$(q "select id from matches where status <> 'cancelled' and organizer_id is not null limit 1"); ORG=$(q "select organizer_id from matches where id = '$GM'")
q "delete from match_players where match_id = '$GM' and profile_id = '$P3'" >/dev/null
q "insert into match_players (match_id, profile_id, status) values ('$GM', '$P3', 'pending')" >/dev/null
q "insert into notice_outbox (source, profile_id, kind, match_id, actor_id, body) values ('notice', '$ORG', 'join_request', '$GM', '$P3', 'A player asked to join'), ('notice', '$P3', 'match_full_waiting', '$GM', null, 'waiting')" >/dev/null
expect "EV1 a join request still pending, and a waiting-list notice to someone still waiting: delivered" "$(deliver)" "2/0/0/0"
q "insert into notice_outbox (source, profile_id, kind, match_id, actor_id, body) values ('notice', '$ORG', 'join_request', '$GM', '$P3', 'A player asked to join'), ('notice', '$P3', 'match_full_waiting', '$GM', null, 'waiting'), ('notice', '$P3', 'join_declined', '$GM', '$ORG', 'declined')" >/dev/null
q "update match_players set status = 'declined' where match_id = '$GM' and profile_id = '$P3'" >/dev/null
expect "EV2 after the request was decided: the request and the waiting notice are superseded; the decision itself is delivered" "$(deliver)" "1/2/0/0"
q "delete from match_players where match_id = '$GM' and profile_id = '$P3'" >/dev/null

echo "== privilege audit of every 0119/0121 function (overnight review 3.4)"
FUNCS="'put_notice','put_booking_notice','booking_notice_text','notify','notify_waiting','sync_match_with_booking','notify_booking_player','platform_fault_notice_only','notice_outbox_try','notice_alert_admins','deliver_pending_notices','escalated_notices','retry_notice_now','resolve_notice','deliver_my_notices','unread_notice_count','unread_notice_counts','mark_messages_read','assign_message_seq','conversation_access','conversation_since','conversation_unread','unread_conversation_count','my_conversations','conversation_messages','mark_conversation_read','mark_notices_read_v','notice_outbox_on_closing'"
expect "PV1 every one is SECURITY DEFINER with a pinned search_path" "$(q "select string_agg(proname, ',') from pg_proc where pronamespace = 'public'::regnamespace and proname in ($FUNCS) and not (prosecdef and coalesce(array_to_string(proconfig, ','), '') like '%search_path=public%')")" ""
expect "PV2 no visitor (anon) may execute any of them" "$(q "select string_agg(proname, ',') from pg_proc where pronamespace = 'public'::regnamespace and proname in ($FUNCS) and has_function_privilege('anon', oid, 'execute')")" ""
expect "PV3 signed-in players may execute only the player calls" "$(q "select string_agg(proname, ',' order by proname) from pg_proc where pronamespace = 'public'::regnamespace and proname in ($FUNCS) and has_function_privilege('authenticated', oid, 'execute')")" "conversation_messages,escalated_notices,mark_conversation_read,mark_messages_read,mark_notices_read_v,my_conversations,resolve_notice,retry_notice_now,sync_match_with_booking,$([ "$H0149" != 0 ] || echo "unread_conversation_count,")unread_notice_count,unread_notice_counts"
has "PV3b the admin calls check is_admin() themselves (a player is refused, tested V1/V4)" "$(q "select string_agg(proname, ',') from pg_proc where proname in ('escalated_notices','retry_notice_now','resolve_notice') and prosrc like '%is_admin()%'")" "escalated_notices"
has "PV3c sync_match_with_booking is a trigger function: calling it directly is refused" "$(as $P1 "select sync_match_with_booking()")" "trigger functions can only be called as triggers"
expect "PV4 no client may write the queue directly (players cannot create queued events)" "$(as $P1 "insert into notice_outbox (source, profile_id, kind, body) values ('notice', '$P2', 'x', 'y')" | grep -c "permission denied")" "1"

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
