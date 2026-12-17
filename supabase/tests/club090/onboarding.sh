#!/usr/bin/env bash
# WS5 + WS6 (11 Dec, campaign III): draft 0153 — onboarding a new club through every state, and what happens to the
# clubs that already exist. Builds its own database: everything up to 0152 with the fixture clubs, fingerprints them,
# applies 0153, fingerprints again. LOCAL ONLY.   PSQL="sudo -u postgres psql" bash supabase/tests/club090/onboarding.sh
#   CONTROL=noapproval: the publish guard and the desk-booking trigger without the approval rule → N7b, N8 must fail
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=club090_onb
. supabase/tests/lib/mutate.sh   # review of #441 at 84c9c0d6: a planted defect that does not apply stops the suite
DRAFT_UNTIL=0152 bash supabase/tests/club090/build.sh $T >/dev/null 2>&1 || { echo "SETUP: build to 0152 failed"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
clean() { sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement|^DETAIL|^HINT' | { o=$(cat); e=$(echo "$o" | grep -m1 '^ERR '); [ -n "$e" ] && echo "$e" || echo "$o" | tail -1; }; }
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | clean; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | clean; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
ADM=c9000000-0000-4000-8000-00000000a005; OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002
REC=c9000000-0000-4000-8000-00000000a003; PLY=c9000000-0000-4000-8000-00000000a006; CED=c9000000-0000-4000-8000-0000000c0001

echo "== E. the clubs that exist before 0153 (WS6)"
FP="select md5(string_agg(x, '|' order by x)) from (
      select 'c' || id || slug || name || active || is_demo || payment_mode || slot_minutes || min_booking_minutes || cancel_cutoff_hours || coalesce(contact_phone, '') x from clubs
      union all select 'k' || id || club_id || name || sport || active from courts
      union all select 'p' || id || club_id || coalesce(court_id::text, '') || weekday_mask || start_time || end_time || price_usd from price_rules
      union all select 'b' || id || club_id || coalesce(court_id::text, '') || status || start_at || end_at || coalesce(player_id::text, '') || coalesce(guest_name, '') || coalesce(guest_phone, '') from bookings
      union all select 'l' || id || club_id || kind || amount_cents from club_ledger
      union all select 's' || club_id || profile_id || role from club_staff
      union all select 'm' || id || club_id from club_media) z"
BEFORE=$(q "$FP"); NCLUBS=$(q "select count(*) from clubs"); NOOWN=$(q "select count(*) from clubs c where not exists (select 1 from club_staff s where s.club_id = c.id and s.role = 'owner')")
. supabase/tests/club090/draft_map.sh; ONB=$(draft_file supabase/drafts/0153_club_onboarding.sql) || exit 3   # WS12: numbered 0148
$PSQL -X -q -d $T -1 -f $ONB >/dev/null 2>&1 || { echo "SETUP: 0153 failed"; $PSQL -X -q -d $T -1 -f $ONB 2>&1 | grep -m3 ERROR; exit 2; }
if [ "${CONTROL:-}" = noapproval ]; then
  mutate_sql $T noapproval-bookings "create or replace function bookings_need_approved_club() returns trigger language plpgsql as 'begin return new; end'" \
    "select prosrc = 'begin return new; end' from pg_proc where proname = 'bookings_need_approved_club'"
  o=$(sed -n '/^create or replace function clubs_publish_guard/,/^end \$\$;/p' $ONB)
  mutate_text $T noapproval-publish "$o" "$(printf '%s\n' "$o" | sed "s/if new.approved_at is null and not new.is_demo then raise exception 'club_not_approved'; end if;//")"
  echo "CONTROL noapproval: approval no longer required to publish or to take desk bookings"
fi
mutation_required
chk "E1 courts, prices, bookings, customers, money, staff, photos and visibility of every existing club are byte-for-byte the same after 0153" "$(q "$FP")" "$BEFORE"
chk "E2 every existing club is approved with the recorded reason (none re-reviewed silently); the visible ones are recorded as published" \
  "$(q "select count(*) filter (where approval_reason = 'in service before 0.9.0 onboarding (0153)') || '/' || count(*) || ' ' || bool_and(active = (first_published_at is not null)) from clubs")" "$NCLUBS/$NCLUBS true"
chk "E3 no owner was chosen: clubs without an owner before still have none" \
  "$(q "select count(*) from clubs c where not exists (select 1 from club_staff s where s.club_id = c.id and s.role = 'owner')")" "$NOOWN"
chk "E4 the admin overview lists every club, its state, owner count and what a missing owner holds up; nothing changes by reading it" \
  "$(as $ADM "select count(*) || ' ' || bool_and(state is not null) || ' ' || count(*) filter (where owner_count = 0 and waiting_for_an_owner is not null) from admin_clubs_onboarding()") $(q "$FP")" \
  "$NCLUBS true $NOOWN $BEFORE"
chk "E5 only MatchSlot reads the overview: owner, manager, receptionist, player refused" \
  "$(for u in $OWN $MAN $REC $PLY; do as $u "select count(*) from admin_clubs_onboarding()"; done | tr '\n' ' ')" "ERR forbidden ERR forbidden ERR forbidden ERR forbidden "
chk "E6 a published existing club keeps taking desk bookings (approved by the backfill)" \
  "$(as $REC "select count(*) from club_find_bookings('$CED', 'Ra', 1, 0)" | sed 's/^[0-9]*$/reads/') $(q "select approved_at is not null from clubs where id = '$CED'")" "reads t"

echo "== N. a new club, through every state (WS5)"
NEW=$(as $ADM "insert into clubs (name, slug, is_demo) values ('Byblos Padel', 'byblos-padel', false) returning id")
[ ${#NEW} = 36 ] || { echo "SETUP: club insert answered [$NEW]"; exit 2; }
ST() { as $ADM "select distinct state from club_onboarding_status('$NEW')"; }
MISS() { as $ADM "select string_agg(item, ',' order by item) from club_onboarding_status('$NEW') where required and not ok"; }
chk "N1 created by MatchSlot: hidden, not approved, state draft; the required items still missing are named" \
  "$(q "select active || ' ' || (approved_at is null) from clubs where id = '$NEW'") $(ST) $(MISS)" "false true draft contact,courts,location,owner,prices,staff"
chk "N1b a desk booking cannot even be attempted: no staff yet; and a player cannot see the club" \
  "$(as $PLY "select count(*) from clubs where id = '$NEW'")" "0"
TOWN=$(q "select id from towns limit 1")
R=$(as $ADM "update clubs set town_id = '$TOWN', address = 'Old Souk road, Byblos', lat = 34.1211, lng = 35.6481 where id = '$NEW'"); [ -z "$R" ] || echo "SETUP location: $R"
as $ADM "select set_club_contact('$NEW', '+961 9 540 000', 'desk@byblos-padel.test')" >/dev/null
chk "N2 partial: location and contact done → incomplete; the rest still named" "$(ST) $(MISS)" "incomplete courts,owner,prices,staff"
chk "N3 malformed settings are refused by the database, nothing kept: 45-minute grid, negative cut-off, bad phone, map point outside Lebanon" \
  "$(as $ADM "update clubs set slot_minutes = 45 where id = '$NEW'" | cut -c1-23) $(as $ADM "update clubs set cancel_cutoff_hours = -1 where id = '$NEW'" | cut -c1-23) $(as $ADM "select set_club_contact('$NEW', 'call us', null)") $(as $ADM "update clubs set lat = 48.8, lng = 2.3 where id = '$NEW'" | cut -c1-23) $(q "select slot_minutes || ' ' || cancel_cutoff_hours || ' ' || contact_phone || ' ' || lat from clubs where id = '$NEW'")" \
  "ERR new row for relatio ERR new row for relatio ERR bad_contact ERR new row for relatio 30 6 +961 9 540 000 34.121100"
as $ADM "insert into courts (club_id, name, sport, active, sort) values ('$NEW', 'Padel 1', 'padel', true, 1), ('$NEW', 'Padel 2', 'padel', true, 2)" >/dev/null
as $ADM "insert into price_rules (club_id, weekday_mask, start_time, end_time, price_usd, sort) values ('$NEW', 127, '00:00', '23:59:59', 24, 1)" >/dev/null
q "insert into club_staff (club_id, profile_id, role) values ('$NEW', '$REC', 'receptionist')" >/dev/null
chk "N4 courts, prices and a receptionist: only the owner is missing (still incomplete); publishing refused" \
  "$(ST) $(MISS) $(as $ADM "select admin_set_club_published('$NEW', true)")" "incomplete owner ERR club_not_approved"
chk "N4b approval refused while an item is missing, naming it" "$(as $ADM "select admin_approve_club('$NEW', 'contract signed')")" "ERR club_not_ready"
chk "N5 interrupted owner assignment (rolled back): still no owner; then assigned by MatchSlot with a reason (0150) → ready_for_review" \
  "$($PSQL -X -q -At -d $T -c "begin; set local role authenticated; set local request.jwt.claim.sub = '$ADM'; select admin_set_club_owner('$NEW', '$OWN', 'met the owner in person'); rollback;" >/dev/null 2>&1; q "select count(*) from club_staff where club_id = '$NEW' and role = 'owner'") $(as $ADM "select admin_set_club_owner('$NEW', '$OWN', 'met the owner in person')") $(ST)" \
  "0 assigned ready_for_review"
chk "N5b the website's way, by email: an unknown email is refused (user_not_found), a second owner is a transfer (owner_exists)" \
  "$(as $ADM "select admin_set_club_owner_by_email('$NEW', 'nobody@example.test', 'x')") $(as $ADM "select admin_set_club_owner_by_email('$NEW', '$(q "select email from auth.users where id = '$MAN'")', 'second')") $(as $OWN "select admin_set_club_owner_by_email('$NEW', 'x@y.z', 'x')")" \
  "ERR user_not_found ERR owner_exists ERR forbidden"
chk "N6 approval: a reason is required; only MatchSlot; then approved (who, when, why, access-log row); again: the same approval" \
  "$(as $ADM "select admin_approve_club('$NEW', '  ')") $(as $OWN "select admin_approve_club('$NEW', 'ok')") $(as $ADM "select admin_approve_club('$NEW', 'contract signed 11 Dec')->>'replayed'") $(ST) $(q "select approved_by = '$ADM' and approval_reason = 'contract signed 11 Dec' from clubs where id = '$NEW'") $(q "select count(*) from club_access_log where club_id = '$NEW' and action = 'club_approved'") $(as $ADM "select admin_approve_club('$NEW', 'again')->>'replayed'")" \
  "ERR reason_required ERR forbidden false approved t 1 true"
chk "N6b the approval record cannot be written around the functions (admin's direct table update refused)" \
  "$(as $ADM "update clubs set approved_at = null, approval_reason = null where id = '$NEW'")" "ERR onboarding_record_read_only"
BK() { as $REC "select staff_book('$NEW', (select id from courts where club_id = '$NEW' and name = 'Padel 1'), date_trunc('day', now()) + interval '3 days 12 hours', date_trunc('day', now()) + interval '3 days 13 hours', 'Walk-in', null)"; }
chk "N7 an approved club that is not published yet takes no desk booking either (pricing reads only published clubs: club_not_found)" \
  "$(BK)" "ERR club_not_found"
as $ADM "insert into clubs (name, slug) values ('Half done', 'half-done')" >/dev/null
HALF=$(q "select id from clubs where slug = 'half-done'")
q "insert into courts (club_id, name, sport, active, sort) values ('$HALF', 'C1', 'padel', true, 1)" >/dev/null
chk "N7b a signed-in write of a booking at a club MatchSlot has not approved is refused by the database itself (club_not_approved), whatever path it takes" \
  "$($PSQL -X -q -At -d $T -c "begin; set local request.jwt.claim.sub = '$REC'; insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, price_usd, fee_usd, created_by) select '$HALF', id, date_trunc('day', now()) + interval '3 days 12 hours', date_trunc('day', now()) + interval '3 days 13 hours', 'confirmed', 'staff', 'x', 20, 0, '$REC' from courts where club_id = '$HALF'; rollback;" 2>&1 | clean)" \
  "ERR club_not_approved"
chk "N8 the old admin switch cannot skip approval: making 'Half done' visible directly is refused" \
  "$(as $ADM "update clubs set active = true where slug = 'half-done'")" "ERR club_not_approved"
chk "N9 publish: visible to players, state published, first publication recorded, access-log row; now the desk can book" \
  "$(as $ADM "select admin_set_club_published('$NEW', true)") $(as $PLY "select count(*) from clubs where id = '$NEW'") $(q "select first_published_at is not null from clubs where id = '$NEW'") $(q "select count(*) from club_access_log where club_id = '$NEW' and action = 'club_published'") $(r=$(BK); [ ${#r} = 36 ] && echo booked || echo "$r")" \
  "published 1 t 1 booked"
chk "N10 temporarily unpublished: a reason is required; hidden; the booking made stays confirmed" \
  "$(as $ADM "select admin_set_club_published('$NEW', false)") $(as $ADM "select admin_set_club_published('$NEW', false, 'renovation until January')") $(as $PLY "select count(*) from clubs where id = '$NEW'") $(q "select string_agg(status::text, ',') from bookings where club_id = '$NEW'")" \
  "ERR reason_required unpublished 0 confirmed"
# D-A1 (decided 11 Dec): once approved, the club is no longer in onboarding; MatchSlot only reads its data
chk "N10b D-A1: after approval the platform admin cannot change the club's data (prices, address); the owner can" \
  "$(as $ADM "delete from price_rules where club_id = '$NEW' returning 1" | grep -c 1) $(as $ADM "update clubs set address = 'x' where id = '$NEW'") $(q "select count(*) > 0 from price_rules where club_id = '$NEW'")" "0 ERR forbidden t"
as $OWN "delete from price_rules where club_id = '$NEW'" >/dev/null
chk "N11 losing a required item (prices removed): the state says incomplete, naming it, and republishing is refused" \
  "$(ST) $(MISS) $(as $ADM "select admin_set_club_published('$NEW', true)")" "incomplete prices ERR club_not_ready"
as $OWN "insert into price_rules (club_id, weekday_mask, start_time, end_time, price_usd, sort) values ('$NEW', 127, '00:00', '23:59:59', 24, 1)" >/dev/null
chk "N12 resumed: fixed, republished; the unpublish reason is cleared, the first publication kept" \
  "$(as $ADM "select admin_set_club_published('$NEW', true)") $(q "select (unpublished_reason is null) || ' ' || (first_published_at < now()) from clubs where id = '$NEW'")" "published true true"
chk "N13 the checklist: managers and owners of the club and MatchSlot read it; a receptionist, a player and another club's manager get not_found" \
  "$(as $OWN "select count(*) > 10 from club_onboarding_status('$NEW')") $(as $REC "select count(*) from club_onboarding_status('$NEW')") $(as $PLY "select count(*) from club_onboarding_status('$NEW')") $(as $MAN "select count(*) from club_onboarding_status('$NEW')")" \
  "t ERR not_found ERR not_found ERR not_found"
chk "N14 recommended items are listed but never block: description, photos, facilities, weekly schedule missing, still published" \
  "$(as $ADM "select string_agg(item, ',' order by item) from club_onboarding_status('$NEW') where not required and not ok") $(ST)" "description,facilities,photos,weekly_schedule published"
echo
echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "ONBOARDING: PASS${CONTROL:+ (CONTROL=$CONTROL)}" || { echo "ONBOARDING: FAIL${CONTROL:+ (CONTROL=$CONTROL)}"; exit 1; }
