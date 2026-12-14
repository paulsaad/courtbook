#!/usr/bin/env bash
# Draft 0147: per-staff daily close, reconciled against the club's own report. Scratch copy of club090. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/staff_close.sh        (SRC=<built db>)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_close_t
. supabase/tests/lib/mutate.sh   # review of #441 at 84c9c0d6: a planted defect that does not apply stops the suite
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement|^DETAIL' | { o=$(cat); e=$(echo "$o" | grep -m1 '^ERR '); [ -n "$e" ] && echo "$e" || echo "$o" | tail -1; }; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
CED=c9000000-0000-4000-8000-0000000c0001
OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002; REC=c9000000-0000-4000-8000-00000000a003
OTH=c9000000-0000-4000-8000-00000000a004; PLY=c9000000-0000-4000-8000-00000000a006
TODAY=$(q "select (now() at time zone 'Asia/Beirut')::date")
row() {   # person: cash|card|voids|waivers|adjustments|entries|drawers|open|float|expected|counted|difference
  as $OWN "select concat_ws('|', cash_cents, card_cents, voids_cents, waivers_cents, adjustments_cents, entries, drawers, drawers_open, float_cents,
                   coalesce(expected_cents, 0), coalesce(counted_cents, 0), coalesce(difference_cents, 0)) from club_staff_close('$CED', '$TODAY') where profile_id = '$1'"; }
dlt() { python3 -c 'import sys; a=[int(x) for x in (sys.argv[1] or "0|0|0|0|0|0|0|0|0|0|0|0").split("|")]; b=[int(x) for x in sys.argv[2].split("|")]; print("|".join(str(y-x) for x,y in zip(a,b)))' "$1" "$2"; }
owing() { q "select b.id from bookings b cross join lateral booking_money(b.id) m where b.club_id = '$CED' and m.outstanding_cents >= $1 and m.paid_cents = 0 and not m.paid_online
               and not exists (select 1 from club_ledger l where l.booking_id = b.id) and b.id <> all(string_to_array('${USED:-}', ' ')::uuid[]) order by b.start_at limit 1"; }
# record_reception_payment's 'seen' arguments are read as the caller here only through definer functions: read them as admin
pay() { local o v; o=$(q "select outstanding_cents from booking_money('$2')"); v=$(q "select count(*) from club_ledger where booking_id = '$2'")
  as $1 "select entry_id from record_reception_payment('$2', $3, '$4', gen_random_uuid(), $o, $v)"; }

R0=$(row $REC); M0=$(row $MAN); O0=$(row $OWN)
q "update cash_sessions set closed_at = now(), counted_cents = 0, expected_cents = 0, difference_note = 'test' where opened_by = '$REC' and closed_at is null" >/dev/null
S=$(as $REC "select open_cash_session('$CED', 2000)")
X=$(owing 1000); USED="$X"; Y=$(owing 500); USED="$USED $Y"; Z=$(owing 700); USED="$USED $Z"; W=$(owing 300)
pay $REC $X 1000 cash >/dev/null; E=$(pay $REC $Y 500 card); pay $MAN $Z 700 card >/dev/null
as $REC "select void_reception_payment($E, 'wrong card', gen_random_uuid())" >/dev/null
as $OWN "select owner_money_entry('$W', 'waiver', 300, null, 'goodwill', gen_random_uuid())" >/dev/null
as $OWN "select owner_money_entry('$W', 'adjustment', -200, null, 'price correction', gen_random_uuid())" >/dev/null
as $REC "select close_cash_session('$S', 3000, null)" >/dev/null

echo "== the day's close, person by person (changes made by this test, against the rows before it)"
chk "C1 receptionist: cash +1000, card 0 (500 then voided), voids -500, 3 entries, one drawer (float 2000, expected 3000, counted 3000, difference 0)" \
  "$(dlt "$R0" "$(row $REC)")" "1000|0|-500|0|0|3|1|0|2000|3000|3000|0"
chk "C2 manager: card +700, one entry, no drawer" "$(dlt "$M0" "$(row $MAN)")" "0|700|0|0|0|1|0|0|0|0|0|0"
chk "C3 owner: waiver 300, adjustment -200, two entries; no cash or card" "$(dlt "$O0" "$(row $OWN)")" "0|0|0|300|-200|2|0|0|0|0|0|0"
chk "C4 the rows add up to the club's own report for the day (cash, card, refunds, waivers, adjustments)" \
  "$(as $OWN "select club_staff_close_check('$CED', '$TODAY')->>'reconciled'")" "true"

echo "== who sees what"
chk "P1 a receptionist sees only their own row, today only" \
  "$(as $REC "select count(*) || '/' || bool_and(profile_id = '$REC') from club_staff_close('$CED', '$TODAY')") $(as $REC "select count(*) from club_staff_close('$CED', '$TODAY'::date - 1)")" "1/true ERR forbidden"
chk "P2 a manager sees everyone today and back to the 92nd day (D-M1 decided 11 Dec: 93 club days, as owners); the 93rd back: outside_money_window (WS3; the owner reads it, P3)" \
  "$(as $MAN "select count(*) >= 3 from club_staff_close('$CED', '$TODAY')") $(as $MAN "select count(*) >= 0 from club_staff_close('$CED', '$TODAY'::date - 92)") $(as $MAN "select count(*) from club_staff_close('$CED', '$TODAY'::date - 93)")" "t t ERR outside_money_window"
q "insert into app_settings (key, value) values ('club090.manager_money_days', '2') on conflict (key) do update set value = excluded.value" >/dev/null
chk "P2b the window is the setting's: at 2 days a manager's third day back is refused (then the setting is removed again)" \
  "$(as $MAN "select count(*) from club_staff_close('$CED', '$TODAY'::date - 2)")" "ERR outside_money_window"
q "delete from app_settings where key = 'club090.manager_money_days'" >/dev/null
chk "P3 an owner: any past day (WS3, D-M1: older history is the owner's), the 94th back and a year back included; the future: bad_range" \
  "$(as $OWN "select count(*) >= 0 from club_staff_close('$CED', '$TODAY'::date - 92)") $(as $OWN "select count(*) >= 0 from club_staff_close('$CED', '$TODAY'::date - 93)") $(as $OWN "select count(*) >= 0 from club_staff_close('$CED', '$TODAY'::date - 365)") $(as $OWN "select count(*) from club_staff_close('$CED', '$TODAY'::date + 1)")" "t t t ERR bad_range"
chk "P4 another club's staff, a player: forbidden; the check: managers and owners only" \
  "$(as $OTH "select count(*) from club_staff_close('$CED', '$TODAY')") $(as $PLY "select count(*) from club_staff_close('$CED', '$TODAY')") $(as $REC "select club_staff_close_check('$CED', '$TODAY')")" "ERR forbidden ERR forbidden ERR forbidden"

echo "== staff who left, the club's midnight"
as $OWN "select club_remove_member('$CED', '$MAN')" >/dev/null
chk "F1 the manager removed afterwards: still listed by name, current_member false, the day still reconciles" \
  "$(as $OWN "select current_member::text from club_staff_close('$CED', '$TODAY') where profile_id = '$MAN'") $(as $OWN "select club_staff_close_check('$CED', '$TODAY')->>'reconciled'")" "false true"
q "insert into club_staff (club_id, profile_id, role) values ('$CED', '$MAN', 'manager')" >/dev/null
Y2=$(q "select ('$TODAY'::date - 1)::text")
V=$(owing 50)
q "insert into club_ledger (club_id, booking_id, kind, method, amount_cents, currency, recorded_by, recorded_at, request_id)
   values ('$CED', '$V', 'payment', 'card', 11, 'USD', '$REC', ('$Y2'::date + time '23:59:59') at time zone 'Asia/Beirut', gen_random_uuid()),
          ('$CED', '$V', 'payment', 'card', 13, 'USD', '$REC', ('$TODAY'::date + time '00:00:00') at time zone 'Asia/Beirut', gen_random_uuid())" >/dev/null
chk "F2 one second either side of the club's midnight: yesterday's row and today's row each get theirs; both days reconcile" \
  "$(as $OWN "select club_staff_close_check('$CED', '$Y2')->>'reconciled'") $(as $OWN "select club_staff_close_check('$CED', '$TODAY')->>'reconciled'") $(dlt "$R0" "$(row $REC)" | cut -d'|' -f2)" "true true 13"

echo "== negative control: a close that drops the people who left must be caught by the check"
as $OWN "select club_remove_member('$CED', '$MAN')" >/dev/null
CONTROL=builtin-N1 mutate_fn $T 'club_staff_close(uuid,date)' 'where r >= 2 or w.pid = auth.uid()' 'where (r >= 2 or w.pid = auth.uid()) and cs.role is not null'
mutation_required   # (no CONTROL here: the N1 defect is always planted; mutate_fn stops the suite if it cannot be)
chk "N1 CONTROL (former staff dropped from the rows): the check says not reconciled" "$(as $OWN "select club_staff_close_check('$CED', '$TODAY')->>'reconciled'")" "false"

echo
echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "STAFF CLOSE: PASS" || echo "STAFF CLOSE: FAIL"
[ $fails = 0 ]
