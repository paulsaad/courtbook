#!/usr/bin/env bash
# Review 10 Dec (S2): cancellations made BEFORE draft 0141 have no recorded cause. None of them may become a customer's
# debt when 0141 arrives; the causes the data proves are filled in, nothing else is guessed. The database is built up
# to 0140 (0.8.0 + roles), 0.8.0-era cancelled bookings are put in, THEN 0141 and 0142 are applied, as a migration
# would. LOCAL ONLY: database club090_cause.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/cancel_cause.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=club090_cause
DRAFTS=0140 FIXTURE=0 bash supabase/tests/club090/build.sh $DB >/dev/null || { echo "build failed"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $DB" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -v ON_ERROR_STOP=1 -d $DB -c "$1" 2>&1 | tail -1; }
n=0; f=0
expect() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else f=$((f+1)); echo "FAIL $1: wanted [$3], got [$2]"; fi; }

C=$(q "select id from clubs where active order by slug limit 1"); K=$(q "select id from courts where club_id = '$C' order by name limit 1")
# the seed has no staff: an owner and an admin for this test (auth.users creates the profiles)
STAFF=dddddddd-0000-4000-8000-0000000000a1; ADM=dddddddd-0000-4000-8000-0000000000a5
q "insert into auth.users (id, email) values ('$STAFF', 'owner@cause.test'), ('$ADM', 'admin@cause.test') returning 1" >/dev/null
q "update profiles set roles = array_append(roles, 'admin') where id = '$ADM' returning 1" >/dev/null
q "insert into club_staff (club_id, profile_id, role) values ('$C', '$STAFF', 'owner') returning 1" >/dev/null
CUT=$(q "select cancel_cutoff_hours from clubs where id = '$C'")
[ -n "$C" ] && [ -n "$K" ] && [ -n "$STAFF" ] && [ -n "$ADM" ] || { echo "seed lacks a club, court, staff member or admin"; exit 2; }
# four walk-ins last week, each cancelled 1 hour before it started (inside any cut-off), as 0.8.0 left them
mk() { q "insert into bookings (id, club_id, court_id, guest_name, start_at, end_at, status, source, created_by, price_usd, fee_usd)
          values ('$1', '$C', '$K', 'Legacy $2', date_trunc('day', now()) - interval '$2 days' + interval '10 hours',
                  date_trunc('day', now()) - interval '$2 days' + interval '11 hours', 'confirmed', 'staff', '$STAFF', 25, 0) returning 1" >/dev/null
       q "update bookings set status = 'cancelled', cancelled_at = start_at - interval '1 hour' where id = '$1' returning 1" >/dev/null; }
L1=dddddddd-0000-4000-8000-000000000001; L2=dddddddd-0000-4000-8000-000000000002; L3=dddddddd-0000-4000-8000-000000000003; L4=dddddddd-0000-4000-8000-000000000004
mk $L1 3; mk $L2 4; mk $L3 5; mk $L4 6
# proof the club caused L2: its online payment went to refund_due with the club-caused note (settle_payment_on_cancel)
q "insert into payments (booking_id, club_id, provider, amount_usd, fee_usd, total_usd, status, collected, note) values ('$L2', '$C', 'simulated', 25, 0, 25, 'refund_due', true, 'club-caused cancellation') returning 1" >/dev/null
# proof MatchSlot caused L3: a platform-fault decision
q "insert into platform_fault_cancellations (booking_id, admin_id, note, booking_was) values ('$L3', '$ADM', 'legacy', 'confirmed') returning 1" >/dev/null
expect "P0 four 0.8.0-era cancellations inside the cut-off ($CUT h), no cause column yet" "$(q "select count(*) from bookings where id::text like 'dddddddd-%' and status = 'cancelled'")" "4"

. supabase/tests/club090/draft_map.sh   # WS12: the drafts are read through their numbered files (0137, 0138)
for draft in $(draft_file supabase/drafts/0141_club_money.sql) $(draft_file supabase/drafts/0142_club_portal_reads.sql); do
  $PSQL -X -q -v ON_ERROR_STOP=1 -d $DB -1 -f "$draft" >/dev/null 2>&1 || { echo "applying $draft failed"; $PSQL -X -q -d $DB -1 -f "$draft" 2>&1 | grep -m3 ERROR; exit 1; }
done
cause() { q "select coalesce(cancelled_cause, 'not recorded') from bookings where id = '$1'"; }
money() { q "select owes || '/' || due_cents || '/' || outstanding_cents from booking_money('$1')"; }
expect "C1 a club cancellation with no trace (a walk-in the desk cancelled for the club): cause not recorded" "$(cause $L1)" "not recorded"
expect "C2 ...and it is not debt: owes false, due 0, outstanding 0" "$(money $L1)" "false/0/0"
expect "C3 the one whose online payment says club-caused: cause club, owes nothing" "$(cause $L2) $(money $L2)" "club false/0/0"
expect "C4 the one with a MatchSlot-fault decision: cause platform, owes nothing" "$(cause $L3) $(money $L3)" "platform false/0/0"
expect "C5 a player's own late cancellation from before 0141 is not debt either (0.8.0 never charged it; no retroactive debt)" "$(money $L4)" "false/0/0"
OWNER=$STAFF
REP=$($PSQL -X -q -At -d $DB -c "begin; set local role authenticated; set local request.jwt.claim.sub = '$OWNER';" \
  -c "select coalesce(sum(late_cancellations), 0) || '/' || coalesce(sum(earned_cents), 0) || '/' || coalesce(sum(outstanding_cents), 0)
        from club_period_report('$C', (now() at time zone 'Asia/Beirut')::date - 7, (now() at time zone 'Asia/Beirut')::date - 1)" -c "rollback" 2>&1 | grep -v '^$' | head -1)
expect "C6 the owner's report for last week counts none of them as late cancellations, earned or outstanding" "$REP" "0/0/0"
# from 0141 on, every path records its cause (the draft refuses to build otherwise; checked again here)
expect "C7 every function that cancels a booking now records a cause" \
  "$(q "select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace and s.nspname = 'public' where p.prokind = 'f' and pg_get_functiondef(p.oid) ~* 'update\s+bookings[^;]*status\s*=\s*''cancelled''' and pg_get_functiondef(p.oid) !~ 'cancelled_cause'")" "0"
expect "C8 the four paths and their causes" \
  "$(q "select string_agg(p.proname || ':' || (regexp_match(pg_get_functiondef(p.oid), 'cancelled_cause = (case when p_club_caused|''[a-z_]+'')'))[1], ' ' order by p.proname) from pg_proc p where p.proname in ('cancel_booking', 'club_cancel_booking', 'admin_platform_fault', 'delete_account_data')")" \
  "admin_platform_fault:'platform' cancel_booking:'player' club_cancel_booking:case when p_club_caused delete_account_data:'account_deleted'"
# S2b (review 10 Dec): the financial decision is taken when the booking is cancelled; a later change of the club's
# cut-off (or of anything else on the cancelled booking) does not change it
mk2() { q "insert into bookings (id, club_id, court_id, guest_name, start_at, end_at, status, source, created_by, price_usd, fee_usd)
           values ('$1', '$C', '$K', 'After $1', date_trunc('day', now()) + interval '$2 days 10 hours', date_trunc('day', now()) + interval '$2 days 11 hours',
                   'confirmed', 'staff', '$STAFF', 25, 0) returning 1" >/dev/null; }
A1=dddddddd-0000-4000-8000-0000000000b1; A2=dddddddd-0000-4000-8000-0000000000b2
q "update clubs set cancel_cutoff_hours = 6 where id = '$C' returning 1" >/dev/null
mk2 $A1 2; mk2 $A2 3
q "update bookings set cancel_cutoff_hours = 6 where id in ('$A1', '$A2') returning 1" >/dev/null
# A1: the player cancels 2 h before (inside the 6 h cut-off): late, owed. A2: 10 h before: not owed.
q "update bookings set status = 'cancelled', cancelled_cause = 'player', cancelled_at = start_at - interval '2 hours' where id = '$A1' returning 1" >/dev/null
q "update bookings set status = 'cancelled', cancelled_cause = 'player', cancelled_at = start_at - interval '10 hours' where id = '$A2' returning 1" >/dev/null
expect "D1 decided at cancellation: 2 h before a 6 h cut-off is owed; 10 h before is not" "$(money $A1) $(money $A2)" "true/2500/2500 false/0/0"
q "update clubs set cancel_cutoff_hours = 1 where id = '$C' returning 1" >/dev/null
expect "D2 the club lowers its cut-off to 1 h afterwards: the late one stays owed (no forgiveness by a later rule)" "$(money $A1)" "true/2500/2500"
q "update clubs set cancel_cutoff_hours = 12 where id = '$C' returning 1" >/dev/null
expect "D3 the club raises it to 12 h afterwards: the early one stays not owed (no debt from a later rule)" "$(money $A2)" "false/0/0"
q "update bookings set guest_name = 'Renamed', cancel_owes = not cancel_owes where id in ('$A1', '$A2') returning 1" >/dev/null
expect "D4 editing a cancelled booking (even writing the decision column) keeps the decision" "$(money $A1) $(money $A2)" "true/2500/2500 false/0/0"
expect "D5 the cancellations before 0141 still have no decision (never debt)" "$(q "select count(*) from bookings where id::text like 'dddddddd-0000-4000-8000-00000000000_' and cancel_owes is null")" "4"
echo; echo "$n checks, $f failed"
[ "$f" = 0 ] && echo "CANCEL CAUSE: PASS" || { echo "CANCEL CAUSE: FAIL"; exit 1; }
