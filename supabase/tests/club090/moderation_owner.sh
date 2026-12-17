#!/usr/bin/env bash
# Paul's moderation policy (16 Dec night), enforced in 0151, tested on the real functions and with real overlapping
# sessions. LOCAL ONLY: a scratch copy of courtbook_test (all migrations).
#   M1  suspending the only owner hides the published club at once; recorded (access log, reason); existing bookings and
#       staff roles kept; no new booking, from a player or the desk; the staff still read and cancel existing bookings
#   M2  with another eligible owner, the club stays published
#   M3  a suspended or closing co-owner is no eligible owner: suspending the other owner hides the club
#   M4  two co-owners suspended at the same moment: hidden exactly once (both orders of commit, one log row)
#   M5  nobody is promoted: managers and receptionists keep their roles, no new owner
#   M6  lifting the suspension republishes nothing; the owner publishes again explicitly; while no owner can run the
#       club, nobody can publish it (the owner, or an admin)
#   M7  suspension racing a transfer approval (both orders): never published without an eligible owner
#   M8  suspension racing the owner's publication (both orders): never published without an eligible owner
#   M9  deletion with a suspended co-owner: the closing owner is the club's last eligible owner, so the deletion is held for a
#       hand-over (before: the owner left and the club stayed published with only a suspended owner); the hand-over does
#       not take the suspended co-owner as "owner present"
#   M10 suspension racing a co-owner's account deletion (both orders): never published without an eligible owner unless a
#       hand-over is pending
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/moderation_owner.sh
# CONTROL=no_trigger: the suspension trigger removed -> M1 must fail.
# CONTROL=no_lock: club_hide_without_owner reads the owners without the members lock and club lock -> M4 must fail.
# CONTROL=membership: club_operational_owner_exists counts any owner (the old membership rule) -> M3, M9 and M11 must fail.
# CONTROL=no_hold_hide: staff_close_internal does not hide the club when it holds the deletion -> M12 must fail.
# CONTROL=admin_republish: admin_set_club_published without the rule-6 refusal -> M6 must fail.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=moderation_owner_q
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template ${SRC:-courtbook_test}" >/dev/null 2>&1 || { echo "needs courtbook_test"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
. supabase/tests/lib/mutate.sh
[ "${CONTROL:-}" = no_trigger ] && mutate_sql $T no_trigger "drop trigger account_suspensions_hide_clubs on account_suspensions" "select not exists (select 1 from pg_trigger where tgname = 'account_suspensions_hide_clubs')"
[ "${CONTROL:-}" = no_lock ] && mutate_fn $T 'club_hide_without_owner(uuid,text,uuid)' "  perform lock_club_members(p_club);
  select * into c from clubs where id = p_club for no key update;" "  select * into c from clubs where id = p_club;"
[ "${CONTROL:-}" = membership ] && mutate_fn $T 'club_operational_owner_exists(uuid,uuid)' "and not club_powers_barred(s.profile_id)" "and true"
[ "${CONTROL:-}" = admin_republish ] && mutate_fn $T 'admin_set_club_published(uuid,boolean,text)' "then raise exception 'owner_must_publish'" "then null"
[ "${CONTROL:-}" = no_hold_hide ] && mutate_fn $T 'staff_close_internal(uuid,text)' "perform club_hide_without_owner(m.club_id," "perform 1 where false and club_hide_without_owner(m.club_id,"
mutation_required
FRESH="json_build_object('sub', '\$WHO', 'amr', json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)))::text"
claims() { echo "select set_config('request.jwt.claims', ${FRESH//\$WHO/$1}, false)"; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$(claims "$1")" -c "$2" 2>&1 \
       | sed -n '3,$p' | sed 's/^ERROR: *//' | grep -vE '^(DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]*\^' | tail -1; }
held() { ( $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$2', false)" -c "$(claims "$2")" \
           -c "begin" -c "$3" -c "select pg_sleep($4)" -c "commit" 2>&1 | sed 's/^ERROR: *//' > "$1" ) & }
pass=0; fail=0
ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
has() { echo "$1" | grep -q -- "$2"; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@mod.test', now()) returning id")
       db "update profiles set name = '$1', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'web' where id = '$id'" >/dev/null; echo "$id"; }
ADM=$(mk admin); ADM2=$(mk admin2); db "update profiles set roles = '{player,admin}' where id in ('$ADM', '$ADM2')" >/dev/null
TOWN=$(db "select id from towns limit 1")
active() { db "select active from clubs where id = '$1'"; }
ownerless_published() { db "select count(*) from clubs c where c.active and c.slug like '%-mod' and exists (select 1 from club_staff s where s.club_id = c.id and s.role = 'owner')
                             and not exists (select 1 from club_staff s where s.club_id = c.id and s.role = 'owner' and not club_powers_barred(s.profile_id))"; }
# a real, published club (approved, set up by its owner through the app's functions); staff: a manager and a receptionist
club() { local c; c=$(db "insert into clubs (name, slug, active, approved_at, is_demo) values ('$1', '$2', false, now(), false) returning id")
  db "insert into club_staff (club_id, profile_id, role) values ('$c', '$3', 'owner')" >/dev/null
  as "$3" "select update_club_settings('$c', '08:00', '23:00', 30, 60, 120, 6, 10, 14, 'x', '$TOWN', 34.25, 35.66)" >/dev/null
  as "$3" "insert into courts (club_id, name, sport) values ('$c', 'Court 1', 'padel')" >/dev/null
  as "$3" "select set_club_base_prices('$c', 20, '[]'::jsonb, true)" >/dev/null
  as "$3" "select set_club_contact('$c', '+961 6 555 555', 'c@mod.test')" >/dev/null
  as "$3" "select set_club_venue('$c', 'Courts', null, 'Port road', false, false, false, false, false, false, false)" >/dev/null
  local r; r=$(as "$3" "select club_set_published('$c', true, null)"); [ "$(active $c)" = t ] || { echo "fixture: $1 not published: $r" >&2; }
  echo "$c"; }
suspend() { as "$ADM" "select admin_suspend('$1', 'confirmed abuse')"; }

# M1
O1=$(mk owner1); MG=$(mk manager1); RC=$(mk reception1); PL=$(mk player1); PL2=$(mk player2)
C1=$(club "Mod One" one-mod "$O1"); db "insert into club_staff (club_id, profile_id, role) values ('$C1', '$MG', 'manager'), ('$C1', '$RC', 'receptionist')" >/dev/null
K1=$(db "select id from courts where club_id = '$C1'")
S=$(db "select to_char(((current_date + 2) + time '18:00') at time zone 'Asia/Beirut', 'YYYY-MM-DD\"T\"HH24:MI:SSOF')"); S2=$(db "select to_char(((current_date + 2) + time '20:00') at time zone 'Asia/Beirut', 'YYYY-MM-DD\"T\"HH24:MI:SSOF')")
B1=$(as "$PL" "select booking_id from book_at_desk('$K1', '$S'::timestamptz, '$S'::timestamptz + interval '1 hour', gen_random_uuid())")
R=$(suspend "$O1")
LOG=$(db "select count(*) || '|' || max(reason) from club_access_log where club_id = '$C1' and action = 'club_unpublished' and actor_rank = 'system'")
NB=$(as "$PL2" "select booking_id from book_at_desk('$K1', '$S2'::timestamptz, '$S2'::timestamptz + interval '1 hour', gen_random_uuid())")
ND=$(as "$MG" "select staff_book_req('$C1', '$K1', '$S2'::timestamptz, '$S2'::timestamptz + interval '1 hour', 'Walk In', null, gen_random_uuid())")
SEE=$(as "$RC" "select count(*) from desk_bookings('$C1', '$S'::timestamptz - interval '1 hour', '$S'::timestamptz + interval '2 hours', null) where id = '$B1'")
ok "M1 the only owner suspended: hidden at once, logged with its reason; the booking and the staff stay; no new booking (player or desk); the desk still sees it" \
   "$( [ "$(active $C1)" = f ] && echo "$LOG" | grep -q '^1|automatic: no eligible owner' && [ "$(db "select status from bookings where id = '$B1'")" = confirmed ] \
       && [ "$(db "select count(*) from club_staff where club_id = '$C1'")" = 3 ] && has "$NB" club_not_found && has "$ND" club_not_found && [ "$SEE" = 1 ] && echo yes)" \
   "active=$(active $C1) log=$LOG new=$NB desk=$ND seen=$SEE / $R"
CX=$(as "$MG" "select club_cancel_booking('$B1', true)")
ok "M1b the manager can still cancel the existing booking (cancelled by the club)" "$( [ "$(db "select status from bookings where id = '$B1'")" = cancelled ] && echo yes)" "$CX / $(db "select status, cancelled_cause from bookings where id = '$B1'")"
ok "M5 nobody is promoted: the manager and the receptionist keep their roles; still one owner (suspended)" \
   "$( [ "$(db "select string_agg(role, ',' order by role) from club_staff where club_id = '$C1'")" = "manager,owner,receptionist" ] && echo yes)" "$(db "select string_agg(role, ',' order by role) from club_staff where club_id = '$C1'")"
# M6
as "$ADM" "select admin_unsuspend('$O1', 'appeal accepted')" >/dev/null
A6=$(active $C1)
db "insert into account_suspensions (profile_id, reason) values ('$O1', 'again')" >/dev/null
P1=$(as "$O1" "select club_set_published('$C1', true, null)"); P2=$(as "$ADM" "select admin_set_club_published('$C1', true, null)")
db "delete from account_suspensions where profile_id = '$O1'" >/dev/null
P2b=$(as "$ADM" "select admin_set_club_published('$C1', true, null)")
P3=$(as "$O1" "select club_set_published('$C1', true, null)")
ok "M6 lifting the suspension republishes nothing; suspended, the owner cannot publish; MatchSlot cannot republish it (owner_must_publish, suspended or not); the owner publishes explicitly" \
   "$( [ "$A6" = f ] && echo "$P1" | grep -qE 'not_found' && has "$P2" owner_must_publish && has "$P2b" owner_must_publish && [ "$(active $C1)" = t ] && echo yes)" "$A6 / $P1 / $P2 / $P2b / $P3"
# the publish requirement itself (not only rule 6's marker): a club whose owners are all suspended is not ready
OQ=$(mk ownerQ); CQ=$(club "Mod Ready" ready-mod "$OQ"); as "$ADM" "select admin_set_club_published('$CQ', false, 'checking')" >/dev/null
db "alter table account_suspensions disable trigger account_suspensions_hide_clubs" >/dev/null; suspend "$OQ" >/dev/null; db "alter table account_suspensions enable trigger account_suspensions_hide_clubs" >/dev/null
PQ=$(as "$ADM" "select admin_set_club_published('$CQ', true, null)")
ok "M6b publishing needs an owner who can run the club: with its only owner suspended, MatchSlot's publish is refused (club_not_ready)" "$(has "$PQ" club_not_ready && [ "$(active $CQ)" = f ] && echo yes)" "$PQ"
ML=$(db "select count(*) from moderation_log where action = 'club_hidden' and profile_id = '$O1' and note like 'Mod One (%automatic: no eligible owner%'")
ok "M1c the hiding is in the administrators' moderation log too (club_hidden, the suspended owner, the club, the reason)" "$( [ "$ML" = 1 ] && echo yes)" "$ML"
# M2 and M3
OA=$(mk ownerA); OB=$(mk ownerB); C2=$(club "Mod Two" two-mod "$OA"); db "insert into club_staff (club_id, profile_id, role) values ('$C2', '$OB', 'owner')" >/dev/null
suspend "$OA" >/dev/null
ok "M2 another eligible owner remains: the club stays published" "$( [ "$(active $C2)" = t ] && echo yes)" "$(active $C2)"
suspend "$OB" >/dev/null
ok "M3 the remaining owner suspended too (the first one is no eligible owner): hidden" "$( [ "$(active $C2)" = f ] && [ "$(ownerless_published)" = 0 ] && echo yes)" "$(active $C2)"
# M4: two co-owners suspended at the same moment
OC=$(mk ownerC); OD=$(mk ownerD); C4=$(club "Mod Four" four-mod "$OC"); db "insert into club_staff (club_id, profile_id, role) values ('$C4', '$OD', 'owner')" >/dev/null
held /tmp/mod_m4.txt "$ADM" "select admin_suspend('$OC', 'confirmed abuse')" 1.5
sleep 0.4; R=$(as "$ADM2" "select admin_suspend('$OD', 'confirmed abuse')"); wait
ok "M4 two co-owners suspended at the same moment: the club is hidden (the second waits for the first), logged once" \
   "$( [ "$(active $C4)" = f ] && [ "$(db "select count(*) from club_access_log where club_id = '$C4' and action = 'club_unpublished'")" = 1 ] && echo yes)" "active=$(active $C4) / $R / $(cat /tmp/mod_m4.txt | tail -1)"
# M11: the last owner who can run a published club cannot leave or be demoted while the other owner is suspended
OI=$(mk ownerI); OJ=$(mk ownerJ); C11=$(club "Mod Eleven" eleven-mod "$OI"); db "insert into club_staff (club_id, profile_id, role) values ('$C11', '$OJ', 'owner')" >/dev/null
db "alter table account_suspensions disable trigger account_suspensions_hide_clubs" >/dev/null; suspend "$OJ" >/dev/null; db "alter table account_suspensions enable trigger account_suspensions_hide_clubs" >/dev/null
R11=$(db "delete from club_staff where club_id = '$C11' and profile_id = '$OI'"); R11b=$(db "update club_staff set role = 'manager' where club_id = '$C11' and profile_id = '$OI'")
ok "M11 the last owner who can run a published club cannot be removed or demoted while the other owner is suspended (last_owner)" \
   "$(has "$R11" last_owner && has "$R11b" last_owner && [ "$(db "select role from club_staff where club_id = '$C11' and profile_id = '$OI'")" = owner ] && echo yes)" "$R11 / $R11b"
# M7: suspension racing a transfer approval, both orders
for order in a b; do
  O=$(mk owner7$order); Q=$(mk recip7$order); C=$(club "Mod Seven $order" seven$order-mod "$O"); db "insert into club_staff (club_id, profile_id, role) values ('$C', '$Q', 'manager')" >/dev/null
  TR=$(as "$O" "select request_ownership_transfer('$C', '$Q', 'manager')"); as "$Q" "select accept_ownership_transfer('$TR')" >/dev/null
  if [ $order = a ]; then held /tmp/mod_m7.txt "$ADM" "select approve_ownership_transfer('$TR', true, 'checked the new owner')" 1.5; sleep 0.4; R=$(as "$ADM2" "select admin_suspend('$O', 'confirmed abuse')")
  else held /tmp/mod_m7.txt "$ADM2" "select admin_suspend('$O', 'confirmed abuse')" 1.5; sleep 0.4; R=$(as "$ADM" "select approve_ownership_transfer('$TR', true, 'checked the new owner')"); fi; wait
  eval "M7$order=\"active=$(active $C) owner=$(db "select string_agg(role, ',') from club_staff where club_id = '$C' and profile_id = '$Q'") / $R\""
done
ok "M7 suspension racing a transfer approval (approval first: the new owner runs it, still published; suspension first: hidden, then owned by the new owner, not republished): never published without an eligible owner" \
   "$(echo "$M7a" | grep -q '^active=t owner=owner' && echo "$M7b" | grep -q '^active=f owner=owner' && [ "$(ownerless_published)" = 0 ] && echo yes)" "$M7a // $M7b"
# M8: suspension racing the owner's publication, both orders
for order in a b; do
  O=$(mk owner8$order); C=$(club "Mod Eight $order" eight$order-mod "$O"); as "$O" "select club_set_published('$C', false, 'repairs')" >/dev/null
  if [ $order = a ]; then held /tmp/mod_m8.txt "$O" "select club_set_published('$C', true, null)" 1.5; sleep 0.4; R=$(as "$ADM" "select admin_suspend('$O', 'confirmed abuse')")
  else held /tmp/mod_m8.txt "$ADM" "select admin_suspend('$O', 'confirmed abuse')" 1.5; sleep 0.4; R=$(as "$O" "select club_set_published('$C', true, null)"); fi; wait
  eval "M8$order=\"active=$(active $C) / $R / $(tail -1 /tmp/mod_m8.txt)\""
done
ok "M8 suspension racing the owner's publication (publish first: hidden right after; suspension first: the publication is refused): hidden either way" \
   "$(echo "$M8a" | grep -q '^active=f' && echo "$M8b" | grep -q '^active=f' && [ "$(ownerless_published)" = 0 ] && echo yes)" "$M8a // $M8b"
# M9: a co-owner suspended, then the other owner deletes the account
OE=$(mk ownerE); OF=$(mk ownerF); C9=$(club "Mod Nine" nine-mod "$OE"); db "insert into club_staff (club_id, profile_id, role) values ('$C9', '$OF', 'owner')" >/dev/null
suspend "$OF" >/dev/null; R=$(as "$OE" "select close_my_account('web')")
H=$(db "select id from club_ownership_handovers where club_id = '$C9' and status = 'pending'")
ok "M9 with the co-owner suspended, the deleting owner is the last eligible one: held for a hand-over (not left with a suspended owner)" \
   "$(has "$R" '"handovers": 1' && [ -n "$H" ] && [ "$(db "select status || ':' || held_reason from account_deletions where subject_id = '$OE'")" = "held:ownership_handover" ] && echo yes)" "$R"
R=$(as "$ADM" "select admin_resolve_ownership_handover('$H', 'club_hidden', null, 'no owner who can run the club')")
ok "M9b the hand-over does not take the suspended co-owner as 'owner present': the admin's decision applies (hidden)" \
   "$(has "$R" '"status": "club_hidden"' && [ "$(active $C9)" = f ] && echo yes)" "$R"
# M10: suspension racing a co-owner's deletion, both orders
for order in a b; do
  OG=$(mk ownerG$order); OH=$(mk ownerH$order); C=$(club "Mod Ten $order" ten$order-mod "$OG"); db "insert into club_staff (club_id, profile_id, role) values ('$C', '$OH', 'owner')" >/dev/null
  if [ $order = a ]; then held /tmp/mod_m10.txt "$OG" "select close_my_account('web')" 1.5; sleep 0.4; R=$(as "$ADM" "select admin_suspend('$OH', 'confirmed abuse')")
  else held /tmp/mod_m10.txt "$ADM" "select admin_suspend('$OH', 'confirmed abuse')" 1.5; sleep 0.4; R=$(as "$OG" "select close_my_account('web')"); fi; wait
  [ "$(db "select count(*) from account_deletions where subject_id = '$OG'")" = 0 ] && has "$R$(cat /tmp/mod_m10.txt)" staff_role && as "$OG" "select close_my_account('web')" >/dev/null
  eval "M10$order=\"active=$(active $C) handover=$(db "select count(*) from club_ownership_handovers where club_id = '$C' and status = 'pending'") del=$(db "select status || ':' || coalesce(held_reason, '') from account_deletions where subject_id = '$OG'")\""
done
ok "M10 suspension racing a co-owner's deletion (both orders): never a published club without an eligible owner (a pending hand-over included)" \
   "$( [ "$(ownerless_published)" = 0 ] && echo yes)" "$M10a // $M10b"
# M12 (Paul, 16 Dec late night): the last eligible owner closes the account; the deletion is held for a hand-over. The club
# must not keep taking new bookings meanwhile; existing bookings and staff access stay; the outcome republishes nothing
OK1=$(mk ownerK); MK=$(mk managerK); PK=$(mk playerK); PK2=$(mk playerK2); NK=$(mk newownerK)
C12=$(club "Mod Twelve" twelve-mod "$OK1"); db "insert into club_staff (club_id, profile_id, role) values ('$C12', '$MK', 'manager'), ('$C12', '$NK', 'receptionist')" >/dev/null
K12=$(db "select id from courts where club_id = '$C12'")
B12=$(as "$PK" "select booking_id from book_at_desk('$K12', '$S'::timestamptz, '$S'::timestamptz + interval '1 hour', gen_random_uuid())")
S3=$(db "select to_char(((current_date + 3) + time '18:00') at time zone 'Asia/Beirut', 'YYYY-MM-DD\"T\"HH24:MI:SSOF')")
B12c=$(as "$PK" "select booking_id from book_at_desk('$K12', '$S3'::timestamptz, '$S3'::timestamptz + interval '1 hour', gen_random_uuid())")
R=$(as "$OK1" "select close_my_account('web')")
H12=$(db "select id from club_ownership_handovers where club_id = '$C12' and status = 'pending'")
NB=$(as "$PK2" "select booking_id from book_at_desk('$K12', '$S2'::timestamptz, '$S2'::timestamptz + interval '1 hour', gen_random_uuid())")
ND=$(as "$MK" "select staff_book_req('$C12', '$K12', '$S2'::timestamptz, '$S2'::timestamptz + interval '1 hour', 'Walk In', null, gen_random_uuid())")
SEE=$(as "$MK" "select count(*) from desk_bookings('$C12', '$S'::timestamptz - interval '1 hour', '$S'::timestamptz + interval '2 hours', null) where id = '$B12'")
LOG=$(db "select count(*) from club_access_log where club_id = '$C12' and action = 'club_unpublished' and actor_rank = 'system' and reason like 'automatic: no eligible owner%'")
ok "M12 the last eligible owner's deletion is held for a hand-over: the club is hidden at once and logged; no new booking (player or desk); the booking and the staff stay; the desk sees it" \
   "$( [ -n "$H12" ] && [ "$(active $C12)" = f ] && [ "$LOG" = 1 ] && has "$NB" club_not_found && has "$ND" club_not_found && [ "$(db "select status from bookings where id = '$B12'")" = confirmed ] \
       && [ "$(db "select count(*) from club_staff where club_id = '$C12'")" = 3 ] && [ "$SEE" = 1 ] && echo yes)" "active=$(active $C12) handover=$H12 log=$LOG new=$NB desk=$ND seen=$SEE / $R"
PSEE=$(as "$PK" "select count(*) from bookings where id in ('$B12', '$B12c')"); PCX=$(as "$PK" "select cancel_booking('$B12c')")
ok "M12c at the hidden club the player still sees their bookings and cancels one" "$( [ "$PSEE" = 2 ] && [ "$(db "select status from bookings where id = '$B12c'")" = cancelled ] && echo yes)" "seen=$PSEE / $PCX / $(db "select status from bookings where id = '$B12c'")"
P12=$(as "$ADM" "select admin_set_club_published('$C12', true, null)")
R=$(as "$ADM" "select admin_resolve_ownership_handover('$H12', 'new_owner', '$NK', 'the receptionist takes over the club')")
A12=$(active $C12); PN=$(as "$NK" "select club_set_published('$C12', true, null)")
ok "M12b while held MatchSlot cannot republish (owner_must_publish); the hand-over names a new owner and publishes nothing; the new owner publishes it" \
   "$(has "$P12" owner_must_publish && has "$R" new_owner && [ "$A12" = f ] && [ "$(active $C12)" = t ] && [ "$(db "select status from bookings where id = '$B12'")" = confirmed ] && echo yes)" "$P12 / $R / $A12 / $PN"
ok "M13 no published club is left without an eligible owner anywhere in this run" "$( [ "$(ownerless_published)" = 0 ] && echo yes)" "$(ownerless_published)"
echo "summary: $pass PASS, $fail FAIL"
[ $fail = 0 ] && echo "MODERATION: OWNER POLICY: PASS" || { echo "MODERATION: OWNER POLICY: FAIL"; exit 1; }
