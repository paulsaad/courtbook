#!/usr/bin/env bash
# Notification contract (docs/notifications/CONTRACT.md): every notice the app's Activity shows, who gets it, where it
# opens, how it is deduplicated, who can read or change it, and that a notice failure never undoes a booking change.
# On a scratch copy of courtbook_test (which run.sh builds with 0115). LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/notifications/contract.sh
#   WITHOUT_DRAFT=1 ...   negative control: 0115 undone first (supabase/rollback/0115_down.sql); the booking checks must fail
#   CONTROL=<file> ...    negative control: an older 0115 applied over it; the lock-order checks L1-L2 must fail
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_notify_contract; DOWN=supabase/rollback/0115_down.sql
$PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T template courtbook_test" >/dev/null 2>&1 \
  || { echo "could not make the scratch copy (run run.sh first)"; exit 2; }
trap '$PSQL -q -d postgres -c "drop database if exists courtbook_notify_contract" >/dev/null 2>&1' EXIT
$PSQL -q -d $T -X -c "select 1 from pg_proc where proname = 'notify_booking_player'" -At | grep -q 1 || { echo "0115 is not in courtbook_test (run run.sh on this branch)"; exit 2; }
[ -z "${WITHOUT_DRAFT:-}" ] || $PSQL -q -d $T -X -v ON_ERROR_STOP=1 -1 -f $DOWN >/dev/null 2>&1 || { echo "the undo does not apply"; exit 2; }
# CONTROL=<file>: apply an older version of the migration over the scratch copy (e.g. 0115 before the lock-order fix:
# git show acd6fbf3:supabase/migrations/0115_booking_notices.sql > /tmp/0115_old.sql); L1 must then fail
[ -z "${CONTROL:-}" ] || $PSQL -q -d $T -X -v ON_ERROR_STOP=1 -1 -f "$CONTROL" >/dev/null 2>&1 || { echo "the control does not apply"; exit 2; }

P1=11111111-1111-1111-1111-111111111111; P2=22222222-2222-2222-2222-222222222222; P3=55555555-5555-4555-8555-555555555555
STAFF=66666666-cccc-4ccc-8ccc-666666666666; ADMIN=33333333-3333-3333-3333-333333333333


q()  { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
# the seed gives clubs and courts new ids on every build: look them up
CLUB=$(q "select id from clubs where slug = 'batroun'")
TEN1=$(q "select id from courts where club_id = '$CLUB' and name = 'Tennis 1'"); TEN2=$(q "select id from courts where club_id = '$CLUB' and name = 'Tennis 2'")
for v in "$CLUB" "$TEN1" "$TEN2"; do echo "$v" | grep -qE '^[0-9a-f-]{36}$' || { echo "fixture lookup failed: [$CLUB] [$TEN1] [$TEN2]"; exit 2; }; done
as() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "set role authenticated; set request.jwt.claim.sub = '$1'" -c "$2" 2>&1; }
svc() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "set role service_role; set request.jwt.claim.sub = ''" -c "$1" 2>&1; }
at() { echo "(date_trunc('day', now() at time zone 'Asia/Beirut') + interval '$1 days' + time '$2') at time zone 'Asia/Beirut'"; }
book() { as "$1" "select (t_book_at_desk('$2', $(at "$3" "$4"), $(at "$3" "$5"), gen_random_uuid())).booking_id" | tail -1; }
notices() { q "select count(*) from notifications where profile_id = '$1' and kind = '$2'${3:+ and $3}"; }

# Evidence of a notice that could not be written at once: before 0119 it is recorded as lost (notice_failures); with
# 0119 it is queued for delivery (notice_outbox, retry.sh covers the delivery). Same format either way.
Q119=$(q "select to_regclass('public.notice_outbox') is not null")
last_failure() { if [ "$Q119" = t ]; then q "select 'notify_booking_player/' || kind || '/' || last_sqlstate from notice_outbox order by id desc limit 1"; else q "select source || '/' || kind || '/' || sqlstate from notice_failures order by id desc limit 1"; fi; }
# 0123: every booking of a player is confirmed once, at commit (supabase/tests/confirmations covers it). The checks below
# are about the other notices, so they leave the confirmation out (NC); B1 checks the confirmation itself.
Q123=$(q "select to_regclass('public.booking_confirmations') is not null")
NC=$([ "$Q123" = t ] && echo " and kind <> 'booking_confirmed'")
other_failure() { if [ "$Q119" = t ]; then q "select count(*) > 0 from notice_outbox where last_sqlstate <> '23514'"; else q "select count(*) > 0 from notice_failures where sqlstate <> '23514'"; fi; }
status=0; n=0
ok() { n=$((n + 1)); echo "ok   $1"; }
bad() { n=$((n + 1)); echo "FAIL $1${2:+: $2}"; status=1; }
expect() { [ "$2" = "$3" ] && ok "$1" || bad "$1" "wanted [$3], got [$2]"; }
has() { echo "$2" | grep -q -- "$3" && ok "$1" || bad "$1" "wanted '$3' in [$2]"; }

# fixtures: adults with a name and phone, so they can book and play
q "update profiles set name = coalesce(name, 'Player ' || left(id::text, 4)), phone = coalesce(phone, '+9617' || right(replace(id::text, '-', ''), 7)),
     age_confirmed_at = coalesce(age_confirmed_at, now()), age_confirmed_via = coalesce(age_confirmed_via, 'web')
   where id in ('$P1', '$P2', '$P3')" >/dev/null 2>&1 || q "update profiles set name = coalesce(name, 'Player ' || left(id::text, 4)) where id in ('$P1', '$P2', '$P3')" >/dev/null

# earlier suites in the CI list may leave courtbook_test's demo courts switched off: this run needs its own state
for s in "update clubs set active = true, max_upcoming_bookings = 20, booking_window_days = 30 where id = '$CLUB'" "update courts set active = true where id in ('$TEN1', '$TEN2')" "update matches set status = 'cancelled'" "update bookings set status = 'cancelled', cancelled_at = now() where status in ('confirmed', 'pending') and start_at > now()" "delete from blocks where end_at > now()" "delete from notifications"; do
  r=$(q "$s") || { echo "setup failed: $s: $r"; exit 2; }
done

echo "== bookings: the player's own actions notify nobody"
B=$(book $P1 $TEN1 3 10:00 11:00)
[ -n "$B" ] && echo "$B" | grep -qE '^[0-9a-f-]{36}$' || { echo "could not book as P1: $B"; exit 2; }
expect "B1 booking it: nobody is told anything but the player's own confirmation (0123; none before it)" "$(notices $P1 booking_confirmed)|$(q "select count(*) from notifications where booking_id = '$B'$NC")" "$([ "$Q123" = t ] && echo 1 || echo 0)|0"
as $P1 "select cancel_booking('$B', false)" >/dev/null
expect "B2 cancelling my own booking notifies nobody" "$(q "select count(*) from notifications where profile_id = '$P1'$NC")" "0"

echo "== bookings: the club acts on the player's booking"
B=$(book $P1 $TEN1 3 12:00 13:00)
as $STAFF "select club_cancel_booking('$B', false)" >/dev/null
expect "B3x the club cancels it: the player has a notice at all (the 5 Dec gap)" "$(q "select count(*) from notifications where profile_id = '$P1'$NC")" "1"
expect "B3 the club cancels it: one notice to the player" "$(notices $P1 booking_cancelled "booking_id = '$B'")" "1"
r=$(q "select coalesce(match_id::text, 'none') || '|' || coalesce(actor_id::text, '') || '|' || body from notifications where profile_id = '$P1' and booking_id = '$B'")
has "B3b it opens the booking (booking_id), not a game, actor = the desk" "$r" "^none|$STAFF|"
has "B3c it names the club and the time, nothing about anyone else" "$r" "cancelled your booking for .*, 12:00\.$"
expect "B3d nobody else is told" "$(q "select count(*) from notifications where booking_id = '$B' and profile_id <> '$P1'")" "0"
B=$(book $P1 $TEN1 4 12:00 13:00)
as $STAFF "select club_cancel_booking('$B', true)" >/dev/null
expect "B4 a club-caused cancellation: one notice" "$(notices $P1 booking_cancelled "booking_id = '$B'")" "1"

B=$(book $P1 $TEN1 5 10:00 11:00)
mv() { as $STAFF "select move_booking_priced('$B', '$1', $(at "${4:-5}" "$2"), $(at "${4:-5}" "$3"), quote_price('$1', $(at "${4:-5}" "$2"), $(at "${4:-5}" "$3")),
         (select court_id from desk_booking('$B')), (select start_at from desk_booking('$B')), (select end_at from desk_booking('$B')))"; }
mv $TEN1 14:00 15:00 >/dev/null
expect "B5 the club moves it: one notice" "$(notices $P1 booking_changed "booking_id = '$B'")" "1"
mv $TEN2 16:00 17:00 >/dev/null
expect "B5b moved again before it was read: still one notice" "$(notices $P1 booking_changed "booking_id = '$B'")" "1"
has "B5c it shows the latest time" "$(q "select body from notifications where profile_id = '$P1' and booking_id = '$B'")" "16:00\.$"
q "update notifications set read_at = now() where booking_id = '$B'" >/dev/null
r=$(mv $TEN1 14:00 15:00); echo "$r" | grep -q ERROR && echo "move failed: $r"
expect "B5d after it was read, the next change is a new notice" "$(notices $P1 booking_changed "booking_id = '$B'")" "2"

q "insert into bookings (id, club_id, court_id, player_id, start_at, end_at, status, source, price_usd)
   values ('aaaaaaaa-0000-4000-8000-000000000001', '$CLUB', '$TEN2', '$P1', $(at 6 10:00), $(at 6 11:00), 'pending', 'app', 20)" >/dev/null
svc "update bookings set status = 'confirmed' where id = 'aaaaaaaa-0000-4000-8000-000000000001'" >/dev/null
expect "B6 confirmed later by the server (a payment result): one notice" "$(notices $P1 booking_confirmed "booking_id = 'aaaaaaaa-0000-4000-8000-000000000001'")" "1"

B=$(book $P1 $TEN1 7 10:00 11:00)
as $ADMIN "select admin_platform_fault('$B', 'test fault')" >/dev/null
expect "B7 a platform fault: only its own notice" "$(q "select string_agg(kind, ',') from notifications where profile_id = '$P1' and created_at > now() - interval '1 minute' and (booking_id = '$B' or kind = 'booking_cancelled_platform')$NC")" "booking_cancelled_platform"

echo "== bookings linked to a game: the game's notices, not a second one"
B=$(book $P1 $TEN1 8 10:00 11:00)
M=$(as $P1 "select post_match('$CLUB', 'tennis', $(at 8 10:00), $(at 8 11:00), 1, 7, 1, null, '$B', 'approval', gen_random_uuid())" | tail -1)
mv $TEN2 12:00 13:00 8 >/dev/null
expect "L1 the club moves a game's booking: booking_moved only" "$(q "select string_agg(kind, ',' order by kind) from notifications where profile_id = '$P1' and (match_id = '$M' or booking_id = '$B')$NC")" "booking_moved"
as $STAFF "select club_cancel_booking('$B', false)" >/dev/null
expect "L2 the club cancels it: booking_unlinked, no booking_cancelled" "$(q "select string_agg(kind, ',' order by kind) from notifications where profile_id = '$P1' and (match_id = '$M' or booking_id = '$B')$NC")" "booking_moved,booking_unlinked"

echo "== an account being closed gets nothing"
B=$(book $P2 $TEN1 9 10:00 11:00)
q "insert into account_deletions (subject_id, requested_via, status, closing_at) values ('$P2', 'app', 'closing', now())" >/dev/null
as $STAFF "select club_cancel_booking('$B', false)" >/dev/null
expect "D1 no notice to a closing account" "$(notices $P2 booking_cancelled)" "0"
q "delete from account_deletions where subject_id = '$P2'" >/dev/null

echo "== games (existing notices, unchanged by the draft)"
M=$(as $P1 "select post_match('$CLUB', 'tennis', $(at 10 18:00), $(at 10 19:30), 1, 7, 2, null, null, 'approval', gen_random_uuid())" | tail -1)
as $P2 "select join_match('$M')" >/dev/null
expect "G1 a join request: one notice to the organiser, opening the game" "$(notices $P1 join_request "match_id = '$M'")" "1"
r=$(as $P2 "select join_match('$M')"); expect "G1b asking again adds no second request" "$(notices $P1 join_request "match_id = '$M'")" "1"
as $P1 "select decide_join('$M', '$P2', true)" >/dev/null
expect "G2 accepted: one notice to the player" "$(notices $P2 join_accepted "match_id = '$M'")" "1"
as $P1 "select decide_join('$M', '$P2', true)" >/dev/null 2>&1
expect "G2b accepting again adds nothing" "$(notices $P2 join_accepted "match_id = '$M'")" "1"
as $P3 "select join_match('$M')" >/dev/null
as $P1 "select decide_join('$M', '$P3', false)" >/dev/null
expect "G3 declined: one notice to that player" "$(notices $P3 join_declined "match_id = '$M'")" "1"

msg() { as "$1" "insert into match_messages (match_id, profile_id, body) values ('$M', '$1', '$2')" ; }
r=$(msg $P2 "secret plan 7pm")
if echo "$r" | grep -q "rules"; then q "update profiles set chat_rules_accepted_at = now() where id in ('$P1', '$P2')" >/dev/null 2>&1; r=$(msg $P2 "secret plan 7pm"); fi
expect "C1 a chat message: one notice to the organiser" "$(notices $P1 match_message "match_id = '$M'")" "1"
expect "C1b it never carries the message text" "$(q "select count(*) from notifications where body like '%secret plan%'")" "0"
has "C1c it opens the chat (kind match_message + match_id)" "$(q "select kind || '|' || match_id from notifications where profile_id = '$P1' and kind = 'match_message'")" "match_message|$M"
msg $P2 "second" >/dev/null
expect "C2 a second message while unread: still one notice" "$(notices $P1 match_message "match_id = '$M'")" "1"

echo "== read state, by destination (the same on every device)"
if [ -z "${WITHOUT_DRAFT:-}" ]; then
  q "update notifications set read_at = null where profile_id = '$P1' and match_id = '$M'" >/dev/null
  before=$(notices $P1 "%" "read_at is null and match_id = '$M'" ); before=$(q "select count(*) from notifications where profile_id = '$P1' and match_id = '$M' and read_at is null")
  r=$(as $P1 "select mark_notices_read_for('$M', null)")
  expect "M1 opening the game marks all its notices read (request and chat)" "$r|$(q "select count(*) from notifications where profile_id = '$P1' and match_id = '$M' and read_at is null")" "$before|0"
  expect "M1b other games and bookings stay unread" "$(q "select count(*) > 0 from notifications where profile_id = '$P1' and read_at is null")" "t"
  BB=$(q "select booking_id from notifications where profile_id = '$P1' and booking_id is not null order by created_at limit 1")
  q "update notifications set read_at = null where booking_id = '$BB'" >/dev/null
  r=$(as $P1 "select mark_notices_read_for(null, '$BB')"); expect "M2 opening a booking marks its notices read" "$(q "select count(*) from notifications where booking_id = '$BB' and read_at is null")" "0"
  has "M3 one destination exactly" "$(as $P1 "select mark_notices_read_for(null, null)")" "one_destination"
  has "M3b not both" "$(as $P1 "select mark_notices_read_for('$M', '$BB')")" "one_destination"
  q "update notifications set read_at = null where profile_id = '$P1'" >/dev/null
  expect "M4 another player marking my game marks none of mine" "$(as $P2 "select mark_notices_read_for('$M', null)" >/dev/null; q "select count(*) from notifications where profile_id = '$P1' and read_at is not null")" "0"
fi
c1=$(as $P1 "select count(*) from notifications where read_at is null"); c2=$(q "select count(*) from notifications where profile_id = '$P1' and read_at is null")
expect "M5 the unread count a player reads equals the server's" "$c1" "$c2"

echo "== the authoritative unread count (all notices, not the newest 50)"
if [ -z "${WITHOUT_DRAFT:-}" ]; then
  q "insert into notifications (profile_id, kind, body) select '$P1', 'player_joined', 'filler ' || g from generate_series(1, 60) g" >/dev/null
  expect "U1 unread_notice_count counts every unread notice (more than 50)" "$(as $P1 "select unread_notice_count()")" "$(q "select count(*) from notifications where profile_id = '$P1' and read_at is null")"
  expect "U1b and it is over 60 here" "$(as $P1 "select unread_notice_count() > 60")" "t"
  expect "U2 another player's count is their own" "$(as $P2 "select unread_notice_count()")" "$(q "select count(*) from notifications where profile_id = '$P2' and read_at is null")"
  has "U3 signed out: refused" "$($PSQL -d $T -X -q -At -c "set role anon" -c "select unread_notice_count()" 2>&1)" "permission denied"
  q "delete from notifications where body like 'filler %'" >/dev/null

  echo "== a notice failure never undoes the booking change, and leaves evidence"
  B=$(book $P1 $TEN1 11 10:00 11:00)
  q "alter table notifications add constraint test_block_cancel_notice check (kind <> 'booking_cancelled') not valid" >/dev/null
  r=$(as $STAFF "select club_cancel_booking('$B', false)")
  expect "F1 the club's cancellation stands although the notice could not be written" "$(q "select status from bookings where id = '$B'")" "cancelled"
  expect "F1b no notice was written" "$(q "select count(*) from notifications where booking_id = '$B'$NC")" "0"
  expect "F2 the failure is recorded (where, kind, SQLSTATE; no personal data)" "$(last_failure)" "notify_booking_player/booking_cancelled/23514"
  if [ "$Q119" = t ]; then has "F3 the health check shows it queued (0119)" "$($PSQL -d $T -X -At -F'|' -f supabase/live/notices_health.sql 2>&1)" "H5.*pending"
  else has "F3 the health check reports it (STOP)" "$($PSQL -d $T -X -At -F'|' -f supabase/live/notices_health.sql 2>&1)" "H1.*STOP"; fi
  q "alter table notifications drop constraint test_block_cancel_notice" >/dev/null
  B=$(book $P1 $TEN1 12 10:00 11:00)
  q "update clubs set timezone = 'Not/A_Zone' where id = '$CLUB'" >/dev/null 2>&1 && {
    as $STAFF "select club_cancel_booking('$B', false)" >/dev/null
    expect "F4 a failure in the club lookup (outside the old handler) is caught too" "$(q "select status from bookings where id = '$B'")|$(other_failure)" "cancelled|t"
    q "update clubs set timezone = 'Asia/Beirut' where id = '$CLUB'" >/dev/null; }

  echo "== lock order: the notice never waits for a busy profile (races/stress_m12 X10 deadlock, 5 Dec)"
  # Another transaction holds the player's profile FOR UPDATE (as hold_slot and book_at_desk do while they wait for a
  # court). The club's cancellation must not wait for it: the notice is skipped and recorded (55P03), the change stands.
  hold() { $PSQL -d $T -X -q -c "begin" -c "select 1 from profiles where id = '$1' for update" -c "select pg_sleep(8)" -c "commit" >/dev/null 2>&1 & HOLDER=$!; sleep 1; }
  B=$(book $P1 $TEN1 13 10:00 11:00)
  hold $P1
  t0=$(date +%s); r=$($PSQL -d $T -X -q -At -c "set role authenticated; set request.jwt.claim.sub = '$STAFF'; set statement_timeout = '5s'" -c "select club_cancel_booking('$B', false)" 2>&1); t1=$(date +%s)
  kill $HOLDER 2>/dev/null; wait $HOLDER 2>/dev/null
  expect "L1 the club's cancellation does not wait for the busy player row and stands" "$(q "select status from bookings where id = '$B'")|$([ $((t1 - t0)) -lt 4 ] && echo fast || echo "waited $((t1 - t0))s: $r")" "cancelled|fast"
  expect "L1b that notice was not written now; recorded (0115) or queued (0119) as a lock conflict (55P03)" "$(q "select count(*) from notifications where booking_id = '$B'$NC")|$(last_failure)" "0|notify_booking_player/booking_cancelled/55P03"
  B=$(book $P1 $TEN1 14 10:00 11:00)
  hold $STAFF
  t0=$(date +%s); r=$($PSQL -d $T -X -q -At -c "set role authenticated; set request.jwt.claim.sub = '$STAFF'; set statement_timeout = '5s'" -c "select club_cancel_booking('$B', false)" 2>&1); t1=$(date +%s)
  kill $HOLDER 2>/dev/null; wait $HOLDER 2>/dev/null
  expect "L2 a busy actor row only drops the actor: the player still gets the notice, without waiting" "$(q "select status from bookings where id = '$B'")|$(q "select count(*) || '/' || count(actor_id) from notifications where booking_id = '$B'$NC")|$([ $((t1 - t0)) -lt 4 ] && echo fast || echo "waited $((t1 - t0))s: $r")" "cancelled|1/0|fast"
fi

echo "== isolation and who may write"
expect "R1 another player sees none of my notices" "$(as $P2 "select count(*) from notifications where profile_id = '$P1'")" "0"
expect "R2 another player cannot mark mine read" "$(as $P2 "update notifications set read_at = now() where profile_id = '$P1' returning 1" | grep -c 1)" "0"
has "R3 a player cannot create a notice" "$(as $P1 "insert into notifications (profile_id, kind, body) values ('$P2', 'join_accepted', 'fake')")" "permission denied"
has "R4 a player cannot rewrite a notice's text" "$(as $P1 "update notifications set body = 'x' where profile_id = '$P1'")" "permission denied"
has "R5 a signed-out visitor reads nothing" "$($PSQL -d $T -X -q -At -c "set role anon" -c "select count(*) from notifications" 2>&1)" "permission denied\|^0$"
if [ -z "${WITHOUT_DRAFT:-}" ]; then
  has "R6 mark_notices_read_for needs a signed-in player" "$($PSQL -d $T -X -q -At -c "set role anon" -c "select mark_notices_read_for('$M', null)" 2>&1)" "permission denied"
  has "R7 a player cannot call the trigger functions" "$(as $P1 "select notify_booking_player()")" "permission denied\|trigger functions can only"
  r=$(q "select t.title || ' / ' || t.body from notifications n, push_text_booking(n.id) t where n.profile_id = '$P1' and n.kind = 'booking_cancelled' limit 1")
  has "P1 the push text for a booking notice names the club and time only" "$r" "^Booking cancelled / .*, [A-Z][a-z][a-z] [0-9][0-9]:[0-9][0-9]\.$"
  expect "P1b push_text_booking is server only" "$(as $P1 "select (push_text_booking(id)).title from notifications limit 1" | grep -c "permission denied")" "1"
fi

[ $status -eq 0 ] && echo "PASSED $n of $n" || echo "FAILED (see above)"
exit $status
