#!/usr/bin/env bash
# WS8 rehearsal (Main, 16 Dec): the staging test-account procedure, step by step, on a LOCAL scratch copy of
# courtbook_test (never staging). Proves each step's call answers as the procedure says, and that the six people end
# with exactly the intended permissions. Nothing here is run against staging.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/ws8_rehearsal.sh
set -u
PSQL=${PSQL:-psql}; T=ws8_rehearsal
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template ${SRC:-courtbook_test}" >/dev/null 2>&1 || { echo "needs courtbook_test (supabase/tests/run.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1"; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 | sed -n '2,$p' | sed 's/^ERROR: *//' | head -1; }
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
is() { [ "$1" = "$2" ] && echo yes; }

ADMIN=$(db "select id from profiles where 'admin' = any(roles) order by created_at limit 1")
ADMIN_STAFF0=$(db "select string_agg(club_id || ':' || role, ',' order by club_id) from club_staff where profile_id = '$ADMIN'")
[ -n "$ADMIN" ] || { echo "no admin in the fixture"; exit 2; }
BAT=$(db "select id from clubs where slug = 'batroun'")
# Step 0 (read only): staging's Batroun may or may not have an owner; rehearse the no-owner case, after checking the other
OWNER0=$(db "select profile_id from club_staff where club_id = '$BAT' and role = 'owner' limit 1")

# Step 1 (AUTH 1): five accounts, as Supabase "Add user" would create them (the profile row comes from the signup trigger)
declare -A U; for k in owner manager reception player other; do
  U[$k]=$(db "insert into auth.users (id, email) values (gen_random_uuid(), 'paul+ms-$k@example.test') returning id")
done
ok "S1 five accounts, each with its profile row" "$(is "$(db "select count(*) from profiles where id in ('${U[owner]}','${U[manager]}','${U[reception]}','${U[player]}','${U[other]}')")" 5)" "profiles missing"
# Step 2: first sign-in (18+, rules)
db "update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'web' where id in ('${U[owner]}','${U[manager]}','${U[reception]}','${U[player]}','${U[other]}')" >/dev/null

# Step 3 (AUTH 3): the admin assigns the owner, by email, with a reason
if [ -n "$OWNER0" ]; then
  R=$(as "$ADMIN" "select admin_set_club_owner_by_email('$BAT', 'paul+ms-owner@example.test', 'staging test owner (WS8)')")
  ok "S3a Batroun already has an owner: the assignment is refused as owner_exists (step 0 decides: transfer instead)" "$(echo "$R" | grep -q owner_exists && echo yes)" "$R"
  # rehearse the no-owner case: the fixture's owner is removed underneath the last-owner rule (local scratch copy only)
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -c "set session_replication_role = replica" -c "delete from club_staff where club_id = '$BAT' and role = 'owner'" >/dev/null
fi
R=$(as "$ADMIN" "select admin_set_club_owner_by_email('$BAT', 'paul+ms-owner@example.test', '')")
ok "S3b no reason: refused" "$(echo "$R" | grep -q reason_required && echo yes)" "$R"
R=$(as "$ADMIN" "select admin_set_club_owner_by_email('$BAT', 'PAUL+MS-OWNER@example.test ', 'staging test owner (WS8)')")
ok "S3c assigned (email matched case- and space-insensitively)" "$(is "$R" assigned)" "$R"
ok "S3d recorded in the club access log with the reason" "$(is "$(db "select count(*) from club_access_log where club_id = '$BAT' and subject = '${U[owner]}' and action = 'owner_assigned' and reason = 'staging test owner (WS8)' and actor = '$ADMIN'")" 1)" "no log row"
R=$(as "$ADMIN" "select admin_set_club_owner_by_email('$BAT', 'paul+ms-owner@example.test', 'again')")
ok "S3e a repeat answers unchanged (a lost answer can be retried)" "$(is "$R" unchanged)" "$R"

# Step 4: manager and receptionist by the real invitation flow
invite() { as "$1" "select create_club_invitation('$BAT', '$2', 'WS8')"; }
accept() { as "$1" "select accept_club_invitation('$2')"; }
inv_id() { db "select id from club_invitations where club_id = '$BAT' and accepted_by = '$1' order by created_at desc limit 1"; }
TOK=$(invite "${U[owner]}" manager)
ok "S4a the owner invites a manager (a one-time link)" "$( [ ${#TOK} -ge 60 ] && echo yes)" "$TOK"
A=$(accept "${U[manager]}" "$TOK")
ok "S4b the manager accepts: awaiting the club's confirmation, not yet a member" "$(echo "$A" | grep -q awaiting_confirmation && [ "$(as "${U[manager]}" "select count(*) from my_clubs() where slug = 'batroun'")" = 0 ] && echo yes)" "$A"
C=$(as "${U[owner]}" "select confirm_club_invitation('$(inv_id "${U[manager]}")', true)")
ok "S4c the owner confirms: the manager is a member at rank 2" "$( [ "$C" = confirmed ] && [ "$(as "${U[manager]}" "select rank from my_clubs() where slug = 'batroun'")" = 2 ] && echo yes)" "$C"
R=$(invite "${U[manager]}" manager)
ok "S4d a manager may NOT invite a manager" "$(echo "$R" | grep -q forbidden && echo yes)" "$R"
TOK=$(invite "${U[manager]}" receptionist)
A=$(accept "${U[reception]}" "$TOK")
C=$(as "${U[manager]}" "select confirm_club_invitation('$(inv_id "${U[reception]}")', true)")
ok "S4e the manager invites a receptionist, who accepts; the manager confirms: rank 1" "$( [ "$C" = confirmed ] && [ "$(as "${U[reception]}" "select rank from my_clubs() where slug = 'batroun'")" = 1 ] && echo yes)" "$A / $C"
R=$(invite "${U[reception]}" receptionist)
ok "S4f a receptionist may not invite anyone" "$(echo "$R" | grep -q forbidden && echo yes)" "$R"

# Step 5 (AUTH 5): Club B, created by the admin, unpublished and unapproved, with its owner
R=$(as "$ADMIN" "insert into clubs (name, slug) values ('MatchSlot Test Club B (staging)', 'ms-test-club-b') returning slug")
CB=$(db "select id from clubs where slug = 'ms-test-club-b'")
ok "S5a Club B created by the admin is NOT published and NOT approved (players never see it)" "$(is "$(db "select active::text || (approved_at is null)::text from clubs where id = '$CB'")" falsetrue)" "$R $(db "select active, approved_at from clubs where id = '$CB'")"
R=$(as "$ADMIN" "select admin_set_club_owner_by_email('$CB', 'paul+ms-other@example.test', 'staging cross-club test (WS8)')")
ok "S5b its owner assigned, recorded" "$(is "$R" assigned)" "$R"
ok "S5c a player cannot see Club B" "$(is "$(as "${U[player]}" "select count(*) from clubs where slug = 'ms-test-club-b'")" 0)" "visible"

# The result: each person's memberships, and the admin unchanged
ok "R1 the admin's own memberships are unchanged, and none at Club B (D-A1)" "$( [ "$(db "select string_agg(club_id || ':' || role, ',' order by club_id) from club_staff where profile_id = '$ADMIN'")" = "$ADMIN_STAFF0" ] && [ "$(db "select count(*) from club_staff where profile_id = '$ADMIN' and club_id = '$CB'")" = 0 ] && echo yes)" "changed"
R=$(as "${U[other]}" "select count(*) from my_clubs() where slug = 'batroun'"); ok "R2 Club B's owner is not a member of Batroun (my_clubs)" "$(is "$R" 0)" "$R"
ok "R3 the player belongs to no club" "$(is "$(as "${U[player]}" "select count(*) from my_clubs()")" 0)" "member"
# A few doors from the expected-permissions table, asked of the database
door() { as "$1" "$2" | grep -qiE "forbidden|not_found|denied|permission" && echo refused || echo open; }
R=$(as "${U[reception]}" "select count(*) from payments_list('$BAT', date_trunc('month', now())::date)")
ok "R4 receptionist: online payments give nothing (refused or no rows: the owner's)" "$(echo "$R" | grep -qE '^0$|forbidden|not_found' && echo yes)" "$R"
ok "R5 Club B's owner: Batroun's customers refused" "$(is "$(door "${U[other]}" "select count(*) from club_customers('$BAT', null, 50, 0)")" refused)" "open"
ok "R6 manager: Batroun's settings readiness opens" "$(is "$(door "${U[manager]}" "select count(*) from club_readiness('$BAT')")" open)" "refused"
ok "R7 receptionist: settings readiness refused" "$(is "$(door "${U[reception]}" "select count(*) from club_readiness('$BAT')")" refused)" "open"

# Cleanup (AUTH C): the owner removes manager and receptionist; the last owner cannot leave
for k in manager reception; do
  R=$(as "${U[owner]}" "select club_remove_member('$BAT', '${U[$k]}')" )
  ok "C1 the owner removes the $k" "$(is "$(db "select count(*) from club_staff where club_id = '$BAT' and profile_id = '${U[$k]}'")" 0)" "$R"
done
R=$(as "${U[owner]}" "select club_remove_member('$BAT', '${U[owner]}')")
ok "C2 the last owner cannot remove themselves (refused; still the owner)" "$(is "$(db "select count(*) from club_staff where club_id = '$BAT' and profile_id = '${U[owner]}' and role = 'owner'")" 1)" "$R"

echo "summary: $pass PASS, $fail FAIL"
[ $fail -eq 0 ] && echo "WS8 REHEARSAL: PASS" || { echo "WS8 REHEARSAL: FAIL"; exit 1; }
