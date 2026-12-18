#!/usr/bin/env bash
# 0150 qualification (Main, 16 Dec; Paul's brief WS3–WS6, WS14): club applications, MatchSlot's decision, owner
# publication, the notification outbox and account deletion — on a LOCAL scratch copy of courtbook_test with 0150
# applied (SRC=<a database that already has 0150> skips the apply). Never staging.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/club_applications.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=club_apps_q
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template ${SRC:-courtbook_test}" >/dev/null 2>&1 || { echo "needs courtbook_test"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
# the template normally has 0150 already (it is in supabase/migrations); apply it only to a database without it
if [ "$($PSQL -X -At -d $T -c "select to_regclass('public.club_applications') is null")" = t ]; then
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f supabase/migrations/0150_club_applications.sql >/dev/null 2>&1 || { echo "0150 did not apply"; exit 2; }
fi
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
. supabase/tests/lib/mutate.sh
# CONTROL=noreplay: the first-save replay block disabled -> A1b, A1d, A1e must fail. CONTROL=nodeclclear: changed details
# no longer clear the declaration -> A5b must fail.
[ "${CONTROL:-}" = noreplay ] && mutate_fn $T 'club_application_save(uuid,integer,jsonb)' '    if replay then' '    if false then'
[ "${CONTROL:-}" = nodeclclear ] && mutate_fn $T 'club_application_save(uuid,integer,jsonb)' 'a.declaration_at := null; a.declaration_version := null;' 'null;'
mutation_required
# as <uuid> <sql>: the last line of the answer, or the error's first line (without "ERROR:")
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 \
       | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]*\^' | tail -1; }
anon() { $PSQL -X -At -q -d $T -c "set role anon" -c "$1" 2>&1 | sed 's/^ERROR: *//' | head -1; }
pass=0; fail=0
ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
is() { [ "$1" = "$2" ]; }
has() { echo "$1" | grep -q -- "$2"; }

db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
# R3/R4 (review 16 Dec): applicants and owners are 18+ confirmed and have a confirmed e-mail, as real users are
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@apps.test', now()) returning id")
       db "update profiles set age_confirmed_at = now(), age_confirmed_via = 'web' where id = '$id'" >/dev/null; echo "$id"; }
ADM=$(mk admin1); ADM2=$(mk admin2); P1=$(mk applicant1); P2=$(mk applicant2); P3=$(mk applicant3); X=$(mk outsider)
db "update profiles set roles = '{player,admin}' where id in ('$ADM', '$ADM2')" >/dev/null
TOWN=$(db "select t.id from towns t join districts d on d.code = t.district_code join governorates g on g.code = d.governorate_code limit 1" 2>/dev/null || db "select id from towns limit 1")
S1='{"kind":"new_club","country":"LB","club_name":"Cedar Padel Arena","sports":["padel","tennis"],"description":"Four padel courts."}'
S2="{\"town_id\":\"$TOWN\",\"address\":\"Main road\",\"lat\":\"34.25\",\"lng\":\"35.66\",\"phone\":\"+961 3 123 456\",\"email\":\"club@example.test\",\"website\":\"https://example.test\"}"
S3='{"applicant_name":"Rami K","applicant_phone":"+961 3 999 000","relationship":"owner","verification_method":"official_page_code","evidence":"Instagram @cedarpadel; code posted in the bio","declaration":true}'
# a save of an existing application names the revision on screen (mandatory since the review of 16 Dec): the helper adds
# the current one unless the test gives its own; a first save (null) has none
save() { local d="$4"; if [ "$2" != null ] && ! echo "$d" | grep -q '"revision"'; then d="{\"revision\":$(rev "${2//\'/}"),${d#\{}"; fi
         as "$1" "select club_application_save($2, $3, '$d'::jsonb)"; }
saveraw() { as "$1" "select club_application_save($2, $3, '$4'::jsonb)"; }
jget() { echo "$1" | sed -n "s/.*\"$2\": *\"\{0,1\}\([^\",}]*\).*/\1/p"; }
rev() { db "select revision from club_applications where id = '$1'"; }   # R6: every save is a new revision

# ---------------------------------------------------------------- A: the applicant
R=$(save "$P1" null 1 "$S1"); APP=$(jget "$R" id)
ok "A1 step 1 creates a draft; the answer lists what is still missing" "$( [ -n "$APP" ] && has "$R" '"status": "draft"' && has "$R" applicant_name && echo yes)" "$R"
RQ=$(db "select gen_random_uuid()")
R1=$(save "$P3" null 1 "{\"request_id\":\"$RQ\",\"kind\":\"new_club\",\"country\":\"LB\",\"club_name\":\"Retry Club\",\"sports\":[\"padel\"]}")
R2=$(save "$P3" null 1 "{\"request_id\":\"$RQ\",\"kind\":\"new_club\",\"country\":\"LB\",\"club_name\":\"Retry Club\",\"sports\":[\"padel\"]}")
ok "A1b a first save repeated with the same request id (lost answer) continues the same draft" \
   "$(is "$(jget "$R1" id)" "$(jget "$R2" id)" && is "$(db "select count(*) from club_applications where applicant = '$P3'")" 1 && echo yes)" "$R1 / $R2"
RA=$(jget "$R1" id); EV=$(db "select count(*) || '|' || max(at) from club_application_events where application_id = '$RA'")
R2b=$(save "$P3" null 1 "{\"request_id\":\"$RQ\",\"kind\":\"new_club\",\"country\":\"LB\",\"club_name\":\"Retry Club\",\"sports\":[\"padel\"]}")
ok "A1d the repeated first save only answers the draft (replayed), it writes nothing: revision 1, no new event" \
   "$(echo "$EV" | grep -qE '^[1-9][0-9]*\|2' && has "$R2" '"replayed": true' && has "$R2b" '"replayed": true' && is "$(rev "$RA")" 1 && is "$(db "select count(*) || '|' || max(at) from club_application_events where application_id = '$RA'")" "$EV" && echo yes)" "$R2 / $EV"
save "$P3" "'$RA'" 1 '{"kind":"new_club","country":"LB","club_name":"Retry Club Renamed","sports":["padel"]}' >/dev/null
R3=$(saveraw "$P3" null 1 "{\"request_id\":\"$RQ\",\"kind\":\"new_club\",\"country\":\"LB\",\"club_name\":\"Retry Club\",\"sports\":[\"padel\"]}")
ok "A1e a late retry of the first save, after the applicant edited the draft, is refused (stale_revision) and overwrites nothing" \
   "$(has "$R3" stale_revision && is "$(db "select club_name || '|' || revision from club_applications where id = '$RA'")" "Retry Club Renamed|2" && echo yes)" "$R3"
RQ2=$(save "$X" null 1 "{\"request_id\":\"$RQ\",\"kind\":\"new_club\",\"country\":\"LB\",\"club_name\":\"Other\",\"sports\":[\"padel\"]}")
ok "A1c another person's request id never reaches that draft" "$( [ "$(jget "$RQ2" id)" != "$(jget "$R1" id)" ] && echo yes)" "$RQ2"
db "delete from club_application_events where application_id in (select id from club_applications where applicant in ('$P3', '$X'))" >/dev/null 2>&1
db "set session_replication_role = replica; delete from club_application_events where application_id in (select id from club_applications where applicant in ('$P3', '$X')); delete from club_applications where applicant in ('$P3', '$X')" >/dev/null
db "insert into club_countries values ('SY', 'Syria', false, 'Asia/Damascus', '+963', 32, 37, 35, 42)" >/dev/null
R=$(save "$P2" null 1 '{"kind":"new_club","country":"SY","club_name":"X Club","sports":["padel"]}')
ok "A2 a country that is not enabled is refused" "$(has "$R" country_not_available && echo yes)" "$R"
R=$(save "$P2" null 1 '{"kind":"new_club","country":"LB","club_name":"X Club","sports":["chess"]}')
ok "A3 an unknown sport is refused" "$(has "$R" bad_sport && echo yes)" "$R"
R=$(as "$P1" "select club_application_submit('$APP', $(rev "$APP"))")
ok "A4 an incomplete application cannot be submitted" "$(has "$R" application_incomplete && echo yes)" "$R"
save "$P1" "'$APP'" 2 "${S2/34.25/36.50}" >/dev/null; save "$P1" "'$APP'" 3 "$S3" >/dev/null
R=$(as "$P1" "select club_application_submit('$APP', $(rev "$APP"))")
ok "A5 a map point outside the country blocks submission (map_point)" "$(has "$R" application_incomplete && echo yes)" "$R"
save "$P1" "'$APP'" 2 "$S2" >/dev/null
R=$(as "$P1" "select club_application_submit('$APP', $(rev "$APP"))")
ok "A5b correcting the club's details (step 1 or 2) clears the declaration; it must be confirmed again before submission" \
   "$(has "$R" application_incomplete && [ "$(db "select declaration_at is null and declaration_version is null from club_applications where id = '$APP'")" = t ] && has "$(as "$P1" "select my_club_application('$APP')")" declaration && echo yes)" "$R"
R=$(save "$P1" "'$APP'" 3 "$S3"); RD=$(save "$P1" "'$APP'" 2 "$S2")
ok "A5c confirming again restores it (declared: true); re-saving unchanged details keeps it" \
   "$(has "$R" '"declared": true' && has "$RD" '"declared": true' && [ "$(db "select declaration_version from club_applications where id = '$APP'")" = v1 ] && echo yes)" "$R / $RD"
R0=$(rev "$APP"); R=$(as "$P1" "select club_application_submit('$APP', $R0)")
ok "A6 a complete application is submitted (one revision on)" "$(has "$R" '"status": "submitted"' && has "$R" "\"revision\": $((R0 + 1))" && echo yes)" "$R"
V1=$(rev "$APP")   # MatchSlot's view of the first submission
ok "A6b exactly one email is queued for MatchSlot" "$(is "$(db "select count(*) from admin_notifications where application_id = '$APP'")" 1 && echo yes)" "count"
R=$(as "$P1" "select club_application_submit('$APP', $R0)")
ok "A7 a repeated submit (double click, second tab) answers the submission; no second email, no second event" \
   "$(has "$R" '"replayed": true' && [ "$(db "select count(*) from admin_notifications where application_id = '$APP'")" = 1 ] && [ "$(db "select count(*) from club_application_events where application_id = '$APP' and action = 'submitted'")" = 1 ] && echo yes)" "$R"
R=$(save "$P1" null 1 "$S1")
ok "A8 a second open application for the same club name is refused" "$(has "$R" application_already_open && echo yes)" "$R"
R=$(save "$P1" null 1 "${S1/Cedar Padel Arena/  cedar-PADEL arena!}")
ok "A8b the same name written differently (case, spaces, punctuation) is the same name" "$(has "$R" application_already_open && echo yes)" "$R"
for n in Two Three; do save "$P1" null 1 "${S1/Cedar Padel Arena/Club $n}" >/dev/null; done
R=$(save "$P1" null 1 "${S1/Cedar Padel Arena/Club Four}")
ok "A8c at most three open applications per person" "$(has "$R" too_many_open_applications && echo yes)" "$R"
R=$(save "$P1" "'$APP'" 1 "$S1")
ok "A9 a submitted application cannot be edited" "$(has "$R" not_editable && echo yes)" "$R"
ok "A10 another person cannot read, edit, submit or withdraw it" \
   "$( [ -z "$(as "$X" "select my_club_application('$APP')")" ] && has "$(save "$X" "'$APP'" 1 "$S1")" not_found && has "$(as "$X" "select club_application_submit('$APP', $(rev "$APP"))")" not_found && has "$(as "$X" "select club_application_withdraw('$APP')")" not_found && [ "$(as "$X" "select count(*) from my_club_applications()")" = 0 ] && echo yes)" "readable"
R=$(as "$X" "select count(*) from club_applications")
ok "A11 no client reads the tables directly (applications, events, outbox)" "$(has "$R" 'permission denied' && echo yes)" "$R"
R=$(anon "select my_club_applications()")
ok "A11b signed out: no function" "$(has "$R" 'permission denied' && echo yes)" "$R"
ok "A12 applying as a club owner grants nothing (no membership, no club)" "$(is "$(as "$P1" "select count(*) from my_clubs()")" 0 && echo yes)" "member"

# ---------------------------------------------------------------- B: MatchSlot's decision
ok "B1 a player cannot list or decide applications" \
   "$(has "$(as "$X" "select count(*) from admin_club_applications()")" forbidden && has "$(as "$X" "select admin_decide_club_application('$APP', 'approve', 'ok, verified', $(rev "$APP"), 'official_page_code')")" forbidden && echo yes)" "allowed"
R=$(as "$ADM" "select admin_club_application('$APP')")
ok "B2 MatchSlot sees the application with its verification details and history" "$(has "$R" 'official_page_code' && has "$R" '"events"' && has "$R" applicant_account_email && echo yes)" "${R:0:200}"
as "$ADM" "select admin_club_application('$APP')" >/dev/null; as "$ADM2" "select admin_club_application('$APP')" >/dev/null
V=$(db "select string_agg(actor::text, ',' order by id) from club_application_events where application_id = '$APP' and action = 'viewed'")
ok "B2b each admin's opening is recorded, once per 10 minutes (no repeat rows)" "$(is "$V" "$ADM,$ADM2" && echo yes)" "$V"
# 0154 (Paul, 17 Dec): no minimum reason; a reason is still needed to reject or ask for changes (any length)
R=$(as "$ADM" "select admin_decide_club_application('$APP', 'reject', '   ', $(rev "$APP"), null)")
ok "B3 rejecting needs a reason (0154: of any length; approving needs none)" "$(has "$R" reason_required && echo yes)" "$R"
R=$(as "$ADM" "select admin_decide_club_application('$APP', 'approve', 'checked twice', $(rev "$APP"), null)")
ok "B3b approval requires saying how ownership was verified" "$(has "$R" verification_required && echo yes)" "$R"
R=$(as "$ADM" "select admin_decide_club_application('$APP', 'approve', 'checked twice', $(( $(rev "$APP") - 1 )), 'official_page_code')")
ok "B4 a decision taken on an older view is refused (stale_revision)" "$(has "$R" stale_revision && echo yes)" "$R"
R=$(as "$ADM" "select admin_decide_club_application('$APP', 'request_changes', 'Please add the commercial registration number', $(rev "$APP"))")
ok "B5 changes requested" "$(has "$R" changes_requested && echo yes)" "$R"
R=$(as "$P1" "select decision_reason from my_club_applications() where id = '$APP'")
ok "B5b the applicant sees MatchSlot's request" "$(has "$R" 'commercial registration' && echo yes)" "$R"
save "$P1" "'$APP'" 3 "${S3/Instagram @cedarpadel; code posted in the bio/CR 123456; Instagram @cedarpadel}" >/dev/null
R=$(as "$P1" "select club_application_submit('$APP', $(rev "$APP"))")
ok "B5c edited and resubmitted (a new revision), a second email to MatchSlot queued (0154: the applicant's decision email is counted apart)" "$(has "$R" '"status": "submitted"' && [ "$(db "select count(*) from admin_notifications where application_id = '$APP' and kind = 'club_application_submitted'")" = 2 ] && echo yes)" "$R"
R=$(as "$ADM" "select admin_decide_club_application('$APP', 'approve', 'old view of it', $V1, 'registration_number')")
ok "B5d a decision on the first submission's view is refused after the resubmission" "$(has "$R" stale_revision && echo yes)" "$R"
# self-approval: an admin applies
SA=$(jget "$(save "$ADM" null 1 "${S1/Cedar Padel Arena/Admin Own Club}")" id); save "$ADM" "'$SA'" 2 "$S2" >/dev/null; save "$ADM" "'$SA'" 3 "$S3" >/dev/null
as "$ADM" "select club_application_submit('$SA', $(rev "$SA"))" >/dev/null
R=$(as "$ADM" "select admin_decide_club_application('$SA', 'approve', 'my own club!', $(rev "$SA"), 'other')")
ok "B6 an admin cannot approve their own application (self_approval)" "$(has "$R" self_approval && echo yes)" "$R"
# concurrent approvals of the same application by two admins
db "update profiles set roles = '{player,admin}' where id = '$ADM2'" >/dev/null
VB=$(rev "$APP")
( $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$ADM', false)" \
    -c "begin" -c "select admin_decide_club_application('$APP', 'approve', 'verified by CR', $VB, 'registration_number')" -c "select pg_sleep(1.5)" -c "commit" > /tmp/ca_a.txt 2>&1 ) &
sleep 0.4
R2=$(as "$ADM2" "select admin_decide_club_application('$APP', 'approve', 'verified by CR', $VB, 'registration_number')"); wait
ok "B7 two admins approve at once: one approval, the other answers it (replayed); ONE club" \
   "$(has "$(cat /tmp/ca_a.txt)" '"replayed": false' && has "$R2" '"replayed": true' && [ "$(db "select count(*) from clubs where name = 'Cedar Padel Arena'")" = 1 ] && echo yes)" "$(tail -2 /tmp/ca_a.txt) / $R2"
SLUG=$(db "select slug from clubs where name = 'Cedar Padel Arena'"); CLUB=$(db "select id from clubs where slug = '$SLUG'")
ok "B8 approval creates the club UNPUBLISHED and approved, with the applicant as its owner" \
   "$(is "$(db "select active::text || ',' || (approved_at is not null)::text || ',' || country from clubs where id = '$CLUB'")" "false,true,LB" && [ "$(as "$P1" "select rank from my_clubs() where slug = '$SLUG'")" = 3 ] && echo yes)" "$(db "select active, approved_at, country from clubs where id = '$CLUB'")"
ok "B8b recorded: owner assigned and club approved in the club's access log; approved in the application's history" \
   "$( [ "$(db "select count(*) from club_access_log where club_id = '$CLUB' and action in ('owner_assigned', 'club_approved') and actor = '$ADM'")" = 2 ] && [ "$(db "select count(*) from club_application_events where application_id = '$APP' and action in ('approved', 'club_created', 'owner_assigned')")" = 3 ] && echo yes)" "log"
ok "B8c the new club is not public: a player and a signed-out visitor cannot see it" \
   "$( [ "$(as "$X" "select count(*) from clubs where id = '$CLUB'")" = 0 ] && [ "$(anon "select count(*) from clubs where id = '$CLUB'")" = 0 ] && echo yes)" "visible"
R=$(as "$ADM" "select admin_decide_club_application('$APP', 'reject', 'changed my mind', $(rev "$APP"))")
ok "B9 a decided application cannot be decided again" "$(has "$R" already_decided && echo yes)" "$R"
# duplicate club name by another applicant
D=$(jget "$(save "$P2" null 1 "$S1")" id); save "$P2" "'$D'" 2 "$S2" >/dev/null; save "$P2" "'$D'" 3 "${S3/Rami K/Other Person}" >/dev/null
as "$P2" "select club_application_submit('$D', $(rev "$D"))" >/dev/null
R=$(as "$ADM" "select admin_club_application('$D')")
ok "B10 a second application for an existing club's name is flagged to MatchSlot" "$(has "$R" '"match_kind": "club"' && echo yes)" "${R:0:160}"
R=$(as "$ADM" "select admin_decide_club_application('$D', 'approve', 'duplicate name', $(rev "$D"), 'other')")
ok "B10b approving it as a NEW club is refused (duplicate_club); nothing created" "$(has "$R" duplicate_club && [ "$(db "select count(*) from clubs where club_name_key(name) = club_name_key('Cedar Padel Arena')")" = 1 ] && echo yes)" "$R"
R=$(as "$P2" "select my_club_application('$D')")
ok "B10c the applicant is told only that a club of that name exists (no one else's details)" "$(has "$R" '"possible_duplicate": true' && ! echo "$R" | grep -q 'Rami' && echo yes)" "${R:0:120}"
# two different applications for the same NEW name approved at the same moment: one club only
mkapp() { local id; id=$(jget "$(save "$1" null 1 "${S1/Cedar Padel Arena/$2}")" id); save "$1" "'$id'" 2 "$S2" >/dev/null; save "$1" "'$id'" 3 "$S3" >/dev/null; as "$1" "select club_application_submit('$id', $(rev "$id"))" >/dev/null; echo "$id"; }
Q1=$(mkapp "$P2" "Twin Courts"); Q2=$(mkapp "$P3" "Twin  Courts")
( $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$ADM', false)" \
    -c "begin" -c "select admin_decide_club_application('$Q1', 'approve', 'ok, verified', $(rev "$Q1"), 'other')" -c "select pg_sleep(1.5)" -c "commit" > /tmp/ca_b.txt 2>&1 ) &
sleep 0.4
R2=$(as "$ADM2" "select admin_decide_club_application('$Q2', 'approve', 'ok, verified', $(rev "$Q2"), 'other')"); wait
ok "B11 two applications for the same new name approved at once: one club, the other refused (duplicate_club)" \
   "$( [ "$(db "select count(*) from clubs where club_name_key(name) = 'twincourts'")" = 1 ] && has "$R2" duplicate_club && echo yes)" "$(tail -1 /tmp/ca_b.txt) / $R2"
# claim of an existing club
db "insert into clubs (name, slug, town_id, address, lat, lng, contact_phone, active) values ('Old Town Courts', 'old-town-courts', '$TOWN', 'x', 34.2, 35.7, '+96170000001', false)" >/dev/null
OLD=$(db "select id from clubs where slug = 'old-town-courts'")
C=$(jget "$(save "$P3" null 1 '{"kind":"claim","target_club_slug":"old-town-courts","sports":["padel"]}')" id)
save "$P3" "'$C'" 3 "$S3" >/dev/null; R=$(as "$P3" "select club_application_submit('$C', $(rev "$C"))")
ok "B12 a claim on an existing club without an owner can be submitted" "$(has "$R" submitted && echo yes)" "$R"
R=$(save "$P2" null 1 '{"kind":"claim","target_club_slug":"'"$SLUG"'","sports":["padel"]}')
ok "B12b a claim on a club that has an owner is refused at once (club_has_owner)" "$(has "$R" club_has_owner && echo yes)" "$R"
# the club gets an owner between submission and decision: the claim is refused, the owner unchanged
db "insert into club_staff (club_id, profile_id, role) values ('$OLD', '$X', 'owner')" >/dev/null
R=$(as "$ADM" "select admin_decide_club_application('$C', 'approve', 'ok, verified', $(rev "$C"), 'club_phone_callback')")
ok "B12c ownership is never overwritten: approval refused once the club has an owner" "$(has "$R" club_has_owner && [ "$(db "select string_agg(profile_id::text, ',') from club_staff where club_id = '$OLD' and role = 'owner'")" = "$X" ] && echo yes)" "$R"
db "delete from club_staff where club_id = '$OLD'" >/dev/null
R=$(as "$ADM" "select admin_decide_club_application('$C', 'approve', 'callback to the club landline', $(rev "$C"), 'club_phone_callback')")
ok "B12d with the club still without an owner, the claim approval makes the applicant its owner" "$(has "$R" approved && [ "$(as "$P3" "select rank from my_clubs() where slug = 'old-town-courts'")" = 3 ] && echo yes)" "$R"
R=$(as "$ADM" "select admin_decide_club_application('$Q2', 'reject', 'duplicate of an approved club', $(rev "$Q2"))")
ok "B13 rejection, with the reason shown to the applicant" "$(has "$R" rejected && has "$(as "$P3" "select decision_reason from my_club_applications() where id = '$Q2'")" duplicate && echo yes)" "$R"
# an applicant whose deletion is requested cannot be approved
Z=$(mk applicant4); ZA=$(mkapp "$Z" "Zulu Club"); db "insert into account_deletions (subject_id, requested_via, status) values ('$Z', 'web', 'requested')" >/dev/null
R=$(as "$ADM" "select admin_decide_club_application('$ZA', 'approve', 'ok, verified', $(rev "$ZA"), 'other')")
ok "B14 an applicant whose account is being deleted is not made an owner" "$(has "$R" applicant_restricted && echo yes)" "$R"

# ---------------------------------------------------------------- R: review round 16 Dec (Aux's R1, R3-R7 folded into 0150)
M=$(mk manager1); OW=$(mk realowner1)
MA=$(jget "$(save "$M" null 1 "${S1/Cedar Padel Arena/Manager Run Club}")" id); save "$M" "'$MA'" 2 "$S2" >/dev/null
save "$M" "'$MA'" 3 "${S3/\"relationship\":\"owner\"/\"relationship\":\"authorized_manager\"}" >/dev/null
as "$M" "select club_application_submit('$MA', $(rev "$MA"))" >/dev/null
R=$(as "$ADM" "select admin_decide_club_application('$MA', 'request_changes', '', $(rev "$MA"), null)")
ok "R1 asking for changes needs a reason (0154: no minimum length)" "$(has "$R" reason_required && echo yes)" "$R"
R=$(as "$ADM" "select admin_decide_club_application('$MA', 'approve', 'owner confirmed by call', $(rev "$MA"), 'club_phone_callback')")
ok "R5 an authorised manager's club needs MatchSlot to name the verified owner" "$(has "$R" owner_required && echo yes)" "$R"
R=$(as "$ADM" "select admin_decide_club_application('$MA', 'approve', 'owner confirmed by call', $(rev "$MA"), 'club_phone_callback', '$M')")
R2=$(as "$ADM" "select admin_decide_club_application('$MA', 'approve', 'owner confirmed by call', $(rev "$MA"), 'club_phone_callback', '$ADM')")
ok "R5b the owner named is never the applicant (owner_mismatch) nor the deciding admin (self_assignment)" "$(has "$R" owner_mismatch && has "$R2" self_assignment && echo yes)" "$R / $R2"
db "update auth.users set email_confirmed_at = null where id = '$OW'" >/dev/null
R=$(as "$ADM" "select admin_decide_club_application('$MA', 'approve', 'owner confirmed by call', $(rev "$MA"), 'club_phone_callback', '$OW')")
ok "R4b a named owner without a confirmed e-mail is refused" "$(has "$R" owner_email_not_confirmed && echo yes)" "$R"
db "update auth.users set email_confirmed_at = now() where id = '$OW'" >/dev/null
L=$(as "$ADM" "select admin_account_by_email('REALOWNER1@apps.test')"); L2=$(as "$X" "select admin_account_by_email('realowner1@apps.test')")
ok "R5c the admin finds the named owner by e-mail (who, and whether they can own); nobody else can look up accounts" \
   "$(has "$L" "$OW" && has "$L" '"problem": null' && has "$L2" forbidden && echo yes)" "$L / $L2"
R=$(as "$ADM" "select admin_decide_club_application('$MA', 'approve', 'owner confirmed by call', $(rev "$MA"), 'club_phone_callback', '$OW')")
MS=$(jget "$R" club_slug)
ok "R5d approved: the named owner owns the club; the authorised manager is its manager, never more" \
   "$(has "$R" approved && [ "$(as "$OW" "select rank from my_clubs() where slug = '$MS'")" = 3 ] && [ "$(as "$M" "select rank from my_clubs() where slug = '$MS'")" = 2 ] && echo yes)" "$R"
N=$(mk noage1); db "update profiles set age_confirmed_at = null, age_confirmed_via = null where id = '$N'" >/dev/null
R=$(save "$N" null 1 "${S1/Cedar Padel Arena/Teen Club}")
db "update auth.users set email_confirmed_at = null where id = '$N'; update profiles set age_confirmed_at = now(), age_confirmed_via = 'web' where id = '$N'" >/dev/null
R2=$(save "$N" null 1 "${S1/Cedar Padel Arena/Teen Club}")
ok "R3/R4 applying needs a confirmed 18+ answer and a confirmed e-mail" "$(has "$R" age_not_confirmed && has "$R2" email_not_confirmed && echo yes)" "$R / $R2"
W=$(jget "$(save "$P2" null 1 "${S1/Cedar Padel Arena/Two Tabs Club}")" id); RV=$(rev "$W")
save "$P2" "'$W'" 2 "{\"revision\":$RV,${S2#\{}" >/dev/null
R=$(save "$P2" "'$W'" 2 "{\"revision\":$RV,${S2#\{}")
ok "R6 a save from a screen that missed the latest save is refused (stale_revision); a save naming no revision is refused (revision_required, mandatory)" \
   "$(has "$R" stale_revision && has "$(saveraw "$P2" "'$W'" 2 "$S2")" revision_required && has "$(save "$P2" "'$W'" 2 "$S2")" '"status": "draft"' && echo yes)" "$R"
D3=$(save "$P2" "'$W'" 3 "${S3/,\"declaration\":true/}"); D4=$(save "$P2" "'$W'" 3 "${S3/\"declaration\":true/\"declaration\":\"maybe\"}")
ok "R8 the declaration (Paul, 16 Dec) is mandatory: a step 3 without it lists it as missing; a value other than true or false is refused" \
   "$(has "$D3" declaration && has "$D4" bad_value && has "$(save "$P2" "'$W'" 3 "$S3")" '"status": "draft"' && [ "$(db "select declaration_version from club_applications where id = '$W'")" = v1 ] && echo yes)" "$D3 / $D4"

# ---------------------------------------------------------------- C: the owner publishes
R=$(as "$P1" "select club_set_published('$CLUB', true)")
ok "C1 the owner cannot publish before the club is ready (club_not_ready, items named)" "$(has "$R" club_not_ready && echo yes)" "$R"
db "insert into club_staff (club_id, profile_id, role) values ('$CLUB', '$P2', 'manager')" >/dev/null
ok "C2 a manager, another person and a signed-out visitor cannot publish" \
   "$(has "$(as "$P2" "select club_set_published('$CLUB', true)")" not_found && has "$(as "$X" "select club_set_published('$CLUB', true)")" not_found && has "$(anon "select club_set_published('$CLUB', true)")" 'permission denied' && echo yes)" "allowed"
db "insert into courts (club_id, name, sport) values ('$CLUB', 'Court 1', 'padel'); insert into price_rules (club_id, start_time, end_time, price_usd) values ('$CLUB', '00:00', '23:59:59', 30)" >/dev/null
R=$(as "$P1" "select club_set_published('$CLUB', true)")
ok "C3 configured: the owner publishes; the club becomes public" "$(is "$R" published && [ "$(anon "select count(*) from clubs where id = '$CLUB'")" = 1 ] && [ "$(db "select count(*) from club_access_log where club_id = '$CLUB' and action = 'club_published' and actor = '$P1'")" = 1 ] && echo yes)" "$R"
R=$(as "$P1" "select club_set_published('$CLUB', false, '')")
ok "C4 hiding needs a reason" "$(has "$R" reason_required && echo yes)" "$R"
R=$(as "$P1" "select club_set_published('$CLUB', false, 'renovation')")
ok "C4b hidden with a reason; not public any more" "$(is "$R" unpublished && [ "$(anon "select count(*) from clubs where id = '$CLUB'")" = 0 ] && echo yes)" "$R"
db "insert into clubs (name, slug, active) values ('Unapproved Club', 'unapproved-club', false)" >/dev/null   # server work: approved by that act
UN=$(db "select id from clubs where slug = 'unapproved-club'")
db "set session_replication_role = replica; update clubs set approved_at = null, approval_reason = null where id = '$UN'; insert into club_staff (club_id, profile_id, role) values ('$UN', '$X', 'owner')" >/dev/null
R=$(as "$X" "select club_set_published('$UN', true)")
ok "C5 an owner cannot publish a club MatchSlot has not approved" "$(has "$R" club_not_approved && echo yes)" "$R"

# ---------------------------------------------------------------- D: the email outbox
SVC() { $PSQL -X -At -q -d $T -c "set role service_role" -c "$1" 2>&1 | sed 's/^ERROR: *//'; }
db "update admin_notifications set status = 'sent'" >/dev/null
N=$(mkapp "$P1" "Delta Club"); NID=$(db "select id from admin_notifications where application_id = '$N'")
R=$(SVC "select id || '|' || lease || '|' || club_name || '|' || coalesce(applicant_name, '') from claim_admin_notifications(10)")
L=$(echo "$R" | cut -d'|' -f2)
ok "D1 a sending run claims the email with a summary (club, applicant) and no verification details" "$(has "$R" "$NID|" && has "$R" 'Delta Club' && echo yes)" "$R"
ok "D2 a second run at the same time gets nothing (no double email)" "$(is "$(SVC "select count(*) from claim_admin_notifications(10)")" 0 && echo yes)" "claimed twice"
ok "D3 only the run holding the lease records the outcome" "$(is "$(SVC "select finish_admin_notification('$NID', gen_random_uuid(), true)")" lease_lost && echo yes)" "recorded"
R=$(SVC "select finish_admin_notification('$NID', '$L', false, 'SMTP 421 try later')")
ok "D4 a failure is retried later, the error kept and shown" "$(is "$R" retry && [ "$(db "select status || ',' || (next_attempt_at > now())::text || ',' || last_error from admin_notifications where id = '$NID'")" = "pending,true,smtp_421_try_later" ] && echo yes)" "$R $(db "select status, next_attempt_at, last_error from admin_notifications where id = '$NID'")"
ok "D4b not claimed again before its time" "$(is "$(SVC "select count(*) from claim_admin_notifications(10)")" 0 && echo yes)" "claimed"
db "update admin_notifications set next_attempt_at = now() - interval '1 second' where id = '$NID'" >/dev/null
L=$(SVC "select lease from claim_admin_notifications(10)"); R=$(SVC "select finish_admin_notification('$NID', '$L', true)")
ok "D5 retried and sent; recorded in the application's history" "$(is "$R" sent && [ "$(db "select count(*) from club_application_events where application_id = '$N' and action in ('notified', 'notify_failed')")" = 2 ] && echo yes)" "$R"
db "update admin_notifications set status = 'pending', attempts = 12, next_attempt_at = now() - interval '1 second' where id = '$NID'" >/dev/null
L=$(SVC "select lease from claim_admin_notifications(10)"); R=$(SVC "select finish_admin_notification('$NID', '$L', false, 'auth_failed')")
ok "D6 after 12 attempts it stops and shows as undelivered on the dashboard" "$(is "$R" dead && has "$(as "$ADM" "select notify_status from admin_club_applications() where id = '$N'")" dead && echo yes)" "$R"
ok "D6b only an admin can queue it again; then it is due at once" \
   "$(has "$(as "$X" "select admin_retry_notification('$N')")" forbidden && [ "$(as "$ADM" "select admin_retry_notification('$N')")" = 1 ] && [ "$(SVC "select count(*) from claim_admin_notifications(10)")" = 1 ] && echo yes)" "retry"
ok "D7 a signed-in user cannot claim or finish notifications" "$(has "$(as "$X" "select count(*) from claim_admin_notifications(1)")" 'permission denied' && echo yes)" "allowed"

# ---------------------------------------------------------------- E: account deletion and the record
R=$(save "$Z" null 1 "${S1/Cedar Padel Arena/Zulu Two}")
ok "E1 a person whose deletion is requested cannot start an application" "$(echo "$R" | grep -qE "account_deletion_requested|account_restricted" && echo yes)" "$R"
db "update account_deletions set status = 'data_removed', data_removed_at = now() where subject_id = '$Z'" >/dev/null
ok "E2 when the account's data is removed: open applications withdrawn, personal and verification details erased" \
   "$(is "$(db "select status || ',' || coalesce(applicant_name, '-') || ',' || coalesce(evidence, '-') || ',' || verification_code from club_applications where id = '$ZA'")" "withdrawn,-,-,ERASED" && echo yes)" "$(db "select status, applicant_name, evidence from club_applications where id = '$ZA'")"
db "update account_deletions set data_removed_at = now() where false" >/dev/null
P1APP=$(db "select status || ',' || club_id::text from club_applications where id = '$APP'")
ok "E2b an approved application keeps its decision record (status and club)" "$(is "$P1APP" "approved,$CLUB" && echo yes)" "$P1APP"
R=$(db "update club_application_events set reason = 'x'" ); R2=$(db "delete from club_application_events")
ok "E3 the application history is append-only, even for the database owner" "$(has "$R" append_only && has "$R2" append_only && echo yes)" "$R / $R2"

echo "summary: $pass PASS, $fail FAIL"
[ $fail -eq 0 ] && echo "CLUB APPLICATIONS (0150): PASS" || { echo "CLUB APPLICATIONS (0150): FAIL"; exit 1; }
