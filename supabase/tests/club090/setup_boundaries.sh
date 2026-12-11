#!/usr/bin/env bash
# Review of #435 (11 Dec) and Paul's decisions of 11 Dec, on a scratch copy of club090 (build.sh). LOCAL ONLY.
#   S  onboarding assistance: a platform admin configures a NEW club before approval through the named set-up
#      operations only (identity, contact, location, hours, courts, prices, photos), each logged; nothing else
#   P  staff and ownership: no self-granted role, no way around the first-owner RPC, no improper owner removal, no money
#   D  publication: the direct update and admin_set_club_published give the same answer (owner and readiness); the
#      clubs in service before 0.9.0 keep their transition exception
#   F  OD-3: a club's internal money is read by its members only; platform money (online payments, fees, settlements)
#      by MatchSlot; cross-club reads refused; payouts off for the pilot
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/setup_boundaries.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_setup
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
clean() { sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement|^DETAIL|^HINT|^SQL function' | { o=$(cat); e=$(echo "$o" | grep -m1 '^ERR '); [ -n "$e" ] && echo "$e" | cut -c1-60 || echo "$o" | tail -1; }; }
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | clean; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | clean; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
ADM=c9000000-0000-4000-8000-00000000a005; OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002
REC=c9000000-0000-4000-8000-00000000a003; OTH=c9000000-0000-4000-8000-00000000a004; PLY=c9000000-0000-4000-8000-00000000a006
CED=c9000000-0000-4000-8000-0000000c0001; TRI=c9000000-0000-4000-8000-0000000c0002
ADM2=c9000000-0000-4000-8000-00000000a0f2; NEWO=c9000000-0000-4000-8000-00000000a0f3
q "insert into auth.users (id, email) values ('$ADM2', 'admin2@club090.test'), ('$NEWO', 'newowner@club090.test')" >/dev/null
q "update profiles set roles = '{player,admin}', name = 'Second Admin' where id = '$ADM2'; update profiles set name = 'New Owner' where id = '$NEWO'" >/dev/null
q "update app_settings set value = 'refused' where key = 'club090.admin_club_changes'" >/dev/null
# CONTROL=<name> plants one defect in the scratch copy; the named checks must then FAIL (run by setup_boundaries_controls)
#   generic   onboarding put back into the generic gate club_can (the first #435 design)      → S9 (desk work let through)
#   selfowner admin_set_club_owner without the self-assignment refusal                         → P1
#   guard     the direct-update guard on 0081's readiness rows only (not the owner)            → D3
#   od3       the members-only money reads admit the platform admin again                       → F1
#   exempt    the insert reset without in_service_before_090 and is_demo (the review's finding)   → X1, X2
#   demo      the update guard without the demo flag                                             → X3, X4
redef() {  # <function> <old text> <new text>
  q "do \$\$ declare d text := pg_get_functiondef('$1'::regproc); begin if position(\$x\$$2\$x\$ in d) = 0 then raise exception 'control text not found'; end if; execute replace(d, \$x\$$2\$x\$, \$x\$$3\$x\$); end \$\$" ; }
case "${CONTROL:-}" in
  generic)   redef club_can "if rank_of(r) >= p_min then return true; end if;" "if rank_of(r) >= p_min or club_setup_admin(p_club, 'identity') then return true; end if;" ;;
  selfowner) redef admin_set_club_owner "then raise exception 'self_assignment'" "then null" ;;
  guard)     redef clubs_publish_guard "missing := club_publish_blockers(new.id);" "select string_agg(item, ', ') into missing from club_readiness_rows(new.id) where not ok;" ;;
  exempt)    redef clubs_new_club_record "new.in_service_before_090 := false; new.is_demo := false;" "null;"
             redef clubs_publish_guard "new.in_service_before_090 := false; new.is_demo := false;" "null;" ;;
  demo)      redef clubs_onboarding_columns_guard "(new.in_service_before_090, new.is_demo, new.fixture_generation, new.fixture_retired_at)" "(new.in_service_before_090, old.is_demo, new.fixture_generation, new.fixture_retired_at)" ;;
  od3)       redef club_member_rank_at_least "select auth.uid() is not null" "select club_rank_at_least(p_club, p_min) or auth.uid() is not null" ;;
  '') ;; *) echo "unknown control"; exit 2 ;;
esac
LOG() { q "select count(*) from club_access_log where club_id = '$1' and actor = '$ADM' and action = 'admin_access' and reason = 'onboarding: $2'"; }
OK() { local r; r=$(as "$1" "$2"); case "$r" in ERR*) echo "$r";; *) echo ok;; esac; }

echo "== S. onboarding assistance (a new club, before MatchSlot's approval)"
NEW=$(as $ADM "insert into clubs (name, slug, is_demo) values ('ZZ Setup', 'zz-setup', false) returning id")
[ ${#NEW} = 36 ] || { echo "SETUP: club insert answered [$NEW]"; exit 2; }
TOWN=$(q "select id from towns limit 1")
chk "S1 identity and location (the club row): saved and logged" \
  "$(OK $ADM "update clubs set name = 'ZZ Setup Club', town_id = '$TOWN', address = 'Main road', lat = 34.1, lng = 35.65 where id = '$NEW'") $(LOG $NEW 'club details')" "ok 1"
chk "S2 contact (set_club_contact): saved and logged" "$(OK $ADM "select set_club_contact('$NEW', '+961 9 540 001', 'desk@zz.test')") $(LOG $NEW contact)" "ok 1"
chk "S3 hours and booking rules (update_club_settings): saved and logged" \
  "$(OK $ADM "select update_club_settings('$NEW', '08:00', '22:00', 30, 60, 120, 6, 10, 14, null, '$TOWN', 34.1, 35.65)") $(LOG $NEW hours)" "ok 1"
chk "S4 weekly hours (club_set_hours, a dry run): allowed and logged" \
  "$(OK $ADM "select club_set_hours('$NEW', '[]'::jsonb, '[]'::jsonb, true)") $(LOG $NEW hours)" "ok 2"
chk "S5 courts, written directly (insert, rename, delete): allowed and logged" \
  "$(OK $ADM "insert into courts (club_id, name, sport, active, sort) values ('$NEW', 'C1', 'padel', true, 1), ('$NEW', 'C2', 'padel', true, 2)") $(OK $ADM "update courts set name = 'Court 2' where club_id = '$NEW' and name = 'C2'") $(OK $ADM "delete from courts where club_id = '$NEW' and name = 'Court 2'") $(q "select count(*) from courts where club_id = '$NEW'") $(LOG $NEW courts)" "ok ok ok 1 4"
chk "S6 prices (set_club_base_prices, and a rule written directly): allowed and logged" \
  "$(OK $ADM "select set_club_base_prices('$NEW', 24, '[]'::jsonb, true)") $(q "select count(*) > 0 from price_rules where club_id = '$NEW'") $(LOG $NEW prices | awk '{print ($1 >= 1)}')" "ok t 1"
chk "S7 identity text and facilities (set_club_venue): allowed and logged" \
  "$(OK $ADM "select set_club_venue('$NEW', 'A padel club', 'Ring at the gate', 'Main road', true, false, false, false, false, true, true)") $(LOG $NEW identity)" "ok 1"
chk "S8 photos: the media route's check for the admin and the server's write with the admin as actor; logged" \
  "$(OK $ADM "select assert_club_editor('$NEW')") $(q "select add_club_gallery('$ADM', '$NEW', concat('clubs/$NEW/', gen_random_uuid(), '.webp'), 'front', 800, 600) is not null") $(LOG $NEW photos | awk '{print ($1 >= 2)}')" "ok t 1"
echo "-- not set-up: desk, staff and money stay members' (the same new club)"
FUT="(date_trunc('day', now()) + interval '20 days 10 hours')"
K=$(q "select id from courts where club_id = '$NEW' limit 1")
chk "S9 a walk-in, a block and a closure: refused to the admin" \
  "$(as $ADM "select staff_book('$NEW', '$K', $FUT, $FUT + interval '1 hour', 'x', null)") $(as $ADM "select staff_block('$NEW', '$K', $FUT, $FUT + interval '1 hour', 'x')") $(as $ADM "select close_club('$NEW', $FUT, $FUT + interval '1 hour', 'x')")" \
  "ERR forbidden ERR forbidden ERR forbidden"
chk "S10 a drawer and a desk payment: refused to the admin" "$(as $ADM "select open_cash_session('$NEW', 0)")" "ERR forbidden"
chk "S11 staff: add_club_staff, an invitation, a staff row written directly: all refused, nothing written" \
  "$(as $ADM "select add_club_staff('$NEW', 'reception@club090.test')") $(as $ADM "select create_club_invitation('$NEW', 'receptionist', 'x')") $(as $ADM "insert into club_staff (club_id, profile_id, role) values ('$NEW', '$ADM', 'manager')" | cut -c1-28) $(q "select count(*) from club_staff where club_id = '$NEW'")" \
  "ERR forbidden ERR forbidden ERR new row violates row-lev 0"
chk "S12 duty columns stay the admin's anyway (service fee): allowed" "$(OK $ADM "update clubs set service_fee_usd = 0 where id = '$NEW'")" "ok"
chk "S13 a player and another club's staff cannot use the set-up path" \
  "$(as $PLY "select set_club_contact('$NEW', '+961 9 540 002', null)") $(as $OTH "insert into courts (club_id, name, sport, active, sort) values ('$NEW', 'X', 'padel', true, 9)" | cut -c1-28)" \
  "ERR forbidden ERR new row violates row-lev"

echo "== P. staff and ownership (no admin path to a club role or its money)"
chk "P1 an admin cannot make themselves the first owner, by id or by email" \
  "$(as $ADM "select admin_set_club_owner('$NEW', '$ADM', 'me')") $(as $ADM "select admin_set_club_owner_by_email('$NEW', 'admin@club090.test', 'me')")" "ERR self_assignment ERR self_assignment"
chk "P2 the first owner comes from the RPC only (another person, a reason, a log row)" \
  "$(as $ADM "select admin_set_club_owner('$NEW', '$NEWO', 'contract signed')") $(q "select count(*) from club_access_log where club_id = '$NEW' and action = 'owner_assigned' and subject = '$NEWO'")" "assigned 1"
OWNROW="(select count(*) from club_staff where club_id = '$NEW' and role = 'owner')"
chk "P3 the admin cannot remove the owner, demote them or delete the row (club_remove_member, club_set_role, direct delete)" \
  "$(as $ADM "select club_remove_member('$NEW', '$NEWO')") $(as $ADM "select club_set_role('$NEW', '$NEWO', 'receptionist')") $(as $ADM "delete from club_staff where club_id = '$NEW' and profile_id = '$NEWO' returning 1" | grep -c 1) $(q "select $OWNROW")" \
  "ERR forbidden ERR forbidden 0 1"
chk "P4 the admin cannot give themselves a role at an approved club either (Cedars): direct row, set_role, invitation" \
  "$(as $ADM "insert into club_staff (club_id, profile_id, role) values ('$CED', '$ADM', 'owner')" | cut -c1-28) $(as $ADM "select club_set_role('$CED', '$ADM', 'manager')") $(as $ADM "select create_club_invitation('$CED', 'manager', 'x')")" \
  "ERR new row violates row-lev ERR not_found ERR forbidden"
TR=$(q "insert into club_ownership_transfers (club_id, from_owner, to_profile, keep_previous_as, status, accepted_at) values ('$NEW', '$NEWO', '$ADM', 'manager', 'accepted', now()) returning id")
chk "P5 an admin cannot approve a transfer that makes them owner (another admin can, with a reason)" \
  "$(as $ADM "select approve_ownership_transfer('$TR', true, 'me')") $(q "select count(*) from club_staff where club_id = '$NEW' and profile_id = '$ADM'")" "ERR self_approval 0"
q "update club_ownership_transfers set status = 'cancelled' where id = '$TR'" >/dev/null

echo "== D. approval and publication: one answer for every path"
q "insert into club_staff (club_id, profile_id, role) values ('$NEW', '$REC', 'receptionist')" >/dev/null   # the owner's invitation, done
chk "D1 ready for review; approved by MatchSlot with a reason" \
  "$(as $ADM "select distinct state from club_onboarding_status('$NEW')") $(as $ADM "select admin_approve_club('$NEW', 'contract signed')->>'replayed'")" "ready_for_review false"
[ "$(q "select approved_at is not null from clubs where id = '$NEW'")" = t ] || q "select string_agg(item, ',') from club_onboarding_rows('$NEW') where required and not ok"
chk "D2 after approval the set-up path is closed: contact, a court, the club row, a photo; nothing changed" \
  "$(as $ADM "select set_club_contact('$NEW', '+961 9 540 009', null)") $(as $ADM "insert into courts (club_id, name, sport, active, sort) values ('$NEW', 'C9', 'padel', true, 9)" | cut -c1-28) $(as $ADM "update clubs set address = 'other' where id = '$NEW'") $(as $ADM "select assert_club_editor('$NEW')") $(q "select contact_phone || '|' || address from clubs where id = '$NEW'")" \
  "ERR forbidden ERR new row violates row-lev ERR forbidden ERR forbidden +961 9 540 001|Main road"
q "delete from club_staff where club_id = '$NEW' and role = 'owner'" >/dev/null   # simulated: the owner is gone before publication
chk "D3 a new club whose owner is gone: admin_set_club_published and the direct update give the same refusal (owner)" \
  "$(as $ADM "select admin_set_club_published('$NEW', true)") $(as $ADM "update clubs set active = true where id = '$NEW'")" "ERR club_not_ready ERR club_not_ready: owner"
q "insert into club_staff (club_id, profile_id, role) values ('$NEW', '$NEWO', 'owner')" >/dev/null
chk "D4 with the owner back: the direct update publishes too, the same as the function would" \
  "$(OK $ADM "update clubs set active = true where id = '$NEW'") $(q "select active from clubs where id = '$NEW'")" "ok t"
# a real (not demo) club in service before 0.9.0 with no owner, as 0153's backfill marks them (server work: the scratch copy)
LEG=$(q "insert into clubs (name, slug, is_demo, payment_mode, active, town_id, address, lat, lng, contact_phone, in_service_before_090, approval_reason, first_published_at)
          values ('ZZ Legacy', 'zz-legacy', false, 'at_desk', true, '$TOWN', 'Old road', 34.2, 35.66, '+961 6 000 001', true, 'in service before 0.9.0 onboarding (0153)', now()) returning id")
q "insert into courts (club_id, name, sport, active, sort) values ('$LEG', 'L1', 'padel', true, 1); insert into price_rules (club_id, weekday_mask, start_time, end_time, price_usd) values ('$LEG', 127, '00:00', '23:59:59', 20); insert into club_staff (club_id, profile_id, role) values ('$LEG', '$OTH', 'receptionist')" >/dev/null
chk "D5 a club in service before 0.9.0 without an owner (transition exception): hidden and shown again, by both paths" \
  "$([ -n "$LEG" ] && echo has) $(as $ADM "select admin_set_club_published('$LEG', false, 'check')") $(as $ADM "select admin_set_club_published('$LEG', true)") $(OK $ADM "update clubs set active = false where id = '$LEG'") $(OK $ADM "update clubs set active = true where id = '$LEG'")" \
  "has unpublished published ok ok"
chk "D6 the exception cannot be granted by hand: setting in_service_before_090 on the new club is refused" \
  "$(as $ADM "update clubs set in_service_before_090 = true where id = '$NEW'")" "ERR onboarding_record_read_only"

echo "== X. forged historical exemptions and the demo flag (review of #435 round 2, WS1)"
# X1: everything a client could send on INSERT that only migrations or MatchSlot's functions may set
FORGED=$(as $ADM "insert into clubs (name, slug, is_demo, in_service_before_090, active, approved_at, approved_by, approval_reason, first_published_at, unpublished_at, unpublished_reason)
  values ('ZZ Forged', 'zz-forged', true, true, true, now(), '$ADM', 'in service before 0.9.0 onboarding (0153)', now(), now(), 'x') returning id")
chk "X1 a club inserted with a forged exemption, demo flag, approval and publication: every mark reset (not demo, not in service, unapproved, hidden)" \
  "$([ ${#FORGED} = 36 ] && echo made) $(q "select is_demo, in_service_before_090, active, approved_at is null, approved_by is null, approval_reason is null, first_published_at is null, unpublished_at is null, unpublished_reason is null from clubs where id = '$FORGED'" | tr '|' ' ')" \
  "made f f f t t t t t t"
chk "X1b simulated payment rides on the demo flag: an insert asking for it is refused (the flag is reset first), nothing written" \
  "$(as $ADM "insert into clubs (name, slug, is_demo, payment_mode) values ('ZZ Sim', 'zz-sim', true, 'simulated') returning id" | cut -c1-11) $(q "select count(*) from clubs where slug = 'zz-sim'")" \
  "ERR new row 0"
# X2: the forged club set up completely except the owner (courts, prices, contact, location, a receptionist)
as $ADM "update clubs set town_id = '$TOWN', address = 'Forged road', lat = 34.3, lng = 35.7 where id = '$FORGED'" >/dev/null
as $ADM "select set_club_contact('$FORGED', '+961 9 540 077', null)" >/dev/null
as $ADM "insert into courts (club_id, name, sport, active, sort) values ('$FORGED', 'F1', 'padel', true, 1)" >/dev/null
as $ADM "select set_club_base_prices('$FORGED', 20, '[]'::jsonb, true)" >/dev/null
q "insert into club_staff (club_id, profile_id, role) values ('$FORGED', '$OTH', 'receptionist')" >/dev/null
chk "X2 the ownerless new club: owner still required; approval refused (owner), publication refused by the function and the direct update; still hidden and unapproved" \
  "$(q "select string_agg(item, ',') from club_onboarding_rows('$FORGED') where required and not ok") $(as $ADM2 "select admin_approve_club('$FORGED', 'forged')") $(as $ADM "select admin_set_club_published('$FORGED', true)") $(as $ADM "update clubs set active = true where id = '$FORGED'") $(q "select active || ' ' || (approved_at is null) from clubs where id = '$FORGED'")" \
  "owner ERR club_not_ready ERR club_not_approved ERR club_not_approved false true"
chk "X3 the exemption and the demo flag cannot be set afterwards by the admin (direct update), nor cleared on a legacy club" \
  "$(as $ADM "update clubs set in_service_before_090 = true where id = '$FORGED'") $(as $ADM "update clubs set is_demo = true where id = '$FORGED'") $(as $ADM "update clubs set in_service_before_090 = false where id = '$LEG'") $(q "select is_demo || ' ' || in_service_before_090 from clubs where id = '$FORGED'")" \
  "ERR onboarding_record_read_only ERR onboarding_record_read_only ERR onboarding_record_read_only false false"
DEMO=$(q "select id from clubs where is_demo order by slug limit 1")
chk "X4 a published demo club cannot be turned real by the admin (it would be a real club without approval or owner); unchanged" \
  "$([ ${#DEMO} = 36 ] && echo demo) $(as $ADM "update clubs set is_demo = false where id = '$DEMO'") $(q "select is_demo from clubs where id = '$DEMO'")" \
  "demo ERR onboarding_record_read_only t"
CEDMARK=$(q "select is_demo || ' ' || in_service_before_090 from clubs where id = '$CED'")
chk "X5 an owner or manager writing the club row directly changes nothing (no update policy for them): the demo flag and the exemption stay" \
  "$(as $OWN "update clubs set is_demo = not is_demo, in_service_before_090 = not in_service_before_090 where id = '$CED' returning 1" | grep -c 1) $(as $MAN "update clubs set is_demo = not is_demo where id = '$CED' returning 1" | grep -c 1) $(q "select is_demo || ' ' || in_service_before_090 from clubs where id = '$CED'")" \
  "0 0 $CEDMARK"
chk "X6 no function writes either mark (only the reset and the guard name them in an assignment)" \
  "$(q "select coalesce(string_agg(p.proname, ',' order by p.proname), 'none') from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.prokind = 'f'
        and pg_get_functiondef(p.oid) ~* '(set|,)\s*(is_demo|in_service_before_090)\s*=' and p.proname not in ('clubs_new_club_record', 'clubs_publish_guard')")" "none"
chk "X7 the demo exception is the flag's alone (MatchSlot's server work): a demo club's owner is not required, a new real club's is" \
  "$(q "select required from club_onboarding_rows('$DEMO') where item = 'owner'") $(q "select required from club_onboarding_rows('$FORGED') where item = 'owner'")" "f t"

echo "== F. OD-3: internal club money is the members'; platform money is MatchSlot's"
D="(now() at time zone 'Asia/Beirut')::date"
B=$(q "select id from bookings where club_id = '$CED' and status = 'confirmed' limit 1")
INTERNAL=("club_period_report|select count(*) from club_period_report('X', $D - 6, $D)"
          "club_period_totals|select count(*) from club_period_totals('X', $D - 6, $D)"
          "club_money_day|select count(*) from club_money_day('X', $D - 1)"
          "my_cash_session|select count(*) from my_cash_session('X')"
          "club_staff_close|select count(*) from club_staff_close('X', $D)"
          "club_customer_bookings|select count(*) from club_customer_bookings('X', 'player:$PLY', 5)")
for row in "${INTERNAL[@]}"; do IFS='|' read -r fn sql <<< "$row"
  chk "F1 $fn: refused to the platform admin (not a member)" "$(as $ADM "${sql//X/$CED}" | cut -c1-14)" "ERR forbidden"
done
chk "F1 club_booking_ledger: refused to the platform admin (no existence hint)" "$(as $ADM "select count(*) from club_booking_ledger('$B')")" "ERR not_found"
q "insert into club_staff (club_id, profile_id, role) values ('$TRI', '$ADM', 'manager')" >/dev/null
chk "F2 an admin who manages Tripoli: Tripoli's money yes (as its manager), Cedars' money no" \
  "$(as $ADM "select count(*) >= 0 from club_period_report('$TRI', $D, $D)") $(as $ADM "select count(*) from club_period_report('$CED', $D, $D)") $(as $ADM "select count(*) from club_money_day('$CED', $D)")" "t ERR forbidden ERR forbidden"
q "delete from club_staff where club_id = '$TRI' and profile_id = '$ADM'" >/dev/null
chk "F3 another club's staff: Cedars' money, drawers, customers' money and booking ledger refused" \
  "$(as $OTH "select count(*) from club_period_report('$CED', $D, $D)") $(as $OTH "select count(*) from my_cash_session('$CED')") $(as $OTH "select count(*) from club_customer_bookings('$CED', 'player:$PLY', 5)") $(as $OTH "select count(*) from club_booking_ledger('$B')")" \
  "ERR forbidden ERR forbidden ERR forbidden ERR not_found"
chk "F4 tables read directly by the admin: the desk ledger, drawers (no rows or no access)" \
  "$(as $ADM "select count(*) from club_ledger" | sed 's/^ERR permission denied.*/denied/') $(as $ADM "select count(*) from cash_sessions" | sed 's/^ERR permission denied.*/denied/')" "denied denied"
chk "F5 the overview's money stays not_permitted for the admin; the operational overview reads" \
  "$(as $ADM "select club_overview('$CED')->'money'->>'state'")" "not_permitted"
chk "F6 platform money: the admin reads online payments and fees, settlements (no error); a receptionist sees none of Cedars'" \
  "$(as $ADM "select count(*) >= 0 from payments_summary(date_trunc('month', now())::date)") $(as $ADM "select count(*) >= 0 from club_balances()") $(as $ADM "select count(*) >= 0 from payments_list('$CED', date_trunc('month', now())::date)") $(as $REC "select count(*) from club_balances() where club_id = '$CED'")" \
  "t t t 0"
# a club share MatchSlot owes Cedars (an online payment, collected; server work on the scratch copy)
q "set session_replication_role = replica; insert into payments (booking_id, profile_id, club_id, provider, provider_ref, amount_usd, fee_usd, total_usd, status, paid_at, collected)
   values ('$B', '$PLY', '$CED', 'simulated', 'SIM-SETUP-1', 30, 1, 31, 'paid', now(), true)" >/dev/null
P0=$(q "select count(*) from club_payouts where club_id = '$CED'")
chk "F7 payouts are off for the pilot: a payout MatchSlot owes (\$30 outstanding) cannot be recorded (payouts_disabled); a direct row has no grant; nothing written" \
  "$(as $ADM "select outstanding from club_balances() where club_id = '$CED'") $(as $ADM "select record_club_payout('$CED', 10, 'Cash', null)") $(as $ADM "insert into club_payouts (club_id, amount_usd, method, created_by) values ('$CED', 1, 'cash', '$ADM')" | cut -c1-28) $(q "select count(*) from club_payouts where club_id = '$CED'")" \
  "30.00 ERR payouts_disabled ERR permission denied for ta $P0"
q "insert into app_settings (key, value) values ('club090.payout_recording', 'on')" >/dev/null
chk "F8 the infrastructure stays: with the switch on (its own later authorization), the same payout is recorded" \
  "$(as $ADM "select record_club_payout('$CED', 10, 'Cash', null) is not null") $(as $ADM "select outstanding from club_balances() where club_id = '$CED'")" "t 20.00"
q "delete from app_settings where key = 'club090.payout_recording'" >/dev/null

echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "SETUP BOUNDARIES: PASS" || echo "SETUP BOUNDARIES: FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
