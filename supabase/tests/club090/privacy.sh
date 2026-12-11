#!/usr/bin/env bash
# WS2 (review of #435, round 2): a walk-in guest's removal request, the ledger's one privacy change, and the 400-day
# retention run, on a scratch copy of club090 (build.sh). LOCAL ONLY.
#   G  the removal request (club_remove_guest_details): what goes, what stays, who may, when it is refused
#   L  the ledger stays append-only: the redaction is the only change, only through the privacy functions
#   R  retention: club_retention_maintenance (the worker's step), batched, idempotent, recorded, service role only
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/privacy.sh
#   CONTROL=noflag  the ledger trigger without its redaction branch → G1 must FAIL (the erasure cannot happen)
#   CONTROL=wide    the ledger trigger accepts ANY change under the flag → L2 must FAIL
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
  '') ;; *) echo "unknown control"; exit 2 ;;
esac
OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002; REC=c9000000-0000-4000-8000-00000000a003
OTH=c9000000-0000-4000-8000-00000000a004; ADM=c9000000-0000-4000-8000-00000000a005; PLY=c9000000-0000-4000-8000-00000000a006
CED=c9000000-0000-4000-8000-0000000c0001; TRI=c9000000-0000-4000-8000-0000000c0002
q "update app_settings set value = 'refused' where key = 'club090.admin_club_changes'" >/dev/null
COLS=$(q "select string_agg(quote_ident(column_name), ', ' order by ordinal_position) from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and is_generated = 'NEVER'")
SRCB=$(q "select id from bookings where club_id = '$CED' and status = 'confirmed' and price_usd is not null and source = 'staff' limit 1")
K=$(q "select id from courts where club_id = '$CED' and active order by sort limit 1")
mk() {  # <name> <phone> <days from today> <hour>: a walk-in guest's confirmed booking at Cedars (server work: fixtures)
  q "set session_replication_role = replica; insert into bookings ($COLS) select $COLS from (select (jsonb_populate_record(null::bookings, to_jsonb(b) - 'period' || jsonb_build_object(
      'id', gen_random_uuid(), 'court_id', '$K', 'player_id', null, 'guest_name', '$1', 'guest_phone', '$2', 'source', 'staff', 'status', 'confirmed', 'cancelled_at', null,
      'start_at', ((current_date + $3) + make_time($4, 0, 0)) at time zone 'Asia/Beirut', 'end_at', ((current_date + $3) + make_time($4 + 1, 0, 0)) at time zone 'Asia/Beirut',
      'created_at', now() - interval '500 days'))).* from bookings b where b.id = '$SRCB') x returning id"; }
led() {  # <booking> <kind> <cents> <reason or null> [voids id]: one ledger row (server work)
  q "insert into club_ledger (club_id, booking_id, kind, method, amount_cents, recorded_by, request_id, reason, voids_id)
     values ('$CED', '$1', '$2', 'cash', $3, '$REC', gen_random_uuid(), $4, ${5:-null}) returning id"; }
settle() {  # <booking>: paid in full, with a void and its reason naming the guest on the way
  local due e; due=$(q "select due_cents from booking_money('$1')")
  e=$(led "$1" payment "$due" null); led "$1" void "-$due" "'Rania Testguest paid twice'" "$e" >/dev/null; led "$1" payment "$due" "'cash from Rania, phone 03 555 777'" >/dev/null; }
NAME="Rania Testguest"; PHONE="+961 3 555 777"; KEY="guest:rania testguest|9613555777"
G1=$(mk "$NAME" "$PHONE" -30 6); G2=$(mk "$NAME" "$PHONE" -400 6); G3=$(mk "  rania testguest " "03 555 777" -10 6)
for b in $G1 $G2; do settle $b; done
DUE3=$(q "select due_cents from booking_money('$G3')"); led $G3 payment $DUE3 null >/dev/null
for b in $G1 $G2 $G3; do as $REC "select add_booking_note('$b', 'Rania prefers court 2, call 03 555 777', gen_random_uuid())" >/dev/null; done
# the same digits differ in form ("+961 3…" and "03…"): are they one customer? phone_digits decides; the key comes from club_customers
KEYS=$(as $MAN "select string_agg(customer_key, ',' order by customer_key) from club_customers('$CED', 'rania', 10, 0)")
KEY=$(echo "$KEYS" | cut -d, -f1)
LEDGER_SUM() { q "select md5(string_agg((to_jsonb(l) - 'reason')::text, '' order by l.id)) from club_ledger l where l.booking_id in ('$G1', '$G2', '$G3')"; }
REPORT_SUM() { as $OWN "select md5(string_agg(to_jsonb(r)::text, '' order by r.day)) from club_period_report('$CED', current_date - 40, current_date) r"; }
L0=$(LEDGER_SUM)

echo "== G. the removal request"
chk "G0 setup: the guest's bookings (one key: $KEY), notes and ledger reasons name them" \
  "$(echo "$KEYS" | tr ',' '\n' | wc -l) $(q "select count(*) from booking_notes where booking_id in ('$G1', '$G2', '$G3') and body like 'Rania%'") $(q "select count(*) from club_ledger where booking_id in ('$G1', '$G2', '$G3') and reason ilike '%rania%'")" "1 3 4"
chk "G1a refused: a receptionist; another club's staff; a player; an app account's key (its own closure); no reference" \
  "$(as $REC "select club_remove_guest_details('$CED', '$KEY', 'REQ-1', 'asked by phone', gen_random_uuid())") $(as $OTH "select club_remove_guest_details('$CED', '$KEY', 'REQ-1', 'x', gen_random_uuid())") $(as $PLY "select club_remove_guest_details('$CED', '$KEY', 'REQ-1', 'x', gen_random_uuid())") $(as $MAN "select club_remove_guest_details('$CED', 'player:$PLY', 'REQ-1', 'x', gen_random_uuid())") $(as $MAN "select club_remove_guest_details('$CED', '$KEY', ' ', 'x', gen_random_uuid())")" \
  "ERR forbidden ERR forbidden ERR forbidden ERR use_account_deletion ERR reason_required"
GU=$(mk "$NAME" "$PHONE" 3 6)
chk "G1b refused while the guest has an upcoming booking (cancel it first); nothing changed" \
  "$(as $MAN "select club_remove_guest_details('$CED', '$KEY', 'REQ-1', 'asked by phone', gen_random_uuid())") $(q "select count(*) from bookings where id in ('$G1', '$G2', '$G3') and guest_name ilike '%rania%'")" "ERR has_upcoming_bookings 3"
q "set session_replication_role = replica; update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club' where id = '$GU'" >/dev/null
GO=$(mk "$NAME" "$PHONE" -5 6)
chk "G1c refused while money is open (owed: collect or waive it first, with the owner)" \
  "$(as $MAN "select club_remove_guest_details('$CED', '$KEY', 'REQ-1', 'asked by phone', gen_random_uuid())")" "ERR money_open"
led $GO payment "$(q "select due_cents from booking_money('$GO')")" null >/dev/null
RQ=$(q "select gen_random_uuid()"); RP0=$(REPORT_SUM)
R=$(as $MAN "select club_remove_guest_details('$CED', '$KEY', 'REQ-2026-001', 'asked at the desk, identity checked', '$RQ')")
chk "G1 the manager removes the guest's details: every booking renamed, phone gone, marked; notes erased; ledger reasons erased" \
  "$(echo "$R" | python3 -c 'import sys,json; d=json.loads(sys.stdin.read()); print(d["replayed"], d["bookings"], d["notes_erased"], d["ledger_reasons_erased"])') $(q "select count(*) from bookings where id in ('$G1', '$G2', '$G3', '$GO', '$GU') and guest_name = 'Removed customer' and guest_phone is null and customer_removed_at is not null")" \
  "False 5 3 4 5"
chk "G2 the money is untouched: every ledger amount, kind, method, timestamp, request id and void link identical; the owner's report identical" \
  "$([ "$(LEDGER_SUM)" = "$L0" ] && echo same) $([ "$(REPORT_SUM)" = "$RP0" ] && echo same) $(q "select count(*) from club_ledger where booking_id in ('$G1', '$G2', '$G3') and reason = '[removed on request]'")" "same same 4"
# the strongest check: the name and the phone digits appear in no text column of any public table any more
LEAK=$($PSQL -X -q -At -d $T -c "do \$\$ declare r record; k int; tot int := 0; begin
  for r in select table_name t, column_name c from information_schema.columns where table_schema = 'public' and data_type in ('text', 'character varying', 'jsonb')
             and table_name in (select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE') loop
    execute format('select count(*) from %I where %I::text ilike %L or regexp_replace(%I::text, ''[^0-9]'', '''', ''g'') like %L', r.t, r.c, '%testguest%', r.c, '%3555777%') into k;
    if k > 0 then raise notice 'leak %.%: %', r.t, r.c, k; tot := tot + k; end if;
  end loop; raise notice 'total %', tot; end \$\$" 2>&1 | grep -oE 'leak [^ ]+|total [0-9]+' | tr '\n' ' ')
chk "G3 neither the name nor the phone digits remain in any text column of any table" "$LEAK" "total 0 "
chk "G4 the request is recorded without the name or phone; the access log has it; the guest is gone from the customer list" \
  "$(q "select count(*) from customer_removal_requests where club_id = '$CED' and reference = 'REQ-2026-001' and bookings = 5") $(q "select count(*) from club_access_log where club_id = '$CED' and action = 'customer_details_removed' and actor = '$MAN'") $(as $MAN "select count(*) from club_customers('$CED', 'rania', 10, 0)") $(as $MAN "select count(*) from club_customers('$CED', 'removed customer', 10, 0)")" \
  "1 1 0 0"
chk "G5 the same request again: its first answer (replayed); another reason under the same id at another club: request_conflict" \
  "$(as $MAN "select club_remove_guest_details('$CED', '$KEY', 'REQ-2026-001', 'again', '$RQ')->>'replayed'") $(as $MAN "select club_remove_guest_details('$TRI', 'guest:x|1', 'R', 'x', '$RQ')")" "true ERR request_conflict"
chk "G6 no note can put the name back on a removed booking (customer_removed); the key now finds nobody (not_found)" \
  "$(as $REC "select add_booking_note('$G1', 'Rania again', gen_random_uuid())") $(as $MAN "select club_remove_guest_details('$CED', '$KEY', 'REQ-3', 'x', gen_random_uuid())")" "ERR customer_removed ERR not_found"
G9=$(mk "Karim Other" "+961 3 999 111" -21 6); [ ${#G9} = 36 ] || echo "SETUP G9: [$G9]"; led $G9 payment "$(q "select due_cents from booking_money('$G9')")" "'Karim paid'" >/dev/null
chk "G7 MatchSlot (a platform admin, not a member) may process a request that reached the platform; logged as admin; the owner sees the request list" \
  "$(as $ADM "select club_remove_guest_details('$CED', '$(as $MAN "select customer_key from club_customers('$CED', 'karim', 1, 0)")', 'MS-PRIV-7', 'emailed privacy@', gen_random_uuid())->>'bookings'") $(q "select actor_rank from club_access_log where action = 'customer_details_removed' and actor = '$ADM'") $(as $OWN "select count(*) from club_removal_requests('$CED')") $(as $REC "select count(*) from club_removal_requests('$CED')")" \
  "1 admin 2 ERR forbidden"

echo "== L. the ledger stays append-only"
E=$(q "select id from club_ledger where booking_id = '$G1' order by id limit 1")
E2=$(q "select id from club_ledger where booking_id = '$G1' and reason = '[removed on request]' order by id limit 1")
chk "L1 without the flag: any change or delete refused (ledger_append_only), even the redaction text" \
  "$(q "update club_ledger set reason = '[removed on request]' where id = '$E'") $(q "update club_ledger set amount_cents = 1 where id = '$E'") $(q "delete from club_ledger where id = '$E'")" \
  "ERR ledger_append_only ERR ledger_append_only ERR ledger_append_only"
chk "L2 with the flag: only reason → the fixed text; an amount, another text or a delete is still refused" \
  "$(q "begin; set local club090.privacy_redaction = 'on'; update club_ledger set amount_cents = amount_cents + 1 where id = '$E2'; commit;") $(q "begin; set local club090.privacy_redaction = 'on'; update club_ledger set reason = 'something else' where id = '$E2'; commit;") $(q "begin; set local club090.privacy_redaction = 'on'; delete from club_ledger where id = '$E2'; commit;")" \
  "ERR ledger_append_only ERR ledger_append_only ERR ledger_append_only"
chk "L3 no signed-in role can write the ledger at all (no UPDATE grant), with or without the flag" \
  "$(as $OWN "select set_config('club090.privacy_redaction', 'on', false); update club_ledger set reason = '[removed on request]' where id = '$E'" | cut -c1-28)" "ERR permission denied for ta"

echo "== R. the 400-day retention run (the worker's step)"
OLD=$(mk "Old Guest" "+961 3 111 222" -420 6); OLD2=$(mk "Old Guest" "+961 3 111 222" -410 6)
for b in $OLD $OLD2; do q "insert into booking_notes (booking_id, club_id, body, length, created_by, request_id, created_at) values ('$b', '$CED', 'old note', 8, '$REC', gen_random_uuid(), now() - interval '410 days')" >/dev/null; done
chk "R1 signed in (even the owner or an admin): the run is refused" \
  "$(as $OWN "select club_retention_maintenance()" | cut -c1-28) $(as $ADM "select club_retention_maintenance()" | cut -c1-28)" "ERR permission denied for fu ERR permission denied for fu"
chk "R2 batched: one note per call with p_limit 1; overdue counted (420 days); then the rest; a run with nothing left erases 0" \
  "$(q "select club_retention_maintenance(1)->>'notes_purged'") $(q "select club_retention_maintenance(1)->>'notes_purged'") $(q "select club_retention_maintenance()->>'notes_purged'") $(q "select count(*) from booking_notes where booking_id in ('$OLD', '$OLD2') and body is null and purged_at is not null")" \
  "1 1 0 2"
chk "R3 recorded: the admin reads the health (fresh, no error, nothing overdue); a failure is recorded with its code only" \
  "$(as $ADM "select (h->>'stale') || ' ' || coalesce(h->>'last_error', 'none') || ' ' || (h->>'notes_overdue') from club_retention_health() h") $(q "select record_club_retention_failure('57014')") $(as $ADM "select club_retention_health()->>'last_error'")" \
  "false none 0  57014"
chk "R4 a note inside 400 days is kept (the 30-day booking's note was already erased by G1, the 10-day one stays erased: no restore)" \
  "$(q "select count(*) from booking_notes n join bookings b on b.id = n.booking_id where b.club_id = '$CED' and n.body is not null and b.end_at > now() - interval '400 days'") $(q "select count(*) from booking_notes where booking_id = '$G3' and body is not null")" \
  "$(q "select count(*) from booking_notes n join bookings b on b.id = n.booking_id where b.club_id = '$CED' and n.body is not null and b.end_at > now() - interval '400 days'") 0"

echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "PRIVACY: PASS" || echo "PRIVACY: FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
