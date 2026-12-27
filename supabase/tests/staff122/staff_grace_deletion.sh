#!/usr/bin/env bash
# DRAFT 0175 (Paul's M4, overnight 26-27 Dec): a deletion route for club team members and admins without the immediate
# close (Apple Hide My Email, stale session, no code). Scratch copy of club090 + 0154..0174 + the draft. LOCAL / CI.
#   T1 receptionist, stale session: the 24-hour request is recorded; locked (writes refused, club powers barred); role
#      kept until processing; "Keep my account" cancels and the role is untouched
#   T2 after 24 hours the receptionist's request closes through the staff rules: role ended (access log), 'closing'
#   T3 sole owner: NOTHING changes at the request (club stays published, roles stay); after 24 hours the club is hidden
#      and the account 'held' for hand-over (one pending hand-over, owner row stays); MatchSlot's hand-over to a new owner
#      then lets the deletion continue
#   T3c a sole owner cancels within 24 hours: club still published, roles intact, powers back (no clean-up needed)
#   T4 co-owner with another operational owner: club stays published; after 24 hours role ended, 'closing'
#   T5 a team member with an open request who then closes immediately (fresh sign-in): closed now, not left 'requested'
#   T6 the same for a sole owner: 'held', the answer says 1 hand-over
#   T7 admin (and an owner who is also an admin): refused on the 24-hour route (admin_role), nothing recorded; once
#      another admin removes the role, the request is accepted like anyone's
#   T9 the worker: a promotion that fails (injected) is undone whole and stays 'requested'; the other due request is
#      still promoted in the same run
#   T8 nothing new is callable: the new helpers and promotion are not executable by signed-in users or anon
#   T0 CONTROL=nodraft: the team member's request is refused with staff_role (today's gap)
#   PSQL="sudo -u postgres psql" bash supabase/tests/staff122/staff_grace_deletion.sh       (CONTROL=nodraft)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=staff122; SRC=${SRC:-club090}; CONTROL=${CONTROL:-}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
DRAFT=supabase/drafts/122-staff-deletion/0175_staff_grace_deletion.sql; [ "$CONTROL" = nodraft ] && DRAFT=""
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-9]_*.sql supabase/migrations/017[0-4]_*.sql $DRAFT; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/s122.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/s122.err; exit 2; }
done
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
claims() {  # $2 = fresh: a sign-in within the last 10 minutes; otherwise an old one (stale session)
  local ts; [ "${2:-}" = fresh ] && ts="extract(epoch from now())::bigint" || ts="extract(epoch from now() - interval '2 days')::bigint"
  echo "select set_config('request.jwt.claim.sub', '$1', false), set_config('request.jwt.claims', json_build_object('sub', '$1', 'amr', json_build_array(json_build_object('method', 'otp', 'timestamp', $ts)))::text, false)"; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "$(claims "$1" "${3:-}")" -c "$2" 2>&1 \
       | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(QUERY|DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]' | tail -1; }
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@s122.test', now()) returning id")
       db "update profiles set name = '$1', age_confirmed_at = now(), age_confirmed_via = 'web', rules_accepted_at = now() where id = '$id'" >/dev/null; echo "$id"; }
club() { db "select set_config('club090.onboarding_write', 'on', false); insert into clubs (name, slug, active, approved_at) values ('$1', '$1-' || left(gen_random_uuid()::text, 8), true, now()) returning id" | tail -1; }
staff() { db "insert into club_staff (club_id, profile_id, role) values ('$1', '$2', '$3')" >/dev/null; }
st() { db "select coalesce(string_agg(status || coalesce('/' || held_reason, ''), ','), 'none') from account_deletions where subject_id = '$1' and status <> 'cancelled'"; }
role() { db "select coalesce((select role from club_staff where club_id = '$1' and profile_id = '$2'), 'none')"; }
shown() { db "select active from clubs where id = '$1'"; }
due() { db "update account_deletions set requested_at = now() - interval '25 hours' where subject_id = '$1' and status = 'requested'; select promote_due_requests()" >/dev/null; }

KA=$(club ka); OA=$(mk owner_a); staff "$KA" "$OA" owner
R1=$(mk recep1); staff "$KA" "$R1" receptionist
if [ "$CONTROL" = nodraft ]; then
  A=$(as "$R1" "select request_account_deletion('web')")
  ok "T0 CONTROL nodraft: a team member's 24-hour request is refused (staff_role), nothing recorded" "$(echo "$A" | grep -q staff_role && [ "$(st "$R1")" = none ] && echo yes)" "$A | $(st "$R1")"
  echo "staff deletion route (draft 0175) CONTROL=$CONTROL: $pass passed, $fail failed"; [ $fail = 0 ]; exit
fi

# T1
A=$(as "$R1" "select request_account_deletion('web')")
W=$(as "$R1" "select set_club_favourite('$KA', true)::text"); B=$(db "select club_powers_barred('$R1')")
ok "T1 receptionist, stale session: requested; writes refused; club powers barred; role kept for now" \
  "$( [ "$(st "$R1")" = requested ] && echo "$W" | grep -q account_closed && [ "$B" = t ] && [ "$(role "$KA" "$R1")" = receptionist ] && echo yes)" "$A | $W | $B | $(role "$KA" "$R1")"
C=$(as "$R1" "select cancel_account_deletion()::text")
ok "T1 Keep my account: request cancelled, role untouched, powers back" "$( [ "$(st "$R1")" = none ] && [ "$(role "$KA" "$R1")" = receptionist ] && [ "$(db "select club_powers_barred('$R1')")" = f ] && echo yes)" "$C | $(st "$R1")"

# T2
as "$R1" "select request_account_deletion('web')" >/dev/null; due "$R1"
ok "T2 after 24 hours: 'closing'; the receptionist's role ended and is in the access log" \
  "$( [ "$(st "$R1")" = closing ] && [ "$(role "$KA" "$R1")" = none ] && [ "$(db "select count(*) from club_access_log where subject = '$R1' and action = 'left' and reason = 'account deletion'")" = 1 ] && echo yes)" "$(st "$R1") | $(role "$KA" "$R1")"

# T3 sole owner
KB=$(club kb); OB=$(mk owner_b); staff "$KB" "$OB" owner; MB=$(mk manager_b); staff "$KB" "$MB" manager
A=$(as "$OB" "select request_account_deletion('web')")
ok "T3 sole owner: requested; nothing changes at the club (still published, both roles stay)" \
  "$( [ "$(st "$OB")" = requested ] && [ "$(shown "$KB")" = t ] && [ "$(role "$KB" "$OB")" = owner ] && [ "$(role "$KB" "$MB")" = manager ] && echo yes)" "$A | $(shown "$KB")"
due "$OB"
ok "T3 after 24 hours: club hidden now; held for hand-over, one pending hand-over; the owner row and the manager stay" \
  "$( [ "$(st "$OB")" = held/ownership_handover ] && [ "$(shown "$KB")" = f ] && [ "$(db "select count(*) from club_ownership_handovers where from_profile = '$OB' and status = 'pending'")" = 1 ] && [ "$(role "$KB" "$OB")" = owner ] && [ "$(role "$KB" "$MB")" = manager ] && echo yes)" "$(st "$OB") | $(shown "$KB") | $(role "$KB" "$OB")/$(role "$KB" "$MB")"
ADM=$(mk admin1); db "update profiles set roles = array_append(roles, 'admin') where id = '$ADM'" >/dev/null
H=$(db "select id from club_ownership_handovers where from_profile = '$OB'")
RS=$(as "$ADM" "select admin_resolve_ownership_handover('$H', 'new_owner', '$MB', 'test hand-over')::text" fresh)
ok "T3 MatchSlot's hand-over to the manager resolves it; the deletion is no longer waiting on it" \
  "$( [ "$(db "select status from club_ownership_handovers where id = '$H'")" = new_owner ] && [ "$(role "$KB" "$MB")" = owner ] && [ "$(st "$OB")" = closing ] && echo yes)" "$RS | $(st "$OB")"

# T3c sole owner cancels
KE=$(club ke); OE=$(mk owner_e); staff "$KE" "$OE" owner
as "$OE" "select request_account_deletion('web')" >/dev/null; B1=$(db "select club_powers_barred('$OE')")
C=$(as "$OE" "select cancel_account_deletion()::text")
ok "T3c a sole owner cancels: club still published, role intact, powers back" \
  "$( [ "$B1" = t ] && [ "$(st "$OE")" = none ] && [ "$(shown "$KE")" = t ] && [ "$(role "$KE" "$OE")" = owner ] && [ "$(db "select club_powers_barred('$OE')")" = f ] && echo yes)" "$B1 | $C | $(shown "$KE")"

# T4 co-owner
KC=$(club kc); OC1=$(mk owner_c1); OC2=$(mk owner_c2); staff "$KC" "$OC1" owner; staff "$KC" "$OC2" owner
as "$OC1" "select request_account_deletion('web')" >/dev/null
S1=$(shown "$KC"); due "$OC1"
ok "T4 co-owner: club stays published; after 24 hours 'closing', role ended, the other owner stays" \
  "$( [ "$S1" = t ] && [ "$(shown "$KC")" = t ] && [ "$(st "$OC1")" = closing ] && [ "$(role "$KC" "$OC1")" = none ] && [ "$(role "$KC" "$OC2")" = owner ] && echo yes)" "$S1 | $(st "$OC1") | $(role "$KC" "$OC1")"

# T5 request then immediate close
R5=$(mk recep5); staff "$KA" "$R5" receptionist
as "$R5" "select request_account_deletion('web')" >/dev/null
A=$(as "$R5" "select close_my_account('web')::text" fresh)
ok "T5 open request, then an immediate close: closed now ('closing'), role ended" "$( [ "$(st "$R5")" = closing ] && [ "$(role "$KA" "$R5")" = none ] && echo yes)" "$A | $(st "$R5")"

# T6 sole owner: request then immediate close
KD=$(club kd); OD=$(mk owner_d); staff "$KD" "$OD" owner
as "$OD" "select request_account_deletion('web')" >/dev/null
A=$(as "$OD" "select close_my_account('web')::text" fresh)
ok "T6 sole owner, open request, then an immediate close: held for hand-over now, club hidden now, answer says 1 hand-over" \
  "$( [ "$(st "$OD")" = held/ownership_handover ] && [ "$(echo "$A" | jq -r .handovers)" = 1 ] && [ "$(shown "$KD")" = f ] && echo yes)" "$A | $(st "$OD")"

# T7 admin; owner who is also an admin
AD2=$(mk admin2); db "update profiles set roles = array_append(roles, 'admin') where id = '$AD2'" >/dev/null
A1=$(as "$AD2" "select request_account_deletion('web')")
KF=$(club kf); OF=$(mk owner_admin); staff "$KF" "$OF" owner; db "update profiles set roles = array_append(roles, 'admin') where id = '$OF'" >/dev/null
A2=$(as "$OF" "select request_account_deletion('web')")
S0="$(st "$AD2")/$(st "$OF")"
db "update profiles set roles = array_remove(roles, 'admin') where id = '$AD2'" >/dev/null   # another admin's action
A3=$(as "$AD2" "select request_account_deletion('web')")
ok "T7 admins (and an owner who is an admin) are refused (admin_role), nothing recorded; after the role is removed, accepted" \
  "$(echo "$A1" | grep -q admin_role && echo "$A2" | grep -q admin_role && [ "$S0" = none/none ] && [ "$(st "$AD2")" = requested ] && [ "$(shown "$KF")" = t ] && echo yes)" "$A1 | $A2 | $S0 | $A3"

# T9 worker isolation
R9a=$(mk recep9a); R9b=$(mk recep9b); staff "$KA" "$R9a" receptionist; staff "$KA" "$R9b" receptionist
as "$R9a" "select request_account_deletion('web')" >/dev/null; as "$R9b" "select request_account_deletion('web')" >/dev/null
db "create function t9_fail() returns trigger language plpgsql as \$\$ begin if new.subject = '$R9a' then raise exception 'injected_failure'; end if; return new; end \$\$" >/dev/null
db "create trigger t9_fail before insert on club_access_log for each row execute function t9_fail()" >/dev/null
db "update account_deletions set requested_at = now() - interval '25 hours' where subject_id in ('$R9a', '$R9b')" >/dev/null
N=$(db "select promote_due_requests()")
ok "T9 a failing promotion is undone whole and stays requested (role kept); the other due request is still promoted" \
  "$( [ "$(st "$R9a")" = requested ] && [ "$(role "$KA" "$R9a")" = receptionist ] && [ "$(st "$R9b")" = closing ] && [ "$(role "$KA" "$R9b")" = none ] && echo yes)" "n=$N | $(st "$R9a")/$(role "$KA" "$R9a") | $(st "$R9b")/$(role "$KA" "$R9b")"
db "drop trigger t9_fail on club_access_log; drop function t9_fail()" >/dev/null

# T8
X=$(db "select string_agg(f || ':' || has_function_privilege(r, f, 'execute'), ' ') from unnest(array['staff_lock_clubs_sole(uuid)', 'staff_promote_internal(uuid)', 'promote_request(uuid)', 'promote_due_requests(interval)', 'staff_close_internal(uuid,text)']) f, unnest(array['anon', 'authenticated']) r")
ok "T8 none of the helpers or the promotion is callable by anon or signed-in users" "$(echo "$X" | grep -q ':true' || echo yes)" "$X"

echo "staff deletion route (draft 0175): $pass passed, $fail failed"
[ $fail = 0 ]
