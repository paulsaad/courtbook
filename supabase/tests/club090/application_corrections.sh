#!/usr/bin/env bash
# 0154 + 0155 (stage s10; Paul's physical acceptance, 17 Dec): club application corrections, on a LOCAL scratch copy of the
# s9 stage (club090 built with S9=1) with 0154 and 0155 applied. Never staging.
#   C1  verification method and details are optional at submission; the applicant's name, phone, relationship, the club's
#       public phone and the declaration stay required
#   C2  a town alone is enough (no street address); neither town nor address: "address" missing
#   C3  approve with no note: recorded automatically (administrator, decision, time, verification method) in the
#       application, its history and the club's access log; the club's approval reason names the method
#   C4  approve without a verification method is refused
#   C5  reject / ask for changes need a reason of any length; none: reason_required
#   C6  every decision tells the applicant once: one notice in their activity, one email in the outbox; a repeated decision
#       (double click, lost answer) adds neither
#   C7  the applicant's email is claimed only by claim_decision_emails (with the verified account address and the club
#       slug); claim_admin_notifications (the email to MatchSlot) never returns it; a claim is leased (no second send)
#   C8  ask for changes, resubmit, approve: two notices, two emails (one per decision), the MatchSlot email for each submission
#   C9  an authorised manager's approval: manager wording in the notice
#   C10 Tourza is in Bsharri; the towns catalogue only adds (no existing town deleted, renamed or moved)
#   C11 the client-callable set is unchanged (286); the two helpers are server only
#   C12 each decision notice names its application (application_id) and, approved only, its club (club_id): a stable
#       identifier, never a time; the applicant reads them on their own notices, nobody else sees the rows, and no
#       signed-in person can change them
# CONTROL=no_notify: the decision no longer tells the applicant -> C6, C8 must fail.
# CONTROL=reason_min: the old 10-character minimum is back -> C3, C5 must fail.
# CONTROL=no_appid: the notice no longer names its application and club -> C12 must fail.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/application_corrections.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=app_corr_q; SRC=${SRC:-club090}
[ "$($PSQL -X -At -d $SRC -c "select shobj_description(oid, 'pg_database') from pg_database where datname = '$SRC'" 2>/dev/null)" = "club090 stage: s9 (0153 last)" ] \
  || { echo "needs $SRC at stage s9 (S9=1 bash supabase/tests/club090/build.sh)"; exit 2; }
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
TOWNS_BEFORE=$($PSQL -X -At -d $T -c "select md5(string_agg(id || ':' || district_code || ':' || name_en || ':' || coalesce(name_ar, ''), ',' order by id)) from towns")
for f in supabase/migrations/0154_*.sql supabase/migrations/0155_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/app_corr.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/app_corr.err; exit 2; }
done
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
. supabase/tests/lib/mutate.sh
[ "${CONTROL:-}" = no_notify ] && mutate_fn $T 'club_app_notify_decision(uuid)' "  select * into a from club_applications where id = p_app;" "  return;"
[ "${CONTROL:-}" = reason_min ] && mutate_fn $T 'admin_decide_club_application(uuid,text,text,integer,text,uuid)' \
  "  note := nullif(left(btrim(coalesce(p_reason, '')), 600), '');" "  note := nullif(left(btrim(coalesce(p_reason, '')), 600), ''); if char_length(coalesce(note, '')) < 10 then raise exception 'reason_required'; end if;"
[ "${CONTROL:-}" = no_appid ] && mutate_fn $T 'club_app_notify_decision(uuid)' "body, a.id, case when a.status = 'approved' then a.club_id end" "body, null, null"
mutation_required
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 \
       | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]*\^' | tail -1; }
pass=0; fail=0
ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
has() { echo "$1" | grep -q -- "$2"; }
jget() { echo "$1" | sed -n "s/.*\"$2\": *\"\{0,1\}\([^\",}]*\).*/\1/p"; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@corr.test', now()) returning id")
       db "update profiles set name = '$1', age_confirmed_at = now(), age_confirmed_via = 'web' where id = '$id'" >/dev/null; echo "$id"; }
ADM=$(mk admin1); db "update profiles set roles = '{player,admin}' where id = '$ADM'" >/dev/null
TOWN=$(db "select id from towns where district_code = 'bsharri' and name_en = 'Tourza'")
rev() { db "select revision from club_applications where id = '$1'"; }
save() { local d="$4"; if [ "$2" != null ]; then d="{\"revision\":$(rev "$2"),${d#\{}"; as "$1" "select club_application_save('$2', $3, '$d'::jsonb)"; else as "$1" "select club_application_save(null, $3, '$d'::jsonb)"; fi; }
# a new club with the given step-2 and step-3 data; prints the application id
newapp() { local who=$1 name=$2 s2=$3 s3=$4 r id
  r=$(save "$who" null 1 "{\"kind\":\"new_club\",\"country\":\"LB\",\"club_name\":\"$name\",\"sports\":[\"padel\"]}"); id=$(jget "$r" id)
  save "$who" "$id" 2 "$s2" >/dev/null; save "$who" "$id" 3 "$s3" >/dev/null; echo "$id"; }
submit() { as "$1" "select club_application_submit('$2', $(rev "$2"))"; }
decide() { as "$ADM" "select admin_decide_club_application('$1', '$2', $3, $(rev "$1"), $4, null)"; }
S2TOWN="{\"town_id\":\"$TOWN\",\"phone\":\"+961 6 555 111\"}"
S3MIN='{"applicant_name":"Rami K","applicant_phone":"+961 3 999 000","relationship":"owner","declaration":true}'

# C1, C2
P1=$(mk applicant1); A1=$(newapp "$P1" "Tourza Padel" "$S2TOWN" "$S3MIN")
R=$(submit "$P1" "$A1")
ok "C1/C2 submitted with the town only (no street) and no verification method or details" "$(has "$R" '"status": "submitted"' && echo yes)" "$R"
P2=$(mk applicant2); A2=$(newapp "$P2" "Nowhere Club" '{"phone":"+961 6 555 222"}' '{"applicant_name":"Lina","relationship":"owner"}')
M=$(db "select club_application_missing(a) from club_applications a where id = '$A2'")
ok "C1/C2 still required: town or address, the applicant's phone, the declaration (and nothing about verification)" \
   "$( [ "$M" = "address, applicant_phone, declaration" ] && echo yes)" "$M"
# C3, C4
R=$(decide "$A1" approve "''" null)
ok "C4 approve without a verification method: refused" "$(has "$R" verification_required && echo yes)" "$R"
R=$(decide "$A1" approve "''" "'club_phone_callback'")
REC=$(db "select a.status || '|' || (a.decided_by = '$ADM') || '|' || (a.decided_at is not null) || '|' || a.verified_by_method || '|' || coalesce(a.decision_reason, 'null') from club_applications a where id = '$A1'")
EVT=$(db "select string_agg(action || ':' || coalesce(reason, ''), ',' order by id) from club_application_events where application_id = '$A1' and actor_kind = 'admin' and action <> 'viewed'")
CL=$(db "select c.approval_reason from clubs c join club_applications a on a.club_id = c.id where a.id = '$A1'")
ok "C3 approve with no note: administrator, decision, time and method recorded automatically (application, history, club)" \
   "$(has "$R" '"status": "approved"' && [ "$REC" = "approved|true|true|club_phone_callback|null" ] && has "$EVT" "approved:verified: club_phone_callback" && has "$CL" "(verified: club_phone_callback)" && echo yes)" "$R / $REC / $EVT / $CL"
# C6
N1=$(db "select count(*) || '|' || max(body) from notifications where profile_id = '$P1' and kind = 'club_application'")
O1=$(db "select count(*) from admin_notifications where application_id = '$A1' and kind = 'club_application_decision'")
R2=$(decide "$A1" approve "''" "'club_phone_callback'")
N2=$(db "select count(*) from notifications where profile_id = '$P1' and kind = 'club_application'"); O2=$(db "select count(*) from admin_notifications where application_id = '$A1' and kind = 'club_application_decision'")
ok "C6 the applicant is told once (one notice: owner wording; one email); the repeated approval (replayed) adds neither" \
   "$(echo "$N1" | grep -q "^1|Your application for Tourza Padel is approved. You are the club's owner" && [ "$O1" = 1 ] && has "$R2" '"replayed": true' && [ "$N2" = 1 ] && [ "$O2" = 1 ] && echo yes)" "$N1 / $O1 / $R2 / $N2 / $O2"
# C7
C=$($PSQL -X -At -q -d $T -c "set role service_role" -c "select decision || '|' || email || '|' || coalesce(club_slug, '') || '|' || relationship from claim_decision_emails(10)" 2>&1 | tail -1)
C2=$($PSQL -X -At -q -d $T -c "set role service_role" -c "select count(*) from claim_decision_emails(10)" 2>&1 | tail -1)
ADMC=$($PSQL -X -At -q -d $T -c "set role service_role" -c "select count(*) from claim_admin_notifications(50) where application_id = '$A1' and kind <> 'club_application_submitted'" 2>&1 | tail -1)
ok "C7 the decision email: claimed with the verified account address and the club slug, leased (a second claim gets nothing); never by the MatchSlot email's claim" \
   "$(echo "$C" | grep -qE '^approved\|applicant1@corr.test\|tourza-padel\|owner$' && [ "$C2" = 0 ] && [ "$ADMC" = 0 ] && echo yes)" "$C / $C2 / $ADMC"
# C5
P3=$(mk applicant3); A3=$(newapp "$P3" "Spam Club" "$S2TOWN" "$S3MIN"); submit "$P3" "$A3" >/dev/null
R=$(decide "$A3" reject "''" null)
R2=$(decide "$A3" reject "'Spam'" null)
ok "C5 reject: no reason refused; a short reason (any length) accepted" "$(has "$R" reason_required && has "$R2" '"status": "rejected"' && echo yes)" "$R / $R2"
# C8
P4=$(mk applicant4); A4=$(newapp "$P4" "Second Try Club" "$S2TOWN" "$S3MIN"); submit "$P4" "$A4" >/dev/null
decide "$A4" request_changes "'Please correct the club''s public phone number.'" null >/dev/null
save "$P4" "$A4" 2 '{"town_id":"'"$TOWN"'","phone":"+961 6 555 444"}' >/dev/null; save "$P4" "$A4" 3 "$S3MIN" >/dev/null; submit "$P4" "$A4" >/dev/null
decide "$A4" approve "''" "'in_person'" >/dev/null
N=$(db "select string_agg(left(body, 40), ' / ' order by created_at) from notifications where profile_id = '$P4' and kind = 'club_application'")
O=$(db "select string_agg(split_part(dedupe_key, ':', 1) || ':' || split_part(dedupe_key, ':', 4), ',' order by created_at) from admin_notifications where application_id = '$A4'")
ok "C8 changes, resubmission, approval: one notice and one email per decision; MatchSlot's email for each submission" \
   "$( [ "$(db "select count(*) from notifications where profile_id = '$P4' and kind = 'club_application'")" = 2 ] && has "$N" "MatchSlot asked for a change" \
       && [ "$O" = "club_application_submitted:,club_application_decision:changes_requested,club_application_submitted:,club_application_decision:approved" ] && echo yes)" "$N / $O"
# C9
P5=$(mk applicant5); OW=$(mk owner5); A5=$(newapp "$P5" "Managed Club" "$S2TOWN" '{"applicant_name":"Maya","applicant_phone":"+961 3 111 222","relationship":"authorized_manager","declaration":true}')
submit "$P5" "$A5" >/dev/null
R=$(as "$ADM" "select admin_decide_club_application('$A5', 'approve', null, $(rev "$A5"), 'club_phone_callback', '$OW')")
N=$(db "select body from notifications where profile_id = '$P5' and kind = 'club_application'")
ok "C9 an authorised manager's approval: manager wording (the verified owner owns it)" "$(has "$R" approved && has "$N" "The verified owner owns the club and you are its manager" && echo yes)" "$R / $N"
# C10
AFTER_OLD=$(db "select md5(string_agg(id || ':' || district_code || ':' || name_en || ':' || coalesce(name_ar, ''), ',' order by id)) from towns where seeded and created_at < now() - interval '1 second' or id in (select id from towns where false)")
KEPT=$(db "select count(*) from towns t where exists (select 1 from towns u where u.id = t.id)")
ok "C10 Tourza (طورزا) is in Bsharri; every town that existed before is unchanged" \
   "$( [ "$(db "select district_code || '|' || name_ar from towns where name_en = 'Tourza'")" = "bsharri|طورزا" ] \
       && [ "$($PSQL -X -At -d $T -c "select md5(string_agg(id || ':' || district_code || ':' || name_en || ':' || coalesce(name_ar, ''), ',' order by id)) from towns where id in (select id from towns) and created_at < (select min(created_at) from towns where name_en = 'Tourza')")" = "$TOWNS_BEFORE" ] && echo yes)" "$TOWNS_BEFORE"
# C11
N=$(db "select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))")
H=$(db "select bool_or(has_function_privilege('authenticated', x::regprocedure, 'execute') or has_function_privilege('anon', x::regprocedure, 'execute')) from unnest(array['club_app_notify_decision(uuid)', 'claim_decision_emails(integer)']) x")
ok "C11 286 client-callable functions (unchanged); the two helpers are server only" "$( [ "$N" = 286 ] && [ "$H" = f ] && echo yes)" "$N / $H"
# C12
CL1=$(db "select club_id from club_applications where id = '$A1'"); CL4=$(db "select club_id from club_applications where id = '$A4'")
M1=$(as "$P1" "select string_agg(application_id || '|' || coalesce(club_id::text, '-'), ',') from notifications where kind = 'club_application'")
M3=$(as "$P3" "select string_agg(application_id || '|' || coalesce(club_id::text, '-'), ',') from notifications where kind = 'club_application'")
M4=$(as "$P4" "select string_agg(application_id || '|' || coalesce(club_id::text, '-'), ',' order by created_at) from notifications where kind = 'club_application'")
OTHER=$(as "$P3" "select count(*) from notifications where application_id in ('$A1', '$A4')")
UPD=$(as "$P1" "update notifications set application_id = null where profile_id = '$P1'")
ok "C12 decision notices carry a stable identifier: the application always, the club once approved; own rows only; read only" \
   "$( [ -n "$CL1" ] && [ "$M1" = "$A1|$CL1" ] && [ "$M3" = "$A3|-" ] && [ "$M4" = "$A4|-,$A4|$CL4" ] && [ "$OTHER" = 0 ] && has "$UPD" "permission denied" && echo yes)" "$M1 / $M3 / $M4 / $OTHER / $UPD"
echo "summary: $pass PASS, $fail FAIL"
[ $fail = 0 ] && echo "APPLICATION CORRECTIONS (0154): PASS" || { echo "APPLICATION CORRECTIONS (0154): FAIL"; exit 1; }
