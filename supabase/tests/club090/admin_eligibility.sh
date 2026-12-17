#!/usr/bin/env bash
# Review 16 Dec night (Paul): N-2 and N-4 of the final qualification report, as functional tests on the real functions.
#   N-2 a suspended or closing platform admin cannot use the hand-over admin functions, the club-report lookup or the
#       transfer approval (as 0150's registration admin functions: club_app_admin); a working admin still can
#   N-4 ownership is never transferred to an ineligible account (suspended or closing, 18+ unconfirmed, e-mail
#       unconfirmed), whenever the eligibility changes: at the request, the acceptance or the admin's approval
# LOCAL ONLY: a scratch copy of courtbook_test (all migrations).
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/admin_eligibility.sh
# CONTROL=admin_gate: admin_report_clubs back on is_admin() -> E1 must fail.
# CONTROL=no_rule: approve_ownership_transfer without the eligibility rule -> E6 must fail.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=admin_elig_q
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template ${SRC:-courtbook_test}" >/dev/null 2>&1 || { echo "needs courtbook_test"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
. supabase/tests/lib/mutate.sh
[ "${CONTROL:-}" = admin_gate ] && mutate_fn $T 'admin_report_clubs(uuid[])' 'if not club_app_admin() then' 'if not is_admin() then'
[ "${CONTROL:-}" = no_rule ] && mutate_fn $T 'approve_ownership_transfer(uuid,boolean,text)' "problem := club_applicant_problem(x.to_profile);" "problem := null;"
mutation_required
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 \
       | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]*\^' | tail -1; }
pass=0; fail=0
ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
has() { echo "$1" | grep -q -- "$2"; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@elig.test', ${2:-now()}) returning id")
       [ "${3:-adult}" = adult ] && db "update profiles set age_confirmed_at = now(), age_confirmed_via = 'web' where id = '$id'" >/dev/null; echo "$id"; }
ADM=$(mk admin); SADM=$(mk suspended_admin); DADM=$(mk closing_admin)
db "update profiles set roles = '{player,admin}' where id in ('$ADM', '$SADM', '$DADM')" >/dev/null
db "insert into account_suspensions (profile_id, reason) values ('$SADM', 'test')" >/dev/null
db "insert into account_deletions (subject_id, requested_via, status, held_reason) values ('$DADM', 'support', 'held', 'legal_hold')" >/dev/null
calls() { echo "$(as $1 "select admin_ownership_handovers()") | $(as $1 "select admin_resolve_ownership_handover(gen_random_uuid(), 'club_hidden', null, 'checked by phone')") | $(as $1 "select count(*) from admin_report_clubs(array[]::uuid[])") | $(as $1 "select approve_ownership_transfer(gen_random_uuid(), false, 'refused for the test')")"; }
R=$(calls $SADM); R2=$(calls $DADM); R3=$(calls $ADM)
ok "E1 a suspended admin is refused by all four (hand-overs list and decision, club-report lookup, transfer approval)" "$( [ "$(echo "$R" | grep -o forbidden | wc -l)" = 4 ] && echo yes)" "$R"
ok "E2 a closing admin (deletion held) is refused by all four" "$( [ "$(echo "$R2" | grep -o forbidden | wc -l)" = 4 ] && echo yes)" "$R2"
ok "E3 a working admin is not refused (a dummy id answers not_found, the list answers)" "$( ! has "$R3" forbidden && echo yes)" "$R3"

# N-4: a club, its owner, and members to whom ownership could pass
OWN=$(mk owner); Q1=$(mk q1); Q2=$(mk q2); Q3=$(mk q3); Q4=$(mk q4 null); Q5=$(mk q5 "now()" noage); Q6=$(mk q6)
C=$(db "insert into clubs (name, slug, active) values ('Elig Courts', 'elig-courts', true) returning id")
for q in "$OWN owner" "$Q1 manager" "$Q2 manager" "$Q3 manager" "$Q4 manager" "$Q5 manager" "$Q6 manager"; do set -- $q; db "insert into club_staff (club_id, profile_id, role) values ('$C', '$1', '$2')" >/dev/null; done
db "insert into account_suspensions (profile_id, reason) values ('$Q1', 'test')" >/dev/null
R=$(as $OWN "select request_ownership_transfer('$C', '$Q1', 'none')")
ok "E4 a transfer to a suspended member is refused at the request (owner_restricted); nothing recorded" "$(has "$R" owner_restricted && [ "$(db "select count(*) from club_ownership_transfers where to_profile = '$Q1'")" = 0 ] && echo yes)" "$R"
T2=$(as $OWN "select request_ownership_transfer('$C', '$Q2', 'none')"); db "insert into account_suspensions (profile_id, reason) values ('$Q2', 'test')" >/dev/null
R=$(as $Q2 "select accept_ownership_transfer('$T2')")
ok "E5 suspended after the request: the acceptance is refused (owner_restricted)" "$(has "$R" owner_restricted && [ "$(db "select status from club_ownership_transfers where id = '$T2'")" = requested ] && echo yes)" "$R"
as $OWN "select cancel_ownership_transfer('$T2')" >/dev/null   # one open transfer per club
T3=$(as $OWN "select request_ownership_transfer('$C', '$Q3', 'none')"); as $Q3 "select accept_ownership_transfer('$T3')" >/dev/null
db "insert into account_deletions (subject_id, requested_via, status, held_reason) values ('$Q3', 'support', 'held', 'legal_hold')" >/dev/null
R=$(as $ADM "select approve_ownership_transfer('$T3', true, 'checked the new owner')")
ok "E6 closing after the acceptance: the approval is refused (owner_restricted); the club keeps its eligible owner" \
   "$(has "$R" owner_restricted && [ "$(db "select string_agg(profile_id::text, ',') from club_staff where club_id = '$C' and role = 'owner'")" = "$OWN" ] && echo yes)" "$R"
RF=$(as $ADM "select approve_ownership_transfer('$T3', false, 'new owner is closing the account')")   # the admin then refuses it
ok "E6b the refused approval leaves the transfer for the admin to refuse, which closes it" "$( [ "$RF" = refused ] && echo yes)" "$RF"
R=$(as $OWN "select request_ownership_transfer('$C', '$Q4', 'none')"); R2=$(as $OWN "select request_ownership_transfer('$C', '$Q5', 'none')")
ok "E7 a member without a confirmed e-mail or 18+ answer cannot be offered the club" "$(has "$R" owner_email_not_confirmed && has "$R2" owner_age_not_confirmed && echo yes)" "$R / $R2"
T6=$(as $OWN "select request_ownership_transfer('$C', '$Q6', 'manager')"); as $Q6 "select accept_ownership_transfer('$T6')" >/dev/null
R=$(as $ADM "select approve_ownership_transfer('$T6', true, 'checked the new owner')")
ok "E8 an eligible member: requested, accepted and approved; the new owner owns it, the old owner stays a manager" \
   "$( [ "$R" = approved ] && [ "$(db "select role from club_staff where club_id = '$C' and profile_id = '$Q6'")" = owner ] && [ "$(db "select role from club_staff where club_id = '$C' and profile_id = '$OWN'")" = manager ] && echo yes)" "$R"
N=$(db "select count(*) from clubs c where c.active and c.slug = 'elig-courts' and not exists (select 1 from club_staff s where s.club_id = c.id and s.role = 'owner' and not club_powers_barred(s.profile_id))")
ok "E9 the published club has an eligible, operational owner throughout" "$( [ "$N" = 0 ] && echo yes)" "$N"
# Paul's moderation policy (16 Dec night; full suite: moderation_owner.sh): suspending the sole owner hides the club
C2=$(db "insert into clubs (name, slug, active) values ('Elig Two', 'elig-two', true) returning id"); O2=$(mk owner2); db "insert into club_staff (club_id, profile_id, role) values ('$C2', '$O2', 'owner')" >/dev/null
as $ADM "select admin_suspend('$O2', 'abuse confirmed')" >/dev/null
ok "E10 admin_suspend of a published club's only owner hides the club (no promotion, owner kept)" \
   "$( [ "$(db "select active from clubs where id = '$C2'")" = f ] && [ "$(db "select role from club_staff where club_id = '$C2' and profile_id = '$O2'")" = owner ] && echo yes)" "$(db "select active from clubs where id = '$C2'")"
echo "summary: $pass PASS, $fail FAIL"
[ $fail = 0 ] && echo "ADMIN AND OWNER ELIGIBILITY: PASS" || { echo "ADMIN AND OWNER ELIGIBILITY: FAIL"; exit 1; }
