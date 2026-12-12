#!/usr/bin/env bash
# A walk-in guest's removal request (club_remove_guest_details, 0151), the ledger's and access log's one privacy change,
# the free-text redaction, money after a removal, and the 400-day retention run. Scratch copy of club090. LOCAL ONLY.
#   I  identity (campaign IV, WS1): bookings are selected one by one; a shared name, a shared phone, a typo, Arabic or
#      Latin digits, a changed number, several bookings, another club, a closed account, an earlier removal
#   G  what goes and what stays; who may; refusals; the request recorded without free text (WS3)
#   F  money on a removed booking (WS4): corrections with a reviewed reason only; amounts, links, drawers, reports kept
#   X  redaction of a drawer note, a ledger reason, an access-log reason (WS3); the append-only rules otherwise
#   R  retention: club_retention_maintenance (the worker's step), batched, recorded, service role only
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/privacy.sh
#   CONTROL=noflag  the ledger trigger without its redaction branch → G2 must FAIL (the erasure cannot happen)
#   CONTROL=wide    the ledger trigger accepts ANY change under the flag → L2 must FAIL
#   CONTROL=byname  the removal widened to every booking with the same name and phone (the round-2 design) → I1 must FAIL
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_privacy
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | { o=$(cat); e=$(echo "$o" | grep -m1 '^ERR '); [ -n "$e" ] && echo "$e" | cut -c1-60 || echo "$o" | tail -1; }; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
redef() { q "do \$\$ declare d text := pg_get_functiondef('$1'::regproc); begin if position(\$x\$$2\$x\$ in d) = 0 then raise exception 'control text not found'; end if; execute replace(d, \$x\$$2\$x\$, \$x\$$3\$x\$); end \$\$"; }
case "${CONTROL:-}" in
  noflag) redef club_ledger_immutable "if tg_op = 'UPDATE' and current_setting" "if false and current_setting" ;;
  wide)   redef club_ledger_immutable "and (to_jsonb(new) - 'reason') = (to_jsonb(old) - 'reason')" "and true" ;;
  byname) redef club_remove_guest_details "select array_agg(distinct x order by x) into ids from unnest(p_bookings) x where x is not null;" \
            "select array_agg(distinct b2.id order by b2.id) into ids from bookings b1 join bookings b2 on b2.club_id = b1.club_id and b2.player_id is null and lower(btrim(b2.guest_name)) = lower(btrim(b1.guest_name)) and coalesce(phone_digits(b2.guest_phone), '') = coalesce(phone_digits(b1.guest_phone), '') and b2.customer_removed_at is null where b1.id = any(p_bookings); p_bookings := ids;" ;;
  '') ;; *) echo "unknown control"; exit 2 ;;
esac
OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002; REC=c9000000-0000-4000-8000-00000000a003
OTH=c9000000-0000-4000-8000-00000000a004; ADM=c9000000-0000-4000-8000-00000000a005; PLY=c9000000-0000-4000-8000-00000000a006
CED=c9000000-0000-4000-8000-0000000c0001; TRI=c9000000-0000-4000-8000-0000000c0002
q "update app_settings set value = 'refused' where key = 'club090.admin_club_changes'" >/dev/null
COLS=$(q "select string_agg(quote_ident(column_name), ', ' order by ordinal_position) from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and is_generated = 'NEVER'")
SRCB=$(q "select id from bookings where club_id = '$CED' and status = 'confirmed' and price_usd is not null and source = 'staff' limit 1")
K=$(q "select id from courts where club_id = '$CED' and active order by sort limit 1"); KT=$(q "select id from courts where club_id = '$TRI' and active order by sort limit 1")
mk() {  # <name> <phone or empty> <days from today> [club court]: a walk-in guest's confirmed booking at 06:00 (server work)
  local ph; [ -n "$2" ] && ph="'$2'" || ph=null
  q "set session_replication_role = replica; insert into bookings ($COLS) select $COLS from (select (jsonb_populate_record(null::bookings, to_jsonb(b) - 'period' || jsonb_build_object(
      'id', gen_random_uuid(), 'club_id', '${4:-$CED}', 'court_id', '${5:-$K}', 'player_id', null, 'guest_name', '$1', 'guest_phone', $ph, 'source', 'staff', 'status', 'confirmed', 'cancelled_at', null,
      'start_at', ((current_date + $3) + time '06:00') at time zone 'Asia/Beirut', 'end_at', ((current_date + $3) + time '07:00') at time zone 'Asia/Beirut',
      'created_at', now() - interval '500 days'))).* from bookings b where b.id = '$SRCB') x returning id"; }
led() {  # <booking> <kind> <cents> <reason or null> [voids id]: one ledger row (server work)
  q "insert into club_ledger (club_id, booking_id, kind, method, amount_cents, recorded_by, request_id, reason, voids_id)
     values ((select club_id from bookings where id = '$1'), '$1', '$2', 'cash', $3, '$REC', gen_random_uuid(), $4, ${5:-null}) returning id"; }
settle() {  # <booking> <a name for the reasons>: paid in full, with a void whose reason names the guest on the way
  local due e; due=$(q "select due_cents from booking_money('$1')")
  e=$(led "$1" payment "$due" null); led "$1" void "-$due" "'$2 paid twice'" "$e" >/dev/null; led "$1" payment "$due" "'cash from $2'" >/dev/null; }
note() { as $REC "select add_booking_note('$1', '$2', gen_random_uuid())" >/dev/null; }
RM() {  # <who> <reason code> <booking ids...>: the removal of exactly those bookings
  local who=$1 why=$2; shift 2; local arr; arr=$(printf "'%s'," "$@"); as $who "select club_remove_guest_details('$CED', array[${arr%,}]::uuid[], '$why', 'seen_in_person', gen_random_uuid())"; }
DETAILS() { q "select coalesce(guest_name, '-') || '|' || coalesce(guest_phone, '-') || '|' || (customer_removed_at is not null) from bookings where id = '$1'"; }
NOTES() { q "select count(*) from booking_notes where booking_id = '$1' and body is not null"; }

# guests who share a name, a phone or both; every booking settled, every booking with a note whose text names them
A1=$(mk "Sami Test" "" -30); A2=$(mk "Sami Test" "" -29)                                    # two unrelated people, no phone
B1=$(mk "Rania Haddad" "+961 3 555 777" -28); B2=$(mk "Rania Haddad" "+961 70 111 222" -27)  # same name, other numbers
F1=$(mk "Karim Saad" "+961 3 999 111" -26); F2=$(mk "Lina Saad" "+961 3 999 111" -25)       # a family phone
T1=$(mk "Nour Khalil" "+961 71 444 555" -24); T2=$(mk "Nour Kalil" "+961 71 444 555" -23)   # a typo, the same person
P1=$(mk "Omar Test" "٠٣ ٥٥٥ ٨٨٨" -22); P2=$(mk "Omar Test" "03 555 888" -21)                # Arabic-Indic and Latin digits
C1=$(mk "Hadi Test" "03 222 333" -20); C2=$(mk "Hadi Test" "03 444 555" -19)                # a changed number
M1=$(mk "Sami Test" "" -18 $TRI $KT)                                                         # another club
for b in $A1 $A2 $B1 $B2 $F1 $F2 $T1 $T2 $P1 $P2 $C1 $C2; do settle $b "guest of $b"; note $b "note for $b"; done
EVERY="'$A1','$A2','$B1','$B2','$F1','$F2','$T1','$T2','$P1','$P2','$C1','$C2'"
REMOVED="'$A1','$B1','$F1','$T1','$T2','$P1','$P2','$C1','$C2'"
# a fingerprint of a set of bookings' identifying details: names, phones, note text, ledger reasons
IDENT() { q "select md5(string_agg(x, '|' order by x)) from (
  select id::text || coalesce(guest_name, '') || coalesce(guest_phone, '') x from bookings where id in ($1)
  union all select booking_id::text || coalesce(body, '') from booking_notes where booking_id in ($1)
  union all select booking_id::text || coalesce(reason, '') from club_ledger where booking_id in ($1)) z"; }
LEDGER_SUM() { q "select md5(string_agg((to_jsonb(l) - 'reason')::text, '' order by l.id)) from club_ledger l where l.booking_id in ($EVERY)"; }
REPORT_SUM() { as $OWN "select md5(string_agg(to_jsonb(r)::text, '' order by r.day)) from club_period_report('$CED', current_date - 35, current_date) r"; }
L0=$(LEDGER_SUM); RP0=$(REPORT_SUM)

echo "== I. identity: only the ticked bookings, never by name or phone"
OTHERS1="'$A2','$B1','$B2','$F1','$F2','$T1','$T2','$P1','$P2','$C1','$C2'"; O1=$(IDENT "$OTHERS1")
R=$(RM $MAN asked_at_desk $A1)
chk "I1 two unrelated people called Sami Test, no phone: removing one leaves the other's name, notes and reasons exactly as they were" \
  "$(echo "$R" | grep -o '"bookings": 1') $(DETAILS $A1) $(DETAILS $A2) $(NOTES $A2) $([ "$(IDENT "$OTHERS1")" = "$O1" ] && echo others-intact)" \
  '"bookings": 1 Removed customer|-|true Sami Test|-|false 1 others-intact'
O2=$(IDENT "'$B2'"); RM $MAN asked_by_phone $B1 >/dev/null
chk "I2 the same name with another number: the other Rania is untouched" "$(DETAILS $B1 | cut -d'|' -f3) $([ "$(IDENT "'$B2'")" = "$O2" ] && echo intact)" "true intact"
RM $MAN asked_at_desk $F1 >/dev/null
chk "I3 a family phone: Karim's removal leaves Lina (same number) untouched" "$(DETAILS $F1 | cut -d'|' -f2,3) $(DETAILS $F2)" "-|true Lina Saad|+961 3 999 111|false"
chk "I4 a typo (Nour Khalil / Nour Kalil, one person): both ticked, both removed in one request" "$(RM $MAN asked_at_desk $T1 $T2 | grep -o '"bookings": 2') $(DETAILS $T2 | cut -d'|' -f3)" '"bookings": 2 true'
chk "I5 Arabic-Indic and Latin digits of one number: both ticked, both removed" "$(RM $OWN asked_by_email $P1 $P2 | grep -o '"bookings": 2')" '"bookings": 2'
chk "I6 a changed number (one person, two numbers): both ticked, both removed" "$(RM $MAN asked_at_desk $C1 $C2 | grep -o '"bookings": 2')" '"bookings": 2'
chk "I7 another club's booking ticked at Cedars: not_found, nothing changed (Tripoli's Sami stays)" "$(RM $MAN asked_at_desk $M1) $(DETAILS $M1)" "ERR not_found Sami Test|-|false"
CLOSED=$(q "select id from bookings where club_id = '$CED' and player_id is not null and source = 'app' and end_at < now() limit 1")
q "update bookings set player_id = null, guest_name = 'Former player', guest_phone = null where id = '$CLOSED'" >/dev/null   # the account-closure step
chk "I8 a closed account's booking: use_account_deletion; an earlier removal: already_removed; a selection mixing one with a valid booking changes nothing" \
  "$(RM $MAN asked_at_desk $CLOSED) $(RM $MAN asked_at_desk $A1) $(RM $MAN asked_at_desk $A2 $A1) $(DETAILS $A2)" \
  "ERR use_account_deletion ERR already_removed ERR already_removed Sami Test|-|false"
chk "I9 an empty selection, a repeated id: bad_selection; a reason outside the list: bad_removal_reason" \
  "$(as $MAN "select club_remove_guest_details('$CED', array[]::uuid[], 'asked_at_desk', 'seen_in_person', gen_random_uuid())") $(RM $MAN asked_at_desk $A2 $A2) $(RM $MAN 'Sami asked me' $A2)" \
  "ERR bad_selection ERR bad_selection ERR bad_removal_reason"
chk "I10 the bookings never ticked keep their details, here and at Tripoli" \
  "$(q "select count(*) from bookings where id in ('$A2','$B2','$F2','$M1') and customer_removed_at is null") $(NOTES $A2)$(NOTES $B2)$(NOTES $F2)" "4 111"

echo "== G. what goes, what stays, who may"
chk "G1 refused: a receptionist, another club's staff, a player (forbidden); no request id" \
  "$(RM $REC asked_at_desk $A2) $(RM $OTH asked_at_desk $A2) $(RM $PLY asked_at_desk $A2) $(as $MAN "select club_remove_guest_details('$CED', array['$A2']::uuid[], 'asked_at_desk', 'seen_in_person', null)")" \
  "ERR forbidden ERR forbidden ERR forbidden ERR request_required"
chk "G2 every removed booking: name 'Removed customer', no phone, marked; no note text; every ledger reason '[removed on request]'" \
  "$(q "select count(*) from bookings where id in ($REMOVED) and guest_name = 'Removed customer' and guest_phone is null and customer_removed_at is not null") $(q "select count(*) from booking_notes where booking_id in ($REMOVED) and body is not null") $(q "select count(*) from club_ledger where booking_id in ($REMOVED) and reason is not null and reason <> '[removed on request]'")" \
  "9 0 0"
chk "G3 money untouched: every ledger amount, kind, method, timestamp, request id and void link identical; the owner's report identical" \
  "$([ "$(LEDGER_SUM)" = "$L0" ] && echo same) $([ "$(REPORT_SUM)" = "$RP0" ] && echo same)" "same same"
LEAK=$($PSQL -X -q -At -d $T -c "do \$\$ declare r record; k int; tot int := 0; begin
  for r in select table_name t, column_name c from information_schema.columns where table_schema = 'public' and data_type in ('text', 'character varying', 'jsonb')
             and table_name in (select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE') loop
    execute format('select count(*) from %I where %I::text ~* %L or regexp_replace(translate(%I::text, %L, %L), ''[^0-9]'', '''', ''g'') ~ %L', r.t, r.c,
      '(nour khalil|nour kalil|omar test|hadi test|karim saad)', r.c, '٠١٢٣٤٥٦٧٨٩', '0123456789', '(71444555|3555888|3222333|3444555|3555777)') into k;
    if k > 0 then raise notice 'leak %.%: %', r.t, r.c, k; tot := tot + k; end if;
  end loop; raise notice 'total %', tot; end \$\$" 2>&1 | grep -oE 'leak [^ ]+|total [0-9]+' | tr '\n' ' ')
chk "G4 the removed people's names and numbers are in no text column of any table" "$LEAK" "total 0 "
chk "G5 each request: a reason code and a reference the database made (RR-<date>-<n>), the booking ids, no free-text column; the access log carries the reference" \
  "$(q "select count(*) from customer_removal_requests where reference ~ '^RR-[0-9]{8}-[0-9]+$' and reason_code = any (removal_reason_codes())") $(q "select count(*) from club_access_log l join customer_removal_requests r on r.reference = l.reason where l.action = 'customer_details_removed'") $(q "select count(*) from information_schema.columns where table_name = 'customer_removal_requests' and data_type = 'text' and column_name not in ('reference', 'reason_code', 'identity_check', 'processed_by_rank')")" \
  "6 6 0"
RQ=$(q "select gen_random_uuid()"); G9=$(mk "Ziad Test" "03 101 202" -17); settle $G9 "guest of G9"; note $G9 "note for G9"
FIRSTREF=$(as $MAN "select r->>'reference' from club_remove_guest_details('$CED', array['$G9']::uuid[], 'asked_at_desk', 'seen_in_person', '$RQ') r")
chk "G6 the same request again (a lost response): its first answer, replayed; the same id for another selection or person: request_conflict" \
  "$(as $MAN "select (r->>'replayed') || ' ' || (r->>'reference' = '$FIRSTREF') from club_remove_guest_details('$CED', array['$G9']::uuid[], 'asked_at_desk', 'seen_in_person', '$RQ') r") $(as $OWN "select club_remove_guest_details('$CED', array['$G9']::uuid[], 'asked_at_desk', 'seen_in_person', '$RQ')") $(as $MAN "select club_remove_guest_details('$CED', array['$A2']::uuid[], 'asked_at_desk', 'seen_in_person', '$RQ')")" \
  "true true ERR request_conflict ERR request_conflict"
GU=$(mk "Upcoming Test" "03 303 404" 3); GO=$(mk "Owing Test" "03 505 606" -16)
chk "G7 refused while a ticked booking is still ahead (has_upcoming_bookings) or owes money (money_open); nothing changed" \
  "$(RM $MAN asked_at_desk $GU) $(RM $MAN asked_at_desk $GO) $(DETAILS $GO | cut -d'|' -f3)" "ERR has_upcoming_bookings ERR money_open false"
chk "G8 MatchSlot (an admin, not a member) may process a request that reached the platform; recorded as admin; the owner lists the requests, a receptionist cannot" \
  "$(RM $ADM asked_through_matchslot $A2 | grep -o '"bookings": 1') $(q "select processed_by_rank from customer_removal_requests where booking_ids = array['$A2']::uuid[]") $(as $OWN "select count(*) from club_removal_requests('$CED')") $(as $REC "select count(*) from club_removal_requests('$CED')")" \
  '"bookings": 1 admin 8 ERR forbidden'

echo "== F. money on a removed booking (WS4): new ledger rows carry a listed reason or none"
chk "F1 any new ledger row on a removed booking (even written by server work) with a free-text reason is refused; a listed reason is accepted" \
  "$(led $B1 adjustment 0 "'Rania Haddad again'" | cut -c1-36) $(led $B1 adjustment 0 "'charged twice'" | grep -c '^[0-9]')" "ERR reason_not_allowed_after_removal 1"
PAY=$(q "select max(id) from club_ledger where booking_id = '$C1' and kind = 'payment' and voids_id is null and id not in (select voids_id from club_ledger where voids_id is not null)")
chk "F2 a receptionist's void on a removed booking: free text refused, a listed reason recorded (the void links to its payment)" \
  "$(as $REC "select void_reception_payment($PAY, 'Hadi paid by card', gen_random_uuid())" | cut -c1-36) $(as $REC "select void_reception_payment($PAY, 'wrong method', gen_random_uuid()) is not null") $(q "select count(*) from club_ledger where voids_id = $PAY")" \
  "ERR reason_not_allowed_after_removal t 1"
chk "F3 an owner's adjustment and waiver: free text refused, listed reasons recorded" \
  "$(as $OWN "select 1 from owner_money_entry('$C1', 'adjustment', 50, null, 'Hadi again', gen_random_uuid())" | cut -c1-36) $(as $OWN "select (owner_money_entry('$C1', 'adjustment', 50, null, 'price correction', gen_random_uuid())) is not null") $(as $OWN "select 1 from owner_money_entry('$C1', 'waiver', 50, null, 'for Hadi', gen_random_uuid())" | cut -c1-36) $(as $OWN "select (owner_money_entry('$C1', 'waiver', 50, null, 'goodwill', gen_random_uuid())) is not null")" \
  "ERR reason_not_allowed_after_removal t ERR reason_not_allowed_after_removal t"
chk "F4 no removed booking's ledger reason holds anything but the redaction text or a listed reason" \
  "$(q "select count(*) from club_ledger where booking_id in ($REMOVED) and reason is not null and reason <> '[removed on request]' and not (lower(reason) = any (ledger_reason_codes()))")" "0"
chk "F5 the money of every booking is still counted (booking_money answers for all 12; none lost)" \
  "$(q "select count(*) from bookings b cross join lateral booking_money(b.id) m where b.id in ($EVERY) and m.due_cents is not null") $(q "select count(*) from bookings where id in ($EVERY) and status = 'confirmed'")" "12 12"

echo "== X. redacting a free text that should not hold a name (WS3)"
S=$(q "insert into cash_sessions (club_id, opened_by, float_cents, opened_at, closed_at, counted_cents, expected_cents, difference_note) values ('$CED', '$REC', 0, now() - interval '3 days', now() - interval '3 days' + interval '8 hours', 0, 500, 'short 5 dollars, Rania owes it') returning id")
LOGID=$(q "insert into club_access_log (actor, actor_rank, club_id, action, reason) values ('$OWN', 'owner', '$CED', 'admin_access', 'Rania Haddad called about her booking') returning id")
LE=$(q "select id from club_ledger where reason = 'cash from guest of $F2' limit 1")
chk "X1 the owner redacts a drawer note, an access-log reason and a ledger reason, one at a time; each recorded as text_redacted (kind and id only)" \
  "$(as $OWN "select club_redact_text('$CED', 'drawer_note', '$S', gen_random_uuid())") $(as $OWN "select club_redact_text('$CED', 'access_log_reason', '$LOGID', gen_random_uuid())") $(as $OWN "select club_redact_text('$CED', 'ledger_reason', '$LE', gen_random_uuid())") $(q "select count(*) from club_access_log where action = 'text_redacted' and reason !~* 'rania'") $(q "select count(*) from cash_sessions where difference_note ~* 'rania'")" \
  "redacted redacted redacted 3 0"
chk "X2 a manager cannot redact; an unknown kind: bad_kind; another club: forbidden" \
  "$(as $MAN "select club_redact_text('$CED', 'drawer_note', '$S', gen_random_uuid())") $(as $OWN "select club_redact_text('$CED', 'booking', '$S', gen_random_uuid())") $(as $OWN "select club_redact_text('$TRI', 'drawer_note', '$S', gen_random_uuid())" | cut -c1-14)" \
  "ERR forbidden ERR bad_kind ERR forbidden"
# Campaign IV (WS12): another club's rows named under the owner's OWN club id: not found, untouched
TB=$(q "set session_replication_role = replica; insert into bookings (club_id, court_id, guest_name, start_at, end_at, status, source, price_usd)
        select '$TRI', id, 'Tripoli guest', (current_date - 20 + time '04:00') at time zone 'Asia/Beirut', (current_date - 20 + time '05:00') at time zone 'Asia/Beirut', 'confirmed', 'staff', 10 from courts where club_id = '$TRI' limit 1 returning id" | head -1)
TL=$(q "insert into club_ledger (club_id, booking_id, kind, method, amount_cents, recorded_by, request_id, reason) values ('$TRI', '$TB', 'adjustment', null, 0, '$OWN', gen_random_uuid(), 'Tripoli text') returning id" | head -1)
TS=$(q "insert into cash_sessions (club_id, opened_by, float_cents, closed_at, counted_cents, expected_cents, difference_note) values ('$TRI', '$OWN', 0, now(), 0, 0, 'Tripoli note') returning id" | head -1)
chk "X4 the owner names another club's ledger row and drawer under her own club: not_found; their text untouched" \
  "$(as $OWN "select club_redact_text('$CED', 'ledger_reason', '$TL', gen_random_uuid())") $(as $OWN "select club_redact_text('$CED', 'drawer_note', '$TS', gen_random_uuid())") $(q "select reason from club_ledger where id = $TL") $(q "select difference_note from cash_sessions where id = '$TS'")" \
  "ERR not_found ERR not_found Tripoli text Tripoli note"
chk "X3 the access log stays append-only: without the flag no change at all; with it only the reason → the fixed text" \
  "$(q "update club_access_log set reason = '[removed on request]' where id = (select max(id) from club_access_log)") $(q "begin; set local club090.privacy_redaction = 'on'; update club_access_log set actor_rank = 'admin' where id = $LOGID; commit;") $(q "delete from club_access_log where id = $LOGID")" \
  "ERR access_log_append_only ERR access_log_append_only ERR access_log_append_only"

echo "== L. the ledger stays append-only"
E1=$(q "select id from club_ledger where booking_id = '$A1' order by id limit 1"); E2=$(q "select id from club_ledger where booking_id = '$A1' and reason = '[removed on request]' order by id limit 1")
chk "L1 without the flag: any change or delete refused (ledger_append_only), even the redaction text" \
  "$(q "update club_ledger set reason = '[removed on request]' where id = '$E1'") $(q "update club_ledger set amount_cents = 1 where id = '$E1'") $(q "delete from club_ledger where id = '$E1'")" \
  "ERR ledger_append_only ERR ledger_append_only ERR ledger_append_only"
chk "L2 with the flag: only reason → the fixed text; an amount, another text or a delete is still refused" \
  "$(q "begin; set local club090.privacy_redaction = 'on'; update club_ledger set amount_cents = amount_cents + 1 where id = '$E2'; commit;") $(q "begin; set local club090.privacy_redaction = 'on'; update club_ledger set reason = 'something else' where id = '$E2'; commit;") $(q "begin; set local club090.privacy_redaction = 'on'; delete from club_ledger where id = '$E2'; commit;")" \
  "ERR ledger_append_only ERR ledger_append_only ERR ledger_append_only"
chk "L3 no signed-in role can write the ledger at all (no UPDATE grant), with or without the flag" \
  "$(as $OWN "select set_config('club090.privacy_redaction', 'on', false); update club_ledger set reason = '[removed on request]' where id = '$E1'" | cut -c1-28)" "ERR permission denied for ta"

echo "== R. the 400-day retention run (the worker's step)"
OLD=$(mk "Old Guest" "+961 3 111 222" -420); OLD2=$(mk "Old Guest" "+961 3 111 222" -410)
for b in $OLD $OLD2; do q "insert into booking_notes (booking_id, club_id, body, length, created_by, request_id, created_at) values ('$b', '$CED', 'old note', 8, '$REC', gen_random_uuid(), now() - interval '410 days')" >/dev/null; done
chk "R1 signed in (even the owner or an admin): the run is refused" \
  "$(as $OWN "select club_retention_maintenance()" | cut -c1-28) $(as $ADM "select club_retention_maintenance()" | cut -c1-28)" "ERR permission denied for fu ERR permission denied for fu"
chk "R2 batched: one note per call with p_limit 1; then the rest; a run with nothing left erases 0" \
  "$(q "select club_retention_maintenance(1)->>'notes_purged'") $(q "select club_retention_maintenance(1)->>'notes_purged'") $(q "select club_retention_maintenance()->>'notes_purged'") $(q "select count(*) from booking_notes where booking_id in ('$OLD', '$OLD2') and body is null and purged_at is not null")" \
  "1 1 0 2"
chk "R3 recorded: the admin reads the health (fresh, no error, nothing overdue); a failure is recorded with its code only" \
  "$(as $ADM "select (h->>'stale') || ' ' || coalesce(h->>'last_error', 'none') || ' ' || (h->>'notes_overdue') from club_retention_health() h") $(q "select record_club_retention_failure('57014')") $(as $ADM "select club_retention_health()->>'last_error'")" \
  "false none 0  57014"

# Paul's P4 (12 Dec): reasonable identity verification, recorded as a code (never a document number or a name)
P4=$(mk "Pia Verify" "03 444 555" -33); settle $P4 "Pia"
chk "I11 no identity verification, or one outside the list: identity_not_verified, nothing changed; with one: removed, the code recorded" \
  "$(as $MAN "select club_remove_guest_details('$CED', array['$P4']::uuid[], 'asked_at_desk', null, gen_random_uuid())") $(as $MAN "select club_remove_guest_details('$CED', array['$P4']::uuid[], 'asked_at_desk', 'looked honest', gen_random_uuid())") $(DETAILS $P4 | cut -d'|' -f1) $(as $MAN "select club_remove_guest_details('$CED', array['$P4']::uuid[], 'asked_by_phone', 'called_back_on_booking_phone', gen_random_uuid())->>'bookings'") $(q "select identity_check from customer_removal_requests where '$P4' = any(booking_ids)")" \
  "ERR identity_not_verified ERR identity_not_verified Pia Verify 1 called_back_on_booking_phone"
echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "PRIVACY: PASS" || echo "PRIVACY: FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
