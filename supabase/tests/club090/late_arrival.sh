#!/usr/bin/env bash
# Draft 0146: late arrival registration (same club day, actual time and staff recorded, money never moved).
# Deterministic at any hour: the club is put in a time zone where it is mid-afternoon now. Scratch copy. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/late_arrival.sh        (SRC=<built db>)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_late_t
. supabase/tests/lib/mutate.sh   # review of #441 at 84c9c0d6: a planted defect that does not apply stops the suite
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^DETAIL' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement|^DETAIL' | { o=$(cat); e=$(echo "$o" | grep -m1 '^ERR '); [ -n "$e" ] && echo "$e" || echo "$o" | tail -1; }; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
CED=c9000000-0000-4000-8000-0000000c0001; REC=c9000000-0000-4000-8000-00000000a003; OWN=c9000000-0000-4000-8000-00000000a001
OTH=c9000000-0000-4000-8000-00000000a004; SQ=c9000000-0000-4000-8000-00000000d107
# a zone where it is 14:00–15:00 now (Etc/GMT-N is UTC+N): any hour of the run gives the same day shape
Z=$(q "select 'Etc/GMT' || case when o >= 0 then '-' || o else '+' || (-o) end from (select (14 - extract(hour from now() at time zone 'UTC')::int + 36) % 24 - 12 as o) x")
q "update clubs set timezone = '$Z' where id = '$CED'" >/dev/null
TODAY=$(q "select (now() at time zone '$Z')::date")
mk() {  # local start hour, day offset → a confirmed walk-in on Squash (direct, as the fixture does)
  q "insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, price_usd, fee_usd, created_by)
     values ('$CED', '$SQ', (('$TODAY'::date + $2) + make_time($1, 0, 0)) at time zone '$Z', (('$TODAY'::date + $2) + make_time($1 + 1, 0, 0)) at time zone '$Z',
             'confirmed', 'staff', 'Late test', 30, 0, '$REC') returning id" | head -1; }
money() { q "select booking_money_figures('$1')::text"; }
ledger() { q "select count(*) from club_ledger where club_id = '$CED'"; }
# the synthetic club's own bookings on Squash today and yesterday are moved out of the way (cancelled by the club)
q "update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club' where court_id = '$SQ' and status in ('confirmed', 'pending', 'no_show')
     and (start_at at time zone '$Z')::date between '$TODAY'::date - 1 and '$TODAY'::date" >/dev/null
# ...and so are the fixture's blocks on Squash those two days: they sit at fixed times, so with the club moved to the zone
# above, which hour they cover depends on when the run happens (L8's 13:00 booking was refused slot_blocked on 11 Dec)
q "delete from blocks where court_id = '$SQ' and (start_at at time zone '$Z')::date between '$TODAY'::date - 1 and '$TODAY'::date" >/dev/null
B1=$(mk 10 0); B2=$(mk 11 -1); B3=$(mk 12 0); B4=$(mk 9 0)
[ -n "$B1" ] && [ -n "$B3" ] || { echo "SETUP: could not create the bookings ($Z)"; exit 2; }
L0=$(ledger)

M1=$(money $B1); R1=$(q "select gen_random_uuid()")
out=$(as $REC "select register_late_arrival('$B1', '$R1')::text")
chk "L1 a booking that ended earlier today (10:00–11:00, now 14:xx): registered; the time is the registration's, the staff the caller" \
  "$(q "select (arrived_at between now() - interval '1 minute' and now())::text || '|' || (arrived_by = '$REC')::text || '|' || status from bookings where id = '$B1'")" "true|true|confirmed"
chk "L1b lateness computed, not typed: about 4 h after the start (between 180 and 300 minutes)" \
  "$(echo "$out" | python3 -c 'import sys,json; d=json.loads(sys.stdin.read()); print(180 <= d["late_minutes"] <= 300, d["was_no_show"], d["replayed"])')" "True False False"
chk "L1c money identical before and after, and recorded in the audit row" "$(money $B1) $(q "select (money::text = '$M1')::text from booking_desk_events where request_id = '$R1'")" "$M1 true"
chk "L2 the same request again: the first registration (replayed), one audit row" \
  "$(as $REC "select (register_late_arrival('$B1', '$R1')->>'replayed')") $(q "select count(*) from booking_desk_events where booking_id = '$B1'")" "true 1"
chk "L3 another request for an already arrived booking: its arrival (replayed), no second row" \
  "$(as $OWN "select (register_late_arrival('$B1', gen_random_uuid())->>'replayed')") $(q "select count(*) from booking_desk_events where booking_id = '$B1'")" "true 1"
chk "L4 yesterday's booking: not_today (the same club day only)" "$(as $REC "select register_late_arrival('$B2', gen_random_uuid())")" "ERR not_today"

as $REC "select mark_no_show('$B3')" >/dev/null 2>&1 || true
# the no-show needs the booking started: 12:00 local, now 14:xx
chk "L5 setup: the 12:00 booking was marked a no-show" "$(q "select status from bookings where id = '$B3'")" "no_show"
M3=$(money $B3); R3=$(q "select gen_random_uuid()")
chk "L5b the players came after all: registered, the no-show reversed in the same transaction" \
  "$(as $REC "select (register_late_arrival('$B3', '$R3')->>'was_no_show')") $(q "select status || '|' || (no_show_at is null)::text || '|' || (arrived_at is not null)::text from bookings where id = '$B3'")" "true confirmed|true|true"
chk "L5c ...money identical (a no-show and a played booking owe the same under RM6/RM7); the audit row says so" \
  "$(money $B3) $(q "select kind from booking_desk_events where request_id = '$R3'")" "$M3 arrival_after_no_show"

# negative control: a rule under which the no-show's money would differ must make the registration refuse, keep nothing
as $REC "select mark_no_show('$B4')" >/dev/null 2>&1 || true
q "create or replace function booking_money_figures(p_booking uuid) returns jsonb language sql stable security definer set search_path = public as \$\$ select to_jsonb(m) - 'booking_id' - 'club_id' from booking_money(p_booking) m \$\$" >/dev/null
chk "L6 CONTROL: when the money figures would change (here: the status counted as money), refused: money_would_change" \
  "$(as $REC "select register_late_arrival('$B4', gen_random_uuid())")" "ERR money_would_change"
chk "L6b ...and nothing was kept: still a no-show, not arrived, no audit row" \
  "$(q "select status || '|' || (arrived_at is null)::text from bookings where id = '$B4'") $(q "select count(*) from booking_desk_events where booking_id = '$B4'")" "no_show|true 0"

chk "L7 another club's staff: forbidden; anon: no function" \
  "$(as $OTH "select register_late_arrival('$B1', gen_random_uuid())") / $($PSQL -X -q -At -d $T -c "set role anon" -c "select register_late_arrival('$B1', gen_random_uuid())" 2>&1 | sed 's/^.*ERROR:  /ERR /' | head -1)" \
  "ERR forbidden / ERR permission denied for function register_late_arrival"
q "update bookings set status = 'cancelled', cancelled_at = now() where id = '$(mk 16 0)'" >/dev/null
CX=$(q "select id from bookings where court_id = '$SQ' and status = 'cancelled' and guest_name = 'Late test' limit 1")
[ ${#CX} = 36 ] || { echo "SETUP: no cancelled booking for L8"; exit 2; }
chk "L8 a cancelled booking: not_confirmed" "$(as $REC "select register_late_arrival('$CX', gen_random_uuid())")" "ERR not_confirmed"
chk "L9 the ledger was never written by any registration" "$(ledger)" "$L0"
chk "L10 the audit table is unreadable to the desk directly (definer functions only)" "$(as $REC "select count(*) from booking_desk_events")" "ERR permission denied for table booking_desk_events"

# WS11 (11 Dec, campaign III): the no-show freed the court and someone booked it since. Was: Postgres' raw exclusion
# error ("conflicting key value violates exclusion constraint"). Now a precise code, and nothing kept.
[ "${CONTROL:-}" = rawrebook ] && { mutate_sql $T rawrebook "create or replace function assert_no_rebooking(p_booking uuid) returns void language sql as 'select'" "select prosrc = 'select' from pg_proc where proname = 'assert_no_rebooking'"; echo "CONTROL rawrebook: no rebooking check (L11b must fail)"; }
B5=$(mk 13 0); as $REC "select mark_no_show('$B5')" >/dev/null 2>&1 || true
TOOK=$(q "insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, price_usd, fee_usd, created_by)
          select club_id, court_id, start_at, end_at, 'confirmed', 'staff', 'Took the freed court', 30, 0, '$REC' from bookings where id = '$B5' returning id" | head -1)
chk "L11 setup: B5 is a no-show and another walk-in took its court and time" "$(q "select status from bookings where id = '$B5'") $( [ ${#TOOK} = 36 ] && echo took)" "no_show took"
chk "L11b the players of B5 come after all: court_rebooked (not a raw database error), not slot_taken" \
  "$(as $REC "select register_late_arrival('$B5', gen_random_uuid())")" "ERR court_rebooked"
chk "L11c ...and nothing was kept: B5 still a no-show, not arrived, no audit row; the other booking untouched" \
  "$(q "select status || '|' || (arrived_at is null)::text from bookings where id = '$B5'") $(q "select count(*) from booking_desk_events where booking_id = '$B5'") $(q "select status from bookings where id = '$TOOK'")" "no_show|true 0 confirmed"

echo
echo "$n checks, $fails failed"
mutation_required
[ $fails = 0 ] && echo "LATE ARRIVAL: PASS" || echo "LATE ARRIVAL: FAIL"
[ $fails = 0 ]
