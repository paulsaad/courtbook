#!/usr/bin/env bash
# Stage s9 permissions, function by function (Aux's localdbS9Permissions, adopted by Main, 16 Dec). On a staging-like
# database: the final 0.9.0 stage at 0149 (club090_base), every public function's EXECUTE for anon, authenticated and
# service_role is recorded; then 0150-0153 are applied exactly as staging-db.yml would, and:
#   S1 every function that existed at 0149 keeps exactly its three grants (none widened, none lost);
#   S2 the 15 client functions 0150-0152 add (14 + admin_report_clubs) are callable when signed in, never signed out;
#   S3 the 18 internal helpers they add are callable by the service role only;
#   S4 nothing else is new;
#   S5 the client-callable set is exactly 286 (0149's 271 + 15), the count the postchecks pin.
# CONTROL=stray_grant plants stray anon grants after the stage (an existing function and a new one): S1 and S2 must fail.
# LOCAL ONLY.  PSQL="sudo -u postgres psql" bash supabase/tests/club090/s9_permissions.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=s9_perms_q; BASE=${BASE:-club090_base}
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $BASE" >/dev/null 2>&1 || { echo "needs $BASE"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
[ "$(db "select to_regclass('public.club_applications') is null")" = t ] || { echo "$BASE already has s9"; exit 2; }
SNAP="select p.oid::regprocedure::text || '|' || has_function_privilege('anon', p.oid, 'execute') || '|' || has_function_privilege('authenticated', p.oid, 'execute') || '|' || has_function_privilege('service_role', p.oid, 'execute')
        from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')
         and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') order by 1"
db "$SNAP" > /tmp/s9perm_before.txt
for f in 0150_club_applications 0151_staff_account_deletion 0152_club_reports_policy 0153_s9_internal_helper_grants; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f supabase/migrations/$f.sql >/dev/null 2>&1 || { echo "$f did not apply"; exit 2; }
done
. supabase/tests/lib/mutate.sh
[ "${CONTROL:-}" = stray_grant ] && mutate_sql $T stray_grant "grant execute on function admin_ownership_handovers() to anon; grant execute on function admin_reports(text) to anon" \
  "select has_function_privilege('anon', 'admin_reports(text)', 'execute') and has_function_privilege('anon', 'admin_ownership_handovers()', 'execute')"
mutation_required
db "$SNAP" > /tmp/s9perm_after.txt
pass=0; fail=0
ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
CLIENT="admin_account_by_email(text) admin_club_application(uuid) admin_club_applications(text) admin_decide_club_application(uuid,text,text,integer,text,uuid) admin_retry_notification(uuid) claimable_clubs() club_application_save(uuid,integer,jsonb) club_application_submit(uuid,integer) club_application_withdraw(uuid) club_set_published(uuid,boolean,text) my_club_application(uuid) my_club_applications() admin_ownership_handovers() admin_resolve_ownership_handover(uuid,text,uuid,text) admin_report_clubs(uuid[])"
HELPERS="club_name_key(text) club_app_log(uuid,text,text,text) club_app_admin() club_application_missing(club_applications) club_application_matches(uuid) club_free_slug(text) claim_admin_notifications(integer) finish_admin_notification(uuid,uuid,boolean,text) club_applications_erase_for(uuid) club_applications_on_data_removed() club_application_events_append_only() club_applicant_problem(uuid) club_applicant_check(uuid) staff_leave_for_deletion(uuid,uuid,text,boolean) staff_close_internal(uuid,text) club_operational_owner_exists(uuid,uuid) club_hide_without_owner(uuid,text,uuid) account_suspensions_hide_clubs()"
norm() { db "select to_regprocedure('$1')::text"; }
# compare per function: the before line must appear unchanged after
lost=$(comm -23 <(sort /tmp/s9perm_before.txt) <(sort /tmp/s9perm_after.txt))
ok "S1 every function that existed at 0149 ($(wc -l < /tmp/s9perm_before.txt)) keeps exactly its grants for anon, authenticated and service_role" "$( [ -z "$lost" ] && echo yes)" "$(echo "$lost" | head -5 | tr '\n' ';')"
new=$(comm -13 <(cut -d'|' -f1 /tmp/s9perm_before.txt | sort) <(cut -d'|' -f1 /tmp/s9perm_after.txt | sort))
bad=""; for f in $CLIENT; do n=$(norm "$f"); l=$(grep -F "$n|" /tmp/s9perm_after.txt | head -1); case "$l" in "$n|false|true|"*) ;; *) bad="$bad $f=[$l]";; esac; echo "$new" | grep -qxF "$n" || bad="$bad $f(not new)"; done
ok "S2 the 15 client functions of 0150-0152 are new, callable when signed in, never signed out" "$( [ -z "$bad" ] && echo yes)" "$bad"
bad=""; for f in $HELPERS; do n=$(norm "$f"); l=$(grep -F "$n|" /tmp/s9perm_after.txt | head -1); [ "$l" = "$n|false|false|true" ] || bad="$bad $f=[$l]"; done
ok "S3 the 18 internal helpers are callable by the service role only" "$( [ -z "$bad" ] && echo yes)" "$bad"
known=$(for f in $CLIENT $HELPERS; do norm "$f"; done | sort)
other=$(comm -23 <(echo "$new" | sort) <(echo "$known"))
ok "S4 nothing else is new (functions added by s9: $(echo "$new" | grep -c .))" "$( [ -z "$other" ] && echo yes)" "$(echo "$other" | tr '\n' ' ')"
n=$(awk -F'|' '$2 == "true" || $3 == "true"' /tmp/s9perm_after.txt | wc -l | tr -d ' ')
ok "S5 the client-callable set is 286 (0149's 271 + 15)" "$( [ "$n" = 286 ] && echo yes)" "$n"
# S6 (WS1/WS5, 16 Dec night): the whole after-state equals the reviewed list, function by function (signature|anon|
# authenticated|service_role), so a change anywhere, not only in s9's own functions, needs the list reviewed again.
# WRITE_LIST=1 rewrites the list from this run (then review the diff; never to turn a failure green).
LIST=docs/club/090/s9-permissions-reviewed.txt
if [ "${WRITE_LIST:-0}" = 1 ]; then
  { echo "# MatchSlot 0.9.0 stage s9 (0149 + 0150-0153): every public function: signature|anon|authenticated|service_role"
    echo "# generated by supabase/tests/club090/s9_permissions.sh WRITE_LIST=1; reviewed by Main and Aux"; sort /tmp/s9perm_after.txt; } > $LIST
fi
d=$(diff <(grep -v '^#' $LIST 2>/dev/null) <(sort /tmp/s9perm_after.txt) | grep '^[<>]' | head -6)
ok "S6 every public function's grants equal the reviewed list ($(grep -vc '^#' $LIST 2>/dev/null) functions, $(awk -F'|' '!/^#/ && ($2=="true"||$3=="true")' $LIST 2>/dev/null | wc -l | tr -d ' ') client-callable)" "$( [ -s $LIST ] && [ -z "$d" ] && echo yes)" "$(echo "$d" | tr '\n' ';')"
echo "summary: $pass PASS, $fail FAIL"
[ $fail = 0 ] && echo "S9 PERMISSIONS: PASS" || { echo "S9 PERMISSIONS: FAIL"; exit 1; }
