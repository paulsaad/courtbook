#!/usr/bin/env bash
# WS5 (16 Dec night): the 15 client functions stage s9 adds, called directly (bypassing the website and the app) by every
# kind of caller: signed out, a player, the applicant, a club's owner, manager and reception, another club's owner, a
# suspended account, an account being deleted, an adult without a confirmed age, an unconfirmed e-mail, and an admin.
# Each cell is the outcome class the function must give; anything else fails. Classes:
#   denied (no EXECUTE), forbidden, not_found, ok (an answer), empty (an answer with nothing of someone else's),
#   restricted / age / email (club_applicant_problem), err_<code> (that exact refusal: the admin's dummy decision is
#   refused as stale, which shows it got past the admin check).
# LOCAL ONLY: a scratch copy of courtbook_test (all migrations).
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/s9_role_matrix.sh
# CONTROL=open_admin: admin_report_clubs answers without its is_admin() check -> its row must fail.
# CONTROL=open_publish: club_set_published without its rank check -> the manager cell must fail.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=s9_roles_q
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template ${SRC:-courtbook_test}" >/dev/null 2>&1 || { echo "needs courtbook_test"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
. supabase/tests/lib/mutate.sh
[ "${CONTROL:-}" = open_admin ] && mutate_fn $T 'admin_report_clubs(uuid[])' "if not club_app_admin() then raise exception 'forbidden'; end if;" "null;"
[ "${CONTROL:-}" = open_publish ] && mutate_fn $T 'club_set_published(uuid,boolean,text)' 'or club_rank(p_club) < 3 then' 'or club_rank(p_club) < 0 then'
mutation_required
# one call as a role; prints the outcome class
call() { local who=$1 sql=$2 out
  if [ "$who" = anon ]; then out=$($PSQL -X -At -q -d $T -c "set role anon" -c "$sql" 2>&1)
  else out=$($PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$who', false)" -c "$sql" 2>&1 | sed 1d); fi
  case "$out" in
    *"permission denied"*) echo denied;; *forbidden*) echo forbidden;; *not_found*) echo not_found;;
    *restricted*) echo restricted;; *age_not_confirmed*) echo age;; *email_not_confirmed*) echo email;;
    *not_authenticated*) echo unauth;; *ERROR*) echo "err_$(echo "$out" | grep -m1 ERROR | sed 's/.*ERROR: *//' | awk '{print $1}')";;
    "") echo empty;; *) echo ok;;
  esac; }

db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@roles.test', ${2:-now()}) returning id")
       [ "${3:-adult}" = adult ] && db "update profiles set age_confirmed_at = now(), age_confirmed_via = 'web' where id = '$id'" >/dev/null; echo "$id"; }
PL=$(mk applicant); OW=$(mk owner); MG=$(mk manager); RC=$(mk reception); XO=$(mk other_owner); SU=$(mk suspended); DL=$(mk deleting)
UA=$(mk minor "now()" noage); UE=$(mk unconfirmed null); AD=$(mk admin)
db "update profiles set roles = '{player,admin}' where id = '$AD'" >/dev/null
A=$(db "insert into clubs (name, slug, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes, active, approved_at)
        values ('Role Club A', 'role-club-a', 30, 6, '08:00', '23:00', 60, 120, true, now()) returning id")
B=$(db "insert into clubs (name, slug, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes, active, approved_at)
        values ('Role Club B', 'role-club-b', 30, 6, '08:00', '23:00', 60, 120, true, now()) returning id")
# staff first, then the suspension and the deletion (a barred account is not added as staff afterwards)
for x in "$A $OW owner" "$A $MG manager" "$A $RC receptionist" "$B $XO owner" "$A $SU manager" "$A $DL manager"; do set -- $x
  db "insert into club_staff (club_id, profile_id, role) values ('$1', '$2', '$3')" | grep ERROR && { echo "fixture: staff $3"; exit 2; }; done
db "insert into account_suspensions (profile_id, reason) values ('$SU', 'test')" >/dev/null
db "insert into account_deletions (subject_id, requested_via, status, held_reason) values ('$DL', 'web', 'held', 'legal_hold')" | grep -q ERROR && { echo "fixture: deletion"; exit 2; }
# the applicant's draft (made through the real function, as the applicant)
APP=$($PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$PL', false)" \
      -c "select club_application_save(null, 1, '{\"kind\":\"new_club\",\"country\":\"LB\",\"club_name\":\"Role Matrix Club\",\"sports\":[\"padel\"]}'::jsonb) ->> 'id'" | tail -1)
[ -n "$APP" ] || { echo "fixture: no application"; exit 2; }
RID=$(db "insert into reports (reporter_id, target_kind, target_key, reason, snapshot) values ('$PL', 'club', '$A', 'spam', 'x') returning id" 2>/dev/null)

ROLES="anon PL OW MG RC XO SU DL UA UE AD"
id_of() { case $1 in anon) echo anon;; PL) echo $PL;; OW) echo $OW;; MG) echo $MG;; RC) echo $RC;; XO) echo $XO;; SU) echo $SU;; DL) echo $DL;; UA) echo $UA;; UE) echo $UE;; AD) echo $AD;; esac; }
pass=0; fail=0
row() { local name=$1 sql=$2; shift 2; local i=0 bad="" got=""
  set -- $*
  for r in $ROLES; do i=$((i+1)); local want=${!i}; local g; g=$(call "$(id_of $r)" "$sql"); got="$got $r=$g"
    [ "$g" = "$want" ] || bad="$bad $r(want $want, got $g)"; done
  if [ -z "$bad" ]; then echo "ok   $name"; pass=$((pass+1)); else echo "FAIL $name —$bad"; fail=$((fail+1)); fi; }
#                                                                         anon   PL         OW        MG        RC        XO        SU         DL         UA        UE        AD
row "admin_account_by_email"           "select admin_account_by_email('applicant@roles.test')"           denied forbidden forbidden forbidden forbidden forbidden forbidden forbidden forbidden forbidden ok
# a draft stays the applicant's own until submitted: the admin's reading and deciding answer not_found (it exists)
row "admin_club_application (a draft is not shown)" "select admin_club_application('$APP')"          denied forbidden forbidden forbidden forbidden forbidden forbidden forbidden forbidden forbidden not_found
row "admin_club_applications"          "select count(*) from admin_club_applications('draft')"            denied forbidden forbidden forbidden forbidden forbidden forbidden forbidden forbidden forbidden ok
row "admin_decide_club_application"    "select admin_decide_club_application('$APP', 'reject', 'not a real club at all', 99)" denied forbidden forbidden forbidden forbidden forbidden forbidden forbidden forbidden forbidden not_found
row "admin_retry_notification"         "select admin_retry_notification('$APP')"                          denied forbidden forbidden forbidden forbidden forbidden forbidden forbidden forbidden forbidden ok
row "admin_ownership_handovers"        "select admin_ownership_handovers()"                               denied forbidden forbidden forbidden forbidden forbidden forbidden forbidden forbidden forbidden ok
row "admin_resolve_ownership_handover" "select admin_resolve_ownership_handover(gen_random_uuid(), 'club_hidden', null, 'checked by phone')" denied forbidden forbidden forbidden forbidden forbidden forbidden forbidden forbidden forbidden not_found
row "admin_report_clubs"               "select count(*) from admin_report_clubs(array['$RID']::uuid[])"   denied forbidden forbidden forbidden forbidden forbidden forbidden forbidden forbidden forbidden ok
row "claimable_clubs (signed in only)" "select count(*) from claimable_clubs()"                            denied ok ok ok ok ok ok ok ok ok ok
row "club_application_save (who may apply)" "select club_application_save(null, 1, '{\"kind\":\"new_club\",\"country\":\"LB\",\"club_name\":\"Another Matrix Club\",\"sports\":[\"padel\"]}'::jsonb)" denied ok ok ok ok ok restricted restricted age email ok
row "club_application_submit (only the applicant's)" "select club_application_submit('$APP', 1)"         denied err_application_incomplete not_found not_found not_found not_found not_found not_found not_found not_found not_found
row "club_application_withdraw (only the applicant's)" "select club_application_withdraw('$APP')"       denied ok not_found not_found not_found not_found not_found not_found not_found not_found not_found
row "my_club_application (only the applicant's)" "select my_club_application('$APP')"                     denied ok empty empty empty empty empty empty empty empty empty
row "my_club_applications (only one's own)" "select string_agg(id::text, ',') from my_club_applications() where id = '$APP'" denied ok empty empty empty empty empty empty empty empty empty
row "club_set_published: hide club A (owner only)" "select club_set_published('$A', false, 'closed for repairs')" denied not_found ok not_found not_found not_found not_found not_found not_found not_found not_found
echo "summary: $pass PASS, $fail FAIL"
[ $fail = 0 ] && echo "S9 ROLE MATRIX: PASS" || { echo "S9 ROLE MATRIX: FAIL"; exit 1; }
