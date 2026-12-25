#!/usr/bin/env bash
# M2 (25 Dec): the one gap left after the existing suites. The app (a9737e4b, G1) now offers "cancel after check-in"
# also after the booking has ENDED; aux_cancel_adversarial.sh and decisions.sh prove the function on bookings 9 days
# ahead. Here, on an ended booking (fixture rows, triggers off only to place them in the past):
#   A1 a checked-in booking that has ended: the manager's reasoned cancellation is accepted, once; the money says what
#      is owed back, and a replay with the same request id answers as the first
#   A2 the same, by a receptionist: refused (forbidden)
#   A3 an ended booking nobody checked in: the reasoned cancellation is refused (not_arrived); the no-show procedure
#      still works (Paul's rule: no retrospective cancellation for those)
# LOCAL ONLY:  PSQL="sudo -u postgres psql" bash supabase/tests/club090/cancel_after_end.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_cancelend
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-5]_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/cae.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/cae.err; exit 2; }
done
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | head -1 | sed 's/^.*ERROR:  /ERR /' | cut -c1-120; }
n=0; fails=0; chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
CED=c9000000-0000-4000-8000-0000000c0001; MAN=c9000000-0000-4000-8000-00000000a002; REC=c9000000-0000-4000-8000-00000000a003
SQ=c9000000-0000-4000-8000-00000000d107
P1=$(q "select id from profiles where id::text like 'c9000000-%' and id not in (select profile_id from club_staff) and not ('admin' = any(roles)) order by id limit 1")
# fixture: a confirmed app booking yesterday at night (Beirut, hours no fixture uses), placed in the past with triggers off for this insert only
past() { q "set session_replication_role = replica;
  insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd, created_by)
  values ('$CED', '$SQ', '$P1', ((now() at time zone 'Asia/Beirut')::date - 1 + time '$1') at time zone 'Asia/Beirut',
          ((now() at time zone 'Asia/Beirut')::date - 1 + time '$2') at time zone 'Asia/Beirut', 'confirmed', 'app', 20, 0, '$P1') returning id;
  set session_replication_role = origin;" | grep -E '^[0-9a-f-]{36}$'; }
arrived() { q "set session_replication_role = replica; update bookings set arrived_at = start_at + interval '5 minutes' where id = '$1'; set session_replication_role = origin" >/dev/null; }
B1=$(past 01:00 02:00); arrived "$B1"; R1=$(q "select gen_random_uuid()")
A1a=$(as $MAN "select (club_cancel_after_arrival('$B1', 'court_unusable', '$R1')->>'booking') = '$B1'")
A1b=$(q "select status from bookings where id = '$B1'")
A1c=$(as $MAN "select (club_cancel_after_arrival('$B1', 'court_unusable', '$R1')->>'replayed')")
A1d=$(q "select count(*) from booking_desk_events where booking_id = '$B1' and kind = 'cancelled_after_arrival'")
A1e=$(q "select (refund_due_cents >= 0)::text from booking_money('$B1')")
chk "A1 ended + checked in: the manager's cancellation accepted once; a replay answers as the first; money readable" \
  "$A1a|$A1b|$A1c|$A1d|$A1e" "t|cancelled|true|1|true"
B2=$(past 02:00 03:00); arrived "$B2"
chk "A2 ended + checked in, by a receptionist: refused" "$(as $REC "select club_cancel_after_arrival('$B2', 'weather', gen_random_uuid())")" "ERR forbidden"
B3=$(past 03:00 04:00)
A3a=$(as $MAN "select club_cancel_after_arrival('$B3', 'weather', gen_random_uuid())")
A3b=$(as $REC "select mark_no_show('$B3')"); A3c=$(q "select status from bookings where id = '$B3'")
chk "A3 ended, nobody checked in: reasoned cancellation refused (not_arrived); the no-show still works" "$A3a|$A3c" "ERR not_arrived|no_show"
echo "cancel after the end (M2): $n checks, $fails failed"
[ $fails = 0 ]
