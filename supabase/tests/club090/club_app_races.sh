#!/usr/bin/env bash
# WS2 (16 Dec night): club registration under real concurrency. Two database sessions overlap for real: the first holds
# its transaction open (pg_sleep) while the second arrives, in both orders where the order matters. Each case states the
# invariant that must hold whatever the interleaving. LOCAL ONLY: a scratch copy of courtbook_test (all migrations).
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/club_app_races.sh
# CONTROL=nolock: club_application_save without its request-id advisory lock -> X1 must fail (two drafts).
# CONTROL=noapprovelock: admin_decide_club_application reads the application without FOR UPDATE -> X3/X4 must fail.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=club_races_q
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template ${SRC:-courtbook_test}" >/dev/null 2>&1 || { echo "needs courtbook_test"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
. supabase/tests/lib/mutate.sh
[ "${CONTROL:-}" = nolock ] && mutate_fn $T 'club_application_save(uuid,integer,jsonb)' "perform pg_advisory_xact_lock(hashtextextended('club_application_request:' || me || ':' || t, 0));" "null;"
if [ "${CONTROL:-}" = noapprovelock ]; then
  ORIG=$($PSQL -X -At -q -d $T -c "select pg_get_functiondef('admin_decide_club_application(uuid,text,text,integer,text,uuid)'::regprocedure)")
  mutate_text $T admin_decide_nolock "$ORIG" "$(echo "$ORIG" | sed -E 's/(from club_applications where id = p_id) for update/\1/')"
fi
mutation_required
# signed in with a fresh sign-in (account deletion's 10-minute rule)
FRESH="json_build_object('sub', '\$WHO', 'amr', json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)))::text"
claims() { echo "select set_config('request.jwt.claims', ${FRESH//\$WHO/$1}, false)"; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$(claims "$1")" -c "$2" 2>&1 \
       | sed -n '3,$p' | sed 's/^ERROR: *//' | grep -vE '^(DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]*\^' | tail -1; }
# held <file> <who> <sql> <seconds>: run sql in a transaction held open for <seconds>, in the background
held() { ( $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$2', false)" -c "$(claims "$2")" \
           -c "begin" -c "$3" -c "select pg_sleep($4)" -c "commit" 2>&1 | sed 's/^ERROR: *//' > "$1" ) & }
pass=0; fail=0
ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
has() { echo "$1" | grep -q -- "$2"; }
jget() { echo "$1" | sed -n "s/.*\"$2\": *\"\{0,1\}\([^\",}]*\).*/\1/p"; }
rev() { db "select revision from club_applications where id = '$1'"; }

db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@races.test', now()) returning id")
       [ "${2:-adult}" = adult ] && db "update profiles set age_confirmed_at = now(), age_confirmed_via = 'web' where id = '$id'" >/dev/null; echo "$id"; }
ADM=$(mk admin1); ADM2=$(mk admin2); P1=$(mk p1); P2=$(mk p2); P3=$(mk p3); P4=$(mk p4); P5=$(mk p5); P6=$(mk p6); P7=$(mk p7); P8=$(mk p8)
MINOR=$(mk minor noage)
db "update profiles set roles = '{player,admin}' where id in ('$ADM', '$ADM2')" >/dev/null
TOWN=$(db "select id from towns limit 1")
s1() { echo "{\"kind\":\"new_club\",\"country\":\"LB\",\"club_name\":\"$1\",\"sports\":[\"padel\"],\"description\":\"Courts.\"}"; }
S2="{\"town_id\":\"$TOWN\",\"address\":\"Main road\",\"lat\":\"34.25\",\"lng\":\"35.66\",\"phone\":\"+961 3 123 456\",\"email\":\"club@example.test\"}"
s3() { echo "{\"applicant_name\":\"Applicant\",\"applicant_phone\":\"+961 3 999 000\",\"relationship\":\"${1:-owner}\",\"verification_method\":\"official_page_code\",\"evidence\":\"code in the bio\",\"declaration\":true}"; }
save() { local d="$4"; [ "$2" != null ] && d="{\"revision\":$(rev "$2"),${d#\{}"; as "$1" "select club_application_save($( [ "$2" = null ] && echo null || echo "'$2'"), $3, '$d'::jsonb)"; }
# a complete, submitted application; prints its id
submitted() { local id; id=$(jget "$(save "$1" null 1 "$(s1 "$2")")" id); save "$1" "$id" 2 "$S2" >/dev/null; save "$1" "$id" 3 "$(s3 "${3:-owner}")" >/dev/null
              as "$1" "select club_application_submit('$id', $(rev "$id"))" >/dev/null; echo "$id"; }

# X1: two devices repeat the first save with one request id at the same moment (lost answer + second tab)
RQ=$(db "select gen_random_uuid()")
held /tmp/cr_x1.txt "$P1" "select club_application_save(null, 1, '{\"request_id\":\"$RQ\",$(s1 "Twin Request Club" | cut -c2-)'::jsonb)" 1.5
sleep 0.4; R=$(as "$P1" "select club_application_save(null, 1, '{\"request_id\":\"$RQ\",$(s1 "Twin Request Club" | cut -c2-)'::jsonb)"); wait
ok "X1 two first saves with one request id at the same moment: ONE draft, both answers name it" \
   "$( [ "$(db "select count(*) from club_applications where applicant = '$P1'")" = 1 ] && [ "$(jget "$(cat /tmp/cr_x1.txt)" id)" = "$(jget "$R" id)" ] && echo yes)" "$(db "select count(*) from club_applications where applicant = '$P1'") / $R"

# X2: two devices of one person start the same club at the same moment with different request ids
held /tmp/cr_x2.txt "$P2" "select club_application_save(null, 1, '$(s1 "Twin Device Club")'::jsonb)" 1.5
sleep 0.4; R=$(as "$P2" "select club_application_save(null, 1, '$(s1 "twin-device club!")'::jsonb)"); wait
ok "X2 two devices start the same club at once: one open application; the other is refused (same club name)" \
   "$( [ "$(db "select count(*) from club_applications where applicant = '$P2' and status not in ('withdrawn', 'rejected')")" = 1 ] && has "$R" application_already_open && echo yes)" "$(db "select count(*) from club_applications where applicant = '$P2'") / $R"

# X3: approval racing the applicant's withdrawal, both orders; never "withdrawn" with a club, never two outcomes
A=$(submitted "$P3" "Race Withdraw One")
held /tmp/cr_x3a.txt "$ADM" "select admin_decide_club_application('$A', 'approve', 'verified on instagram', $(rev "$A"), 'official_page_code')" 1.5
sleep 0.4; W=$(as "$P3" "select club_application_withdraw('$A')"); wait
ST=$(db "select status || '|' || (club_id is not null) from club_applications where id = '$A'")
ok "X3a approval first, withdrawal arrives during it: approved with its club; the withdrawal is refused (not_editable)" \
   "$( [ "$ST" = "approved|true" ] && has "$W" not_editable && echo yes)" "$ST / $W / $(tail -1 /tmp/cr_x3a.txt)"
B=$(submitted "$P3" "Race Withdraw Two")
held /tmp/cr_x3b.txt "$P3" "select club_application_withdraw('$B')" 1.5
sleep 0.4; D=$(as "$ADM" "select admin_decide_club_application('$B', 'approve', 'verified on instagram', $(rev "$B"), 'official_page_code')"); wait
ST=$(db "select status || '|' || (club_id is not null) from club_applications where id = '$B'")
ok "X3b withdrawal first, approval arrives during it: withdrawn, no club; the approval is refused" \
   "$( [ "$ST" = "withdrawn|false" ] && [ "$(db "select count(*) from clubs where name = 'Race Withdraw Two'")" = 0 ] && ! has "$D" '"status": "approved"' && echo yes)" "$ST / $D"

# X4: approval racing the applicant's account deletion, both orders
A=$(submitted "$P4" "Race Delete One")
held /tmp/cr_x4a.txt "$ADM" "select admin_decide_club_application('$A', 'approve', 'verified on instagram', $(rev "$A"), 'official_page_code')" 1.5
sleep 0.4; C=$(as "$P4" "select close_my_account('web')"); wait
OWN=$(db "select count(*) from club_staff s join clubs c on c.id = s.club_id where c.name = 'Race Delete One' and s.profile_id = '$P4' and s.role = 'owner'")
DEL=$(db "select status || '|' || coalesce(held_reason, '') from account_deletions where subject_id = '$P4'")
HO=$(db "select count(*) from club_ownership_handovers h join clubs c on c.id = h.club_id where c.name = 'Race Delete One' and h.status = 'pending'")
# Either interleaving is safe: the deletion sees the new ownership and is held for a hand-over, or (it read the person's
# roles before the approval committed) it is refused as staff_role and changes nothing; then a retry is held.
if [ "$DEL" = "" ] && has "$C" staff_role; then
  C2=$(as "$P4" "select close_my_account('web')")
  DEL=$(db "select status || '|' || coalesce(held_reason, '') from account_deletions where subject_id = '$P4'")
  HO=$(db "select count(*) from club_ownership_handovers h join clubs c on c.id = h.club_id where c.name = 'Race Delete One' and h.status = 'pending'")
  C="$C, then retried: $C2"
fi
ok "X4a approval first, deletion during it: the owner's deletion ends held for a hand-over (directly, or refused unchanged then held on retry); never ownerless, never stuck" \
   "$( { [ "$OWN" = 1 ] && [ "$DEL" = "held|ownership_handover" ] && [ "$HO" = 1 ]; } && echo yes)" "owner=$OWN deletion=$DEL handovers=$HO / $C"
B=$(submitted "$P5" "Race Delete Two")
held /tmp/cr_x4b.txt "$P5" "select close_my_account('web')" 1.5
sleep 0.4; D=$(as "$ADM" "select admin_decide_club_application('$B', 'approve', 'verified on instagram', $(rev "$B"), 'official_page_code')"); wait
ok "X4b deletion first, approval during it: refused; no club, nobody made owner" \
   "$( ! has "$D" '"status": "approved"' && [ "$(db "select count(*) from clubs where name = 'Race Delete Two'")" = 0 ] && echo yes)" "$D"

# X5: two claims on one club without an owner, approved at the same moment: one owner
CL=$(db "insert into clubs (name, slug, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes, active, in_service_before_090)
         values ('Ownerless Courts', 'ownerless-courts', 30, 6, '08:00', '23:00', 60, 120, true, true) returning id")
claim() { local id; id=$(jget "$(save "$1" null 1 '{"kind":"claim","target_club_slug":"ownerless-courts","sports":["padel"]}')" id)
          save "$1" "$id" 2 "$S2" >/dev/null; save "$1" "$id" 3 "$(s3)" >/dev/null; as "$1" "select club_application_submit('$id', $(rev "$id"))" >/dev/null; echo "$id"; }
C1=$(claim "$P6"); C2=$(claim "$P7")
held /tmp/cr_x5.txt "$ADM" "select admin_decide_club_application('$C1', 'approve', 'verified by phone call', $(rev "$C1"), 'club_phone_callback')" 1.5
sleep 0.4; D=$(as "$ADM2" "select admin_decide_club_application('$C2', 'approve', 'verified by phone call', $(rev "$C2"), 'club_phone_callback')"); wait
ok "X5 two claims on one club approved at once: exactly one owner; the second is refused (club_has_owner)" \
   "$( [ "$(db "select count(*) from club_staff where club_id = '$CL' and role = 'owner'")" = 1 ] && has "$D" club_has_owner && echo yes)" "$(db "select count(*) from club_staff where club_id = '$CL' and role = 'owner'") / $D"

# X6: approval and "changes requested" by two admins at once: one decision stands
A=$(submitted "$P8" "Two Admins Club")
held /tmp/cr_x6.txt "$ADM" "select admin_decide_club_application('$A', 'approve', 'verified on instagram', $(rev "$A"), 'official_page_code')" 1.5
sleep 0.4; D=$(as "$ADM2" "select admin_decide_club_application('$A', 'changes_requested', 'please add your phone', $(rev "$A"))"); wait
ok "X6 approval and a change request at once: the approval stands; the other is refused (the view is stale or decided)" \
   "$( [ "$(db "select status from club_applications where id = '$A'")" = approved ] && ! has "$D" '"status"' && echo yes)" "$D"

# X7: a proposed owner who has not confirmed being 18+ is refused, like an applicant
M=$(submitted "$P8" "Minor Owner Club" authorized_manager)
R=$(as "$ADM" "select admin_decide_club_application('$M', 'approve', 'owner confirmed by call', $(rev "$M"), 'club_phone_callback', '$MINOR')")
ok "X7 a named owner without a confirmed 18+ answer is refused; nothing created" \
   "$(has "$R" age && [ "$(db "select count(*) from clubs where name = 'Minor Owner Club'")" = 0 ] && echo yes)" "$R"

echo "summary: $pass PASS, $fail FAIL"
[ $fail = 0 ] && echo "CLUB APPLICATION RACES: PASS" || { echo "CLUB APPLICATION RACES: FAIL"; exit 1; }
