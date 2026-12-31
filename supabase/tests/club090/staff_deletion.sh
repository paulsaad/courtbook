#!/usr/bin/env bash
# 0151 (Aux's draft 0152 rev 2, numbered by Main, 16 Dec): account deletion started by club staff, with a controlled
# ownership handover for a club's sole owner. LOCAL ONLY: a scratch copy of courtbook_test (or SRC) plus 0150 and 0151.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/staff_deletion.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=staff_del_q
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template ${SRC:-courtbook_test}" >/dev/null 2>&1 || { echo "needs courtbook_test"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
# the template normally has 0150-0153 already (supabase/migrations); apply them only to a database without them
if [ "$($PSQL -X -At -d $T -c "select to_regclass('public.club_ownership_handovers') is null")" = t ]; then
  for f in supabase/migrations/0150_club_applications.sql supabase/migrations/0151_staff_account_deletion.sql; do
    $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f $f >/dev/null 2>&1 || { echo "$f did not apply"; exit 2; }
  done
fi
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
# as <uuid> <sql>: signed in, with a fresh sign-in (the 10-minute rule of account deletion)
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" \
       -c "select set_config('request.jwt.claims', json_build_object('sub', '$1', 'amr', json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)))::text, false)" \
       -c "$2" 2>&1 | sed -n '3,$p' | sed 's/^ERROR: *//' | grep -vE '^(DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]*\^' | tail -1; }
pass=0; fail=0
ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
has() { echo "$1" | grep -q -- "$2"; }
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@del.test', now()) returning id")
       db "update profiles set name = '$1', age_confirmed_at = now(), age_confirmed_via = 'web' where id = '$id'" >/dev/null; echo "$id"; }
club() { db "insert into clubs (name, slug, active) values ('$1', '$2', true) returning id"; }
staff() { db "insert into club_staff (club_id, profile_id, role) values ('$1', '$2', '$3')" >/dev/null; }
role() { db "select coalesce((select role from club_staff where club_id = '$1' and profile_id = '$2'), 'none')"; }
dstat() { db "select coalesce((select status || ':' || coalesce(held_reason, '') from account_deletions where subject_id = '$1'), 'none')"; }

ADM=$(mk admin1); ADM2=$(mk admin2); db "update profiles set roles = '{player,admin}' where id in ('$ADM', '$ADM2')" >/dev/null
OWN=$(mk owner1); REC=$(mk reception1); CO=$(mk coowner1); SOLE=$(mk sole1); SOLE2=$(mk sole2); SOLE3=$(mk sole3); NEWO=$(mk newowner1); X=$(mk player1)
A=$(club "Alpha Courts" alpha-del); B=$(club "Beta Courts" beta-del); C=$(club "Gamma Courts" gamma-del); D=$(club "Delta Courts" delta-del)
staff "$A" "$OWN" owner; staff "$A" "$REC" receptionist; staff "$A" "$CO" owner
staff "$B" "$SOLE" owner; staff "$C" "$SOLE2" owner; staff "$D" "$SOLE3" owner

R=$(as "$REC" "select close_my_account('web')")
ok "S1 a receptionist starts deletion in the app: the role ends (logged as left) and the normal deletion runs" \
   "$( [ "$(role "$A" "$REC")" = none ] && [ "$(dstat "$REC")" != none ] && has "$R" '"handovers": 0' && [ "$(db "select count(*) from club_access_log where club_id = '$A' and subject = '$REC' and action = 'left'")" = 1 ] && echo yes)" "$R / $(dstat "$REC")"
R=$(as "$CO" "select close_my_account('web')")
ok "S2 an owner of a club that has another owner leaves it; the club keeps its other owner" \
   "$( [ "$(role "$A" "$CO")" = none ] && [ "$(role "$A" "$OWN")" = owner ] && has "$R" '"handovers": 0' && echo yes)" "$R"
R=$(as "$SOLE" "select close_my_account('web')")
ok "S3 a club's sole owner: the account is held for a handover; the club keeps its owner and is hidden meanwhile (Paul, 16 Dec: no new booking without an owner who can run it)" \
   "$(has "$R" '"handovers": 1' && [ "$(dstat "$SOLE")" = "held:ownership_handover" ] && [ "$(role "$B" "$SOLE")" = owner ] && [ "$(db "select active::text || ':' || unpublished_reason from clubs where id = '$B'")" = "false:automatic: no eligible owner (the last owner is closing their account)" ] && echo yes)" "$R / $(dstat "$SOLE")"
R=$(db "select delete_account_data('$SOLE', true)")
ok "S3b the deletion worker's held step (cancel-only) runs for the waiting owner (0086 would refuse it: staff_role) and keeps the role" \
   "$( ! has "$R" ERROR && [ "$(role "$B" "$SOLE")" = owner ] && [ "$(dstat "$SOLE")" = "held:ownership_handover" ] && echo yes)" "$R"
R=$(db "select delete_account_data('$SOLE', false)")
ok "S3c the full data step still waits for the handover" "$(has "$R" 'held: ownership_handover' && echo yes)" "$R"
R=$(as "$SOLE" "select close_my_account('web')")
ok "S4 a second tap answers the same deletion (nothing new)" "$(has "$R" '"new": false' && [ "$(db "select count(*) from club_ownership_handovers where from_profile = '$SOLE'")" = 1 ] && echo yes)" "$R"
R=$(as "$ADM" "select close_my_account('web')")
ok "S5 a platform admin is still refused (another admin removes the role first)" "$(has "$R" admin_role && echo yes)" "$R"
L=$(as "$ADM" "select admin_ownership_handovers()"); L2=$(as "$X" "select admin_ownership_handovers()")
ok "S6 MatchSlot sees the pending handover; a player cannot" "$(has "$L" "Beta Courts" && has "$L2" forbidden && echo yes)" "$L2"
H=$(db "select id from club_ownership_handovers where from_profile = '$SOLE'")
R=$(as "$ADM" "select admin_resolve_ownership_handover('$H', 'new_owner', '$NEWO', 'short')")
R2=$(as "$ADM" "select admin_resolve_ownership_handover('$H', 'new_owner', '$SOLE', 'verified by phone call')")
R3=$(as "$ADM" "select admin_resolve_ownership_handover('$H', 'new_owner', '$ADM', 'verified by phone call')")
R4=$(as "$X" "select admin_resolve_ownership_handover('$H', 'new_owner', '$NEWO', 'verified by phone call')")
ok "S7 refused: a short reason, the leaving owner, the deciding admin, a non-admin" \
   "$(has "$R" reason_required && has "$R2" owner_required && has "$R3" self_assignment && has "$R4" forbidden && echo yes)" "$R / $R2 / $R3 / $R4"
db "update auth.users set email_confirmed_at = null where id = '$NEWO'" >/dev/null
R=$(as "$ADM" "select admin_resolve_ownership_handover('$H', 'new_owner', '$NEWO', 'verified by phone call')")
ok "S8 a new owner without a confirmed e-mail is refused" "$(has "$R" owner_email_not_confirmed && echo yes)" "$R"
db "update auth.users set email_confirmed_at = now() where id = '$NEWO'" >/dev/null
R=$(as "$ADM" "select admin_resolve_ownership_handover('$H', 'new_owner', '$NEWO', 'verified by phone call')")
ok "S9 handover to a verified new owner: they own the club, the leaving owner is gone, and the deletion continues; the club stays hidden until the new owner publishes it (rule 6)" \
   "$( [ "$(role "$B" "$NEWO")" = owner ] && [ "$(role "$B" "$SOLE")" = none ] && [ "$(dstat "$SOLE")" != "held:ownership_handover" ] && [ "$(db "select active from clubs where id = '$B'")" = f ] && echo yes)" "$R / $(dstat "$SOLE")"
R=$(as "$ADM" "select admin_resolve_ownership_handover('$H', 'new_owner', '$NEWO', 'verified by phone call')")
ok "S10 a resolved handover answers the same outcome (replay); nothing changes" "$(has "$R" '"replayed": true' && [ "$(role "$B" "$NEWO")" = owner ] && echo yes)" "$R"
as "$SOLE2" "select close_my_account('web')" >/dev/null; H2=$(db "select id from club_ownership_handovers where from_profile = '$SOLE2'")
R=$(as "$ADM" "select admin_resolve_ownership_handover('$H2', 'club_hidden', null, 'club stops using MatchSlot')")
ok "S11 or the club is hidden: unpublished with the reason, the owner leaves, bookings and records stay" \
   "$( [ "$(db "select active from clubs where id = '$C'")" = f ] && [ "$(role "$C" "$SOLE2")" = none ] && [ "$(db "select count(*) from clubs where id = '$C'")" = 1 ] && [ "$(dstat "$SOLE2")" != "held:ownership_handover" ] && echo yes)" "$R"
as "$SOLE3" "select close_my_account('web')" >/dev/null; H3=$(db "select id from club_ownership_handovers where from_profile = '$SOLE3'")
staff "$D" "$OWN" owner   # the club gains another owner meanwhile
R=$(as "$ADM" "select admin_resolve_ownership_handover('$H3', 'new_owner', '$NEWO', 'verified by phone call')")
ok "S12 a club that gained an owner meanwhile: closed as owner_present, nobody else assigned" \
   "$(has "$R" owner_present && [ "$(role "$D" "$NEWO")" = none ] && [ "$(role "$D" "$OWN")" = owner ] && [ "$(role "$D" "$SOLE3")" = none ] && echo yes)" "$R"
# two clubs, one only owner: two admins resolve the two hand-overs at the same moment; the last one releases the deletion
TWO=$(mk twoclubs1); E=$(club "Epsilon Courts" eps-del); F=$(club "Zeta Courts" zeta-del); staff "$E" "$TWO" owner; staff "$F" "$TWO" owner
as "$TWO" "select close_my_account('web')" >/dev/null
HE=$(db "select id from club_ownership_handovers where from_profile = '$TWO' and club_id = '$E'"); HF=$(db "select id from club_ownership_handovers where from_profile = '$TWO' and club_id = '$F'")
( $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$ADM', false)" -c "begin" \
    -c "select admin_resolve_ownership_handover('$HE', 'club_hidden', null, 'club closing for good')" -c "select pg_sleep(1.5)" -c "commit" > /tmp/sd_a.txt 2>&1 ) &
sleep 0.4
R=$(as "$ADM2" "select admin_resolve_ownership_handover('$HF', 'club_hidden', null, 'club closing for good')"); wait
ok "S15 two hand-overs of one person resolved at once by two admins: both resolved, and the deletion is released (never held for ever)" \
   "$( [ "$(db "select count(*) from club_ownership_handovers where from_profile = '$TWO' and status = 'club_hidden'")" = 2 ] && [ "$(dstat "$TWO")" != "held:ownership_handover" ] && echo yes)" "$(dstat "$TWO") / $R / $(tail -2 /tmp/sd_a.txt)"
R=$(as "$ADM" "select admin_resolve_ownership_handover('$HE', 'new_owner', '$NEWO', 'changed my mind now')")
R2=$(as "$ADM" "select admin_resolve_ownership_handover('$HE', 'club_hidden', null, 'club closing for good')")
ok "S16 a different decision on a resolved hand-over is refused (already_resolved); the same one answers it" "$(has "$R" already_resolved && has "$R2" '"replayed": true' && echo yes)" "$R / $R2"
R=$(as "$X" "select staff_leave_for_deletion('$A', '$OWN', 'x', true)"); R2=$(as "$X" "select staff_close_internal('$OWN', 'web')")
ok "S13 the internal steps are callable by no client" "$(has "$R" 'permission denied' && has "$R2" 'permission denied' && echo yes)" "$R / $R2"
R=$(db "select staff_leave_for_deletion('$A', '$OWN', 'test', false)")
ok "S14 a departure that would leave an active club without an owner is refused" "$(has "$R" would_leave_club_without_owner && [ "$(role "$A" "$OWN")" = owner ] && echo yes)" "$R"

echo "summary: $pass PASS, $fail FAIL"
[ $fail = 0 ] && echo "STAFF DELETION (0151): PASS" || { echo "STAFF DELETION (0151): FAIL"; exit 1; }
