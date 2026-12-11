#!/usr/bin/env bash
# Team management (draft 0140): invitations, confirmation, roles, removal, ownership safeguards, cross-club access.
# Scratch copy of club090. LOCAL ONLY. Role rules are the draft's (D-R1 open): these tests pin what the draft does.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/team.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_team
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | tail -1; }
n=0; f=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else f=$((f+1)); echo "FAIL $1: wanted [$3], got [$2]"; fi; }
OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002; REC=c9000000-0000-4000-8000-00000000a003
OTH=c9000000-0000-4000-8000-00000000a004; ADM=c9000000-0000-4000-8000-00000000a005; PLY=c9000000-0000-4000-8000-00000000a006
CED=c9000000-0000-4000-8000-0000000c0001
N1=c9000000-0000-4000-8000-0000000f0001; N2=c9000000-0000-4000-8000-0000000f0002; N3=c9000000-0000-4000-8000-0000000f0003
q "insert into auth.users (id, email) values ('$N1', 'nadia.k@example.test'), ('$N2', 'sami.t@example.test'), ('$N3', 'joe@example.test');
   update profiles set name = 'Nadia K', rules_accepted_at = now() where id = '$N1';
   update profiles set name = 'Sami T', rules_accepted_at = now() where id = '$N2';
   update profiles set name = 'Joe', rules_accepted_at = now() where id = '$N3'" >/dev/null
role() { q "select coalesce((select role from club_staff where club_id = '$CED' and profile_id = '$1'), 'none')"; }
inv_id() { q "select id from club_invitations where token_hash = sha256(convert_to('$1', 'UTF8'))"; }

echo "== who may invite whom"
TOK=$(as $OWN "select create_club_invitation('$CED', 'manager', 'Nadia, new manager')")
chk "I1 the owner invites a manager: a single-use link (64 characters, only its hash stored)" "${#TOK}/$(q "select count(*) from club_invitations where token_hash = sha256(convert_to('$TOK', 'UTF8'))")/$(q "select count(*) from club_invitations where note like '%$TOK%'")" "64/1/0"
TR=$(as $MAN "select create_club_invitation('$CED', 'receptionist', 'Sami, evenings')")
chk "I2 a manager invites a receptionist" "${#TR}" "64"
chk "I3 a manager cannot invite a manager; a receptionist cannot invite; a player cannot; another club's staff cannot" \
  "$(as $MAN "select create_club_invitation('$CED', 'manager', 'x')") | $(as $REC "select create_club_invitation('$CED', 'receptionist', 'x')") | $(as $PLY "select create_club_invitation('$CED', 'receptionist', 'x')") | $(as $OTH "select create_club_invitation('$CED', 'receptionist', 'x')")" \
  "ERR forbidden | ERR forbidden | ERR forbidden | ERR forbidden"
chk "I4 nobody invites an owner directly, not even the owner (ownership moves only by transfer); unknown roles refused" \
  "$(as $OWN "select create_club_invitation('$CED', 'owner', 'x')") | $(as $OWN "select create_club_invitation('$CED', 'admin', 'x')")" "ERR forbidden | ERR bad_role"

echo "== accepting: single use, bound to the account"
chk "A1 Nadia accepts: waiting for the owner's confirmation; no access yet" \
  "$(as $N1 "select accept_club_invitation('$TOK')->>'status'") $(role $N1) $(as $N1 "select club_overview('$CED') is not null")" "awaiting_confirmation none ERR forbidden"
chk "A2 Nadia opens the link again: the same answer (no second acceptance)" "$(as $N1 "select accept_club_invitation('$TOK')->>'status'")" "awaiting_confirmation"
chk "A3 someone else uses the same link: refused, it is used" "$(as $N2 "select accept_club_invitation('$TOK')")" "ERR invitation_invalid"
chk "A4 a wrong or empty token: refused the same way (no hint)" "$(as $N2 "select accept_club_invitation('nope')") | $(as $N2 "select accept_club_invitation(null)")" "ERR invitation_invalid | ERR invitation_invalid"
chk "A5 the owner's list shows it accepted, with a masked e-mail" \
  "$(as $OWN "select status || '/' || accepted_name || '/' || accepted_contact from club_invitations_list('$CED') where id = '$(inv_id $TOK)'")" "awaiting_confirmation/Nadia K/n***@example.test"
chk "A6 a manager's list shows only receptionist invitations; a receptionist and another club's staff cannot list" \
  "$(as $MAN "select string_agg(distinct role, ',') from club_invitations_list('$CED')") | $(as $REC "select count(*) from club_invitations_list('$CED')") | $(as $OTH "select count(*) from club_invitations_list('$CED')")" \
  "receptionist | ERR forbidden | ERR forbidden"

echo "== confirming"
chk "C1 another club's staff, a receptionist, a manager (for a manager invitation) cannot confirm (not even see it)" \
  "$(as $OTH "select confirm_club_invitation('$(inv_id $TOK)', true)") | $(as $REC "select confirm_club_invitation('$(inv_id $TOK)', true)") | $(as $MAN "select confirm_club_invitation('$(inv_id $TOK)', true)")" \
  "ERR not_found | ERR not_found | ERR not_found"
chk "C2 the owner confirms: Nadia is a manager now, and can open the overview" \
  "$(as $OWN "select confirm_club_invitation('$(inv_id $TOK)', true)") $(role $N1) $(as $N1 "select club_overview('$CED') is not null")" "confirmed manager t"
chk "C3 confirming again: refused (the invitation is spent)" "$(as $OWN "select confirm_club_invitation('$(inv_id $TOK)', true)")" "ERR invitation_invalid"
chk "C4 an existing member accepting another invitation: already_member" \
  "$(as $N1 "select accept_club_invitation('$(as $OWN "select create_club_invitation('$CED', 'receptionist', 'dup')")')")" "ERR already_member"

echo "== refusing, revoking, expiry"
as $N2 "select accept_club_invitation('$TR')" >/dev/null
chk "R1 the manager refuses the account that accepted (not the intended person): no membership" \
  "$(as $MAN "select confirm_club_invitation('$(inv_id $TR)', false)") $(role $N2)" "revoked none"
T3=$(as $OWN "select create_club_invitation('$CED', 'receptionist', 'to revoke')")
chk "R2 a manager who did not create it cannot revoke the owner's invitation; a receptionist cannot" \
  "$(as $MAN "select revoke_club_invitation('$(inv_id $T3)')") | $(as $REC "select revoke_club_invitation('$(inv_id $T3)')")" "ERR not_found | ERR not_found"
chk "R3 the owner revokes it: the link no longer works" "$(as $OWN "select revoke_club_invitation('$(inv_id $T3)')") $(as $N3 "select accept_club_invitation('$T3')")" "revoked ERR invitation_invalid"
T4=$(as $OWN "select create_club_invitation('$CED', 'receptionist', 'expires')")
q "update club_invitations set expires_at = now() - interval '1 minute' where id = '$(inv_id $T4)'" >/dev/null
chk "R4 an expired link (72 h): refused" "$(as $N3 "select accept_club_invitation('$T4')")" "ERR invitation_invalid"
T5=$(as $OWN "select create_club_invitation('$CED', 'receptionist', 'late confirm')")
as $N3 "select accept_club_invitation('$T5')" >/dev/null
q "update club_invitations set expires_at = now() - interval '8 days' where id = '$(inv_id $T5)'" >/dev/null
chk "R5 accepted but not confirmed within 7 days after expiry: the confirmation is refused; shown as expired" \
  "$(as $OWN "select confirm_club_invitation('$(inv_id $T5)', true)") $(as $OWN "select status from club_invitations_list('$CED') where id = '$(inv_id $T5)'") $(role $N3)" "ERR invitation_invalid expired none"
q "delete from club_invitations where created_by = '$OWN' and accepted_at is null" >/dev/null
for i in $(seq 1 20); do as $OWN "select create_club_invitation('$CED', 'receptionist', 'bulk $i')" >/dev/null; done
chk "R6 at most 20 open invitations per club" "$(as $OWN "select create_club_invitation('$CED', 'receptionist', 'one too many')")" "ERR too_many_invitations"

echo "== roles and removal"
chk "M1 a manager cannot change roles; the owner can (receptionist → manager → receptionist)" \
  "$(as $MAN "select club_set_role('$CED', '$REC', 'manager')") | $(as $OWN "select club_set_role('$CED', '$REC', 'manager')") $(role $REC) $(as $OWN "select club_set_role('$CED', '$REC', 'receptionist')")" \
  "ERR forbidden | changed manager changed"
chk "M2 no role change makes or unmakes an owner" "$(as $OWN "select club_set_role('$CED', '$MAN', 'owner')") | $(as $OWN "select club_set_role('$CED', '$OWN', 'manager')")" "ERR bad_role | ERR forbidden"
chk "M3 a manager removes a receptionist, not a manager; another club's staff removes nobody" \
  "$(as $MAN "select club_remove_member('$CED', '$N1')") | $(as $OTH "select club_remove_member('$CED', '$REC')") | $(as $MAN "select club_remove_member('$CED', '$REC')") $(role $REC)" \
  "ERR forbidden | ERR forbidden | removed none"
chk "M4 the last owner cannot leave or be removed (the club keeps an owner)" "$(as $OWN "select club_remove_member('$CED', '$OWN')") $(role $OWN)" "ERR last_owner owner"
chk "M5 a removed member is refused at once (no cached access)" "$(as $REC "select club_overview('$CED') is not null")" "ERR forbidden"
chk "M6 every change above is in the club's access log (invited, accepted, confirmed, invitation_revoked, role_changed, removed)" \
  "$(q "select count(distinct action) from club_access_log where club_id = '$CED' and action in ('invited', 'accepted', 'confirmed', 'invitation_revoked', 'role_changed', 'removed')")" "6"

echo "== the owner safeguard guards owners only (11 Dec: ownerless clubs right after 0140)"
chk "M7 the service path cannot take the last owner away either (direct delete; direct demotion)" \
  "$(q "delete from club_staff where club_id = '$CED' and profile_id = '$OWN'") | $(q "update club_staff set role = 'manager' where club_id = '$CED' and profile_id = '$OWN'") $(role $OWN)" \
  "ERR last_owner | ERR last_owner owner"
BAT=$(q "select id from clubs where slug = 'batroun'")
q "insert into club_staff (club_id, profile_id, role) values ('$BAT', '$N2', 'manager'), ('$BAT', '$N3', 'manager')" >/dev/null
chk "M8 an active club with no owner yet (every club right after 0140): a member can still be removed or have a role changed" \
  "$(q "delete from club_staff where club_id = '$BAT' and profile_id = '$N3' returning 'removed'") $(q "update club_staff set role = 'receptionist' where club_id = '$BAT' and profile_id = '$N2' returning role")" \
  "removed receptionist"

echo; echo "$n checks, $f failed"
[ "$f" = 0 ] && echo "TEAM: PASS" || { echo "TEAM: FAIL"; exit 1; }
