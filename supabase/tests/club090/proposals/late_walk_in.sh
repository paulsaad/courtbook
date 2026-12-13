#!/usr/bin/env bash
# PROPOSAL G-17a (13 Dec) test: docs/club/090/proposals/G-17a-late-walk-in.sql applied to a scratch copy of club090.
# Not part of the release qualification (this folder is not run by the matrix). LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/proposals/late_walk_in.sh
# The scratch club's time zone is set so that its local time now is between 20:00 and 23:59: the same club day then
# has played hours more than 2 hours ago on every run, whatever the real time.
set -u
cd "$(dirname "$0")/../../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_late
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | tail -1; }
as() { local o; o=$(mktemp); $PSQL -X -q -At -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false), set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated')::text, false)" -c "$2" > "$o" 2>&1; if grep -q ERROR "$o"; then grep -m1 -oE 'ERROR: +[a-z_]+' "$o" | awk '{print $2}'; else tail -1 "$o"; fi; rm -f "$o"; }
CED=c9000000-0000-4000-8000-0000000c0001; OWN=c9000000-0000-4000-8000-00000000a001; MGR=c9000000-0000-4000-8000-00000000a002
REC=c9000000-0000-4000-8000-00000000a003; ADM=c9000000-0000-4000-8000-00000000a005
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -f docs/club/090/proposals/G-17a-late-walk-in.sql >/dev/null || { echo "SETUP: proposal does not apply"; exit 2; }
# a whole-hour UTC offset that puts the club at 20:xx–23:xx local now (Etc/GMT-N is UTC+N)
H=$(date -u +%H); N=$(( (21 - 10#$H + 24) % 24 )); [ $N -gt 12 ] && N=$((N - 24)); TZN=$([ $N -ge 0 ] && echo "Etc/GMT-$N" || echo "Etc/GMT+$((-N))")
q "update clubs set timezone = '$TZN' where id = '$CED'" >/dev/null
q "delete from club_date_hours where club_id = '$CED'; delete from club_weekly_hours where club_id = '$CED'; update clubs set open_time = '06:00', close_time = '23:59' where id = '$CED'" >/dev/null
LOCAL=$(q "select to_char(now() at time zone '$TZN', 'HH24:MI')")
COURT=$(q "select id from courts where club_id = '$CED' and active order by sort limit 1"); COURT2=$(q "select id from courts where club_id = '$CED' and active order by sort offset 1 limit 1")
at() { echo "((now() at time zone '$TZN')::date + time '$1') at time zone '$TZN'"; }   # today, club time
q "delete from bookings where court_id in ('$COURT', '$COURT2') and start_at >= $(at 12:00) and start_at < $(at 18:00)" >/dev/null
echo "     club time now $LOCAL ($TZN)"
LW() { as "$1" "select booking_id || ' ' || replayed from staff_book_late('$CED', '${5:-$COURT}', $(at $2), $(at $3), 'Outage Guest', '+96170555111', 'outage', '$4')"; }
R1=00000000-0000-4000-8000-0000000017a1
out=$(LW $MGR 14:00 15:00 $R1); B1=${out% *}
chk "L1 a manager enters a walk-in played at 14:00 today (beyond the 2-hour window)" "$([[ "$B1" =~ ^[0-9a-f-]{36}$ ]] && echo ${out#* } || echo "$out")" false
chk "L2 ...priced like a walk-in, confirmed, staff source, recorded by her" "$(q "select status || ' ' || source || ' ' || (price_usd > 0) || ' ' || (created_by = '$MGR') from bookings where id = '$B1'")" "confirmed staff true true"
chk "L3 ...and audited: late_walk_in, rank, the booking, the reason code, the request" "$(q "select actor_rank || ' ' || (ref = '$B1') || ' ' || reason || ' ' || (request_id = '$R1') from club_access_log where action = 'late_walk_in' and club_id = '$CED'")" "manager true outage true"
chk "L4 the same request again: the same booking, once" "$(LW $MGR 14:00 15:00 $R1) $(q "select count(*) from bookings where court_id = '$COURT' and start_at = $(at 14:00) and status = 'confirmed'")" "$B1 true 1"
chk "L5 the same request id with other details: refused (request_conflict)" "$(LW $MGR 15:00 16:00 $R1)" request_conflict
chk "L6 an overlapping late entry: refused by the exclusion constraint (slot_taken)" "$(LW $MGR 14:30 15:30 $(cat /proc/sys/kernel/random/uuid))" slot_taken
chk "L7 a receptionist: refused" "$(LW $REC 16:00 17:00 $(cat /proc/sys/kernel/random/uuid))" forbidden
chk "L8 a platform admin (not a member): refused" "$(LW $ADM 16:00 17:00 $(cat /proc/sys/kernel/random/uuid))" forbidden
q "insert into account_suspensions (profile_id, reason, suspended_by) values ('$MGR', 'test', '$ADM')" >/dev/null
chk "L9 a suspended manager: refused (F-R1/R-2 bar)" "$(LW $MGR 16:00 17:00 $(cat /proc/sys/kernel/random/uuid))" forbidden
q "delete from account_suspensions where profile_id = '$MGR'" >/dev/null
chk "L10 yesterday: refused (not_today)" "$(as $OWN "select booking_id from staff_book_late('$CED', '$COURT', $(at 14:00) - interval '1 day', $(at 15:00) - interval '1 day', 'X', null, 'outage', gen_random_uuid())")" not_today
NOWH=$(q "select to_char(date_trunc('hour', now() at time zone '$TZN') - interval '1 hour', 'HH24:MI')")
chk "L11 a start within the last 2 hours: refused (use_walk_in: the normal desk path)" "$(as $OWN "select booking_id from staff_book_late('$CED', '$COURT', $(at $NOWH), $(at $NOWH) + interval '1 hour', 'X', null, 'outage', gen_random_uuid())")" use_walk_in
chk "L12 a free-text reason: refused (bad_reason)" "$(as $OWN "select booking_id from staff_book_late('$CED', '$COURT2', $(at 13:00), $(at 14:00), 'X', null, 'power cut at the club', gen_random_uuid())")" bad_reason
# money: the late booking is paid at the desk like any other, into today's drawer; the drawer and the day reconcile
as $MGR "select open_cash_session('$CED', 0)" >/dev/null
OUT=$(q "select outstanding_cents from booking_money('$B1')"); REV=$(q "select count(*) from club_ledger where booking_id = '$B1'")
P=$(as $MGR "select count(*) from record_reception_payment('$B1', $OUT, 'cash', gen_random_uuid(), $OUT, $REV)")
chk "L13 the late booking is paid in cash at the desk (normal call)" "$P" 1
chk "L14 ...nothing left owed; the payment sits in the manager's open drawer, on today's club day" \
  "$(q "select m.outstanding_cents || ' ' || (l.session_id = s.id) || ' ' || ((l.recorded_at at time zone '$TZN')::date = (now() at time zone '$TZN')::date) from booking_money('$B1') m, club_ledger l, cash_sessions s where l.booking_id = '$B1' and s.club_id = '$CED' and s.opened_by = '$MGR' and s.closed_at is null")" "0 true true"
echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "LATE WALK-IN (PROPOSAL G-17a): PASS" || echo "LATE WALK-IN (PROPOSAL G-17a): FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
