#!/usr/bin/env bash
# WS9 + WS11 (11 Dec, campaign III): draft 0152's two desk reads — a booking's money entries (club_booking_ledger) and
# who registered arrival or no-show (club_booking_attendance). Real writes through the 0141/0143/0146 functions, then
# every read checked as each kind of caller. Deterministic at any hour (the club is put in a zone where it is 14:xx).
# Scratch copy of club090. LOCAL ONLY.   PSQL="sudo -u postgres psql" bash supabase/tests/club090/desk_history.sh
#   CONTROL=leak: the read shows every actor's name and reason to a receptionist → H2 must fail
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_hist
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
clean() { sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement|^DETAIL|^HINT' | { o=$(cat); e=$(echo "$o" | grep -m1 '^ERR '); [ -n "$e" ] && echo "$e" || echo "$o" | tail -1; }; }
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | clean; }
. supabase/tests/lib/mutate.sh   # review of #441 at 84c9c0d6: a planted defect that does not apply stops the suite
. supabase/tests/club090/draft_map.sh   # WS12: controls read the numbered file
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | clean; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
CED=c9000000-0000-4000-8000-0000000c0001; SQ=c9000000-0000-4000-8000-00000000d107
OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002; REC=c9000000-0000-4000-8000-00000000a003
OTH=c9000000-0000-4000-8000-00000000a004; ADM=c9000000-0000-4000-8000-00000000a005; PLY=c9000000-0000-4000-8000-00000000a006
Z=$(q "select 'Etc/GMT' || case when o >= 0 then '-' || o else '+' || (-o) end from (select (14 - extract(hour from now() at time zone 'UTC')::int + 36) % 24 - 12 as o) x")
q "update clubs set timezone = '$Z' where id = '$CED'" >/dev/null
TODAY=$(q "select (now() at time zone '$Z')::date")
q "update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club' where court_id = '$SQ' and status in ('confirmed', 'pending', 'no_show') and (start_at at time zone '$Z')::date = '$TODAY'::date" >/dev/null
q "delete from blocks where court_id = '$SQ' and (start_at at time zone '$Z')::date = '$TODAY'::date" >/dev/null
mk() { q "insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, price_usd, fee_usd, created_by)
     values ('$CED', '$SQ', ('$TODAY'::date + make_time($1, 0, 0)) at time zone '$Z', ('$TODAY'::date + make_time($1 + 1, 0, 0)) at time zone '$Z',
             'confirmed', 'staff', 'History test', 30, 0, '$REC') returning id" | head -1; }
B=$(mk 10); B2=$(mk 12)
[ ${#B} = 36 ] && [ ${#B2} = 36 ] || { echo "SETUP: bookings ($B / $B2)"; exit 2; }
rev() { q "select count(*) from club_ledger where booking_id = '$1'"; }
owed() { q "select outstanding_cents from booking_money('$1')"; }
pay() {  # who booking amount method
  as $1 "select entry_id from record_reception_payment('$2', $3, '$4', gen_random_uuid(), $(owed $2), $(rev $2))"; }

# money on B: the receptionist opens a drawer and takes $10 cash, then $5 cash; the manager takes $8 card;
# the receptionist voids her first payment; the owner waives $2 with a reason
SR=$(as $REC "select open_cash_session('$CED', 0)")
E1=$(pay $REC $B 1000 cash); E2=$(pay $REC $B 500 cash); E3=$(pay $MAN $B 800 card)
V1=$(as $REC "select void_reception_payment($E1, 'typed the wrong amount', gen_random_uuid())")
W1=$(as $OWN "select owner_money_entry('$B', 'waiver', 200, null, 'loyal customer', gen_random_uuid(), null)")
for x in "$SR" "$E1" "$E2" "$E3" "$V1" "$W1"; do case "$x" in ""|ERR*) echo "SETUP: money writes failed: [$SR] [$E1] [$E2] [$E3] [$V1] [$W1]"; exit 2;; esac; done

if [ "${CONTROL:-}" = leak ]; then
  o=$(sed -n '/^create or replace function club_booking_ledger/,/^end \$\$;/p' $(draft_file supabase/drafts/0152_desk_history.sql))
  mutate_text $T leak "$o" "$(printf '%s\n' "$o" | sed 's/when r >= 2 or e.recorded_by = me then/when true then/g')"
  echo "CONTROL leak: every name and reason shown to every desk role"
fi
mutation_required
L() { as $1 "select string_agg($2, ' ' order by entry_id desc) from club_booking_ledger('$B', ${3:-50}, ${4:-0})"; }

echo "== H. a booking's money entries (club_booking_ledger)"
chk "H1 five entries newest first with their kinds and signed amounts; ledger_rev 5 (what record_reception_payment expects); entry_rev 1..5" \
  "$(L $REC "kind || ':' || amount_cents") $(L $REC "entry_rev::text") $(as $REC "select distinct ledger_rev from club_booking_ledger('$B')") $(rev $B)" \
  "waiver:200 void:-1000 payment:800 payment:500 payment:1000 5 4 3 2 1 5 5"
chk "H1b the reversal is linked both ways: the void reverses E1, E1 is reversed by the void; methods and drawer kept" \
  "$(as $REC "select reverses_entry || '/' || method || '/' || (session_id = '$SR') from club_booking_ledger('$B') where entry_id = $V1") $(as $REC "select reversed_by_entry from club_booking_ledger('$B') where entry_id = $E1")" \
  "$E1/cash/true $V1"
chk "H2 a receptionist sees her own entries as hers (name, reason) and the others' without name or reason" \
  "$(L $REC "coalesce(actor_name, '-') || '|' || coalesce(reason, '-') || '|' || actor_is_me")" \
  "-|-|false Maya Khoury|typed the wrong amount|true -|-|false Maya Khoury|-|true Maya Khoury|-|true"
chk "H2b a manager sees every name and reason" \
  "$(L $MAN "coalesce(actor_name, '-') || '|' || coalesce(reason, '-')")" \
  "Rania Haddad|loyal customer Maya Khoury|typed the wrong amount Karim Nassar|- Maya Khoury|- Maya Khoury|-"
chk "H3 can_void (a hint): only the receptionist's own unvoided payment E2; never the voided E1, the manager's card, the void or the waiver" \
  "$(as $REC "select string_agg(entry_id::text, ',') from club_booking_ledger('$B') where can_void")" "$E2"
chk "H3b ...and void_reception_payment agrees: E1 already_voided; E3 not_your_entry; E2 voids" \
  "$(as $REC "select void_reception_payment($E1, 'x', gen_random_uuid())") $(as $REC "select void_reception_payment($E3, 'x', gen_random_uuid())") $(as $REC "select void_reception_payment($E2, 'second try', gen_random_uuid()) > 0")" \
  "ERR already_voided ERR not_your_entry t"
chk "H4 paging: 2 per page from the 3rd newest (void of E1, the manager's card); total_matches counts all (6 after H3b)" \
  "$(as $REC "select string_agg(kind, ' ' order by entry_id desc) from club_booking_ledger('$B', 2, 2)") $(as $REC "select distinct total_matches from club_booking_ledger('$B', 2, 2)")" "void payment 6"
CNT=$(q "select coalesce(sum(amount_cents), 0) from club_ledger where session_id = '$SR' and method = 'cash'")
CL=$(as $REC "select close_cash_session('$SR', $CNT, null)"); [ "$CL" = 0 ] || { echo "SETUP: drawer close answered [$CL]"; exit 2; }
chk "H5 after the drawer closes: session_open false on its entries and nothing can be voided" \
  "$(as $REC "select bool_or(session_open) || '|' || bool_or(can_void) from club_booking_ledger('$B') where session_id = '$SR'")" "false|false"
chk "H6 another club's staff, a player, a made-up id: the same not_found (no hint that the booking exists); anon: no function" \
  "$(as $OTH "select count(*) from club_booking_ledger('$B')") $(as $PLY "select count(*) from club_booking_ledger('$B')") $(as $REC "select count(*) from club_booking_ledger(gen_random_uuid())") $($PSQL -X -q -At -d $T -c "set role anon" -c "select count(*) from club_booking_ledger('$B')" 2>&1 | clean)" \
  "ERR not_found ERR not_found ERR not_found ERR permission denied for function club_booking_ledger"
chk "H7 the ledger table itself stays closed to the desk" "$(as $REC "select count(*) from club_ledger")" "ERR permission denied for table club_ledger"
chk "H8 a booking with no money: empty, not an error" "$(as $REC "select count(*) from club_booking_ledger('$B2')")" "0"

echo "== A. who registered arrival or no-show (club_booking_attendance)"
as $REC "select mark_arrived('$B')" >/dev/null
chk "A1 the receptionist marks arrival: one current row, hers, with lateness computed from the start (4 h ± 1 h)" \
  "$(as $REC "select kind || '|' || actor_is_me || '|' || actor_name || '|' || (late_minutes between 180 and 300) || '|' || current from club_booking_attendance('$B')")" \
  "arrived|true|Maya Khoury|true|true"
chk "A1b the manager sees the same row as someone else's (the name is shown to every desk role)" \
  "$(as $MAN "select actor_is_me || '|' || actor_name from club_booking_attendance('$B')")" "false|Maya Khoury"
chk "A1c the time is the server's: equal to the booking's arrived_at" \
  "$(as $REC "select at from club_booking_attendance('$B')")" "$(q "select arrived_at from bookings where id = '$B'")"
as $MAN "select mark_no_show('$B2')" >/dev/null
chk "A2 the manager marks B2 a no-show: current row no_show by Karim Nassar" \
  "$(as $REC "select kind || '|' || actor_name || '|' || current from club_booking_attendance('$B2')")" "no_show|Karim Nassar|true"
as $REC "select register_late_arrival('$B2', gen_random_uuid())" >/dev/null
chk "A3 the players come after all (late arrival): the current state is arrived by Maya, and the audit row arrival_after_no_show stays" \
  "$(as $MAN "select string_agg(kind || '|' || actor_name || '|' || current, ' ' order by current, at) from club_booking_attendance('$B2')")" \
  "arrival_after_no_show|Maya Khoury|false arrived|Maya Khoury|true"
chk "A4 no actor can be supplied: none of the writing functions takes a name or a staff id" \
  "$(q "select count(*) from pg_proc where proname in ('mark_arrived', 'mark_no_show', 'register_late_arrival', 'undo_no_show', 'undo_arrived') and pg_get_function_identity_arguments(oid) ~ '(actor|staff|by|name)'")" "0"
chk "A5 another club's staff, a player, a made-up id: not_found" \
  "$(as $OTH "select count(*) from club_booking_attendance('$B')") $(as $PLY "select count(*) from club_booking_attendance('$B')") $(as $REC "select count(*) from club_booking_attendance(gen_random_uuid())")" \
  "ERR not_found ERR not_found ERR not_found"
q "update profiles set name = '' where id = '$MAN'" >/dev/null
chk "A6 an actor with no name left (closed account): shown as '(closed account)', never empty" \
  "$(as $REC "select coalesce(actor_name, 'null') from club_booking_ledger('$B') where entry_id = $E3") $(as $OWN "select actor_name from club_booking_ledger('$B') where entry_id = $E3")" \
  "null (closed account)"
echo
echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "DESK HISTORY: PASS${CONTROL:+ (CONTROL=$CONTROL)}" || { echo "DESK HISTORY: FAIL${CONTROL:+ (CONTROL=$CONTROL)}"; exit 1; }
