#!/usr/bin/env bash
# Campaign C1 pass 2 (16 Dec): the functions pass 1 could only reach with "not_found" (they act on an object: a drawer,
# an invitation, a member, a weekly closure, a payment, a note, a proposal) called with REAL objects of Cedars, by
# every kind of caller, each call rolled back. Also: what club_staff_list RETURNS to each caller. LOCAL ONLY.
#   bash scripts/audit/desk_matrix_objects.sh <template_db>
set -u; SRC=$1; DB=${SRC}_o; P="sudo -u postgres psql -X -q -At"
$P -d postgres -c "drop database if exists $DB" -c "create database $DB template $SRC" >/dev/null
trap '$P -d postgres -c "drop database if exists $DB" >/dev/null 2>&1' EXIT
CED=c9000000-0000-4000-8000-0000000c0001; U(){ echo "c9000000-0000-4000-8000-00000000a00$1"; }
as(){ local who=$1; shift; if [ "$who" = anon ]; then echo "set local role anon;"; else echo "set local role authenticated; set local request.jwt.claim.sub = '$who';"; fi; }
commit_as(){ $P -d $DB -c "begin; $(as "$1") $2; commit;" 2>&1 | grep -v '^$' | tail -1; }
$P -d $DB -c "insert into auth.users (id, email) values ('$(U 7)', 'revoked@club090.test') on conflict do nothing" \
          -c "update profiles set name='Revoked Staff', rules_accepted_at=now(), age_confirmed_at=now(), age_confirmed_via='app' where id='$(U 7)'" \
          -c "insert into club_staff (club_id, profile_id, role) values ('$CED','$(U 7)','receptionist')" >/dev/null
BOOK=$($P -d $DB -c "select id from bookings where club_id='$CED' and status='confirmed' and start_at > now() + interval '1 day' order by start_at limit 1")
IFS='|' read -r CRT ST EN < <($P -d $DB -c "select court_id, start_at, end_at from bookings where id='$BOOK'")
# objects, each made by the person who would make it in the app
SESSION=$(commit_as $(U 3) "select open_cash_session(p_club => '$CED', p_float_cents => 0)" | grep -oE '[0-9a-f-]{36}' | head -1)
[ -z "$SESSION" ] && SESSION=$($P -d $DB -c "select id from cash_sessions where club_id='$CED' and opened_by='$(U 3)' and closed_at is null limit 1" 2>/dev/null)
commit_as $(U 1) "select create_club_invitation(p_club => '$CED', p_note => 'matrix', p_role => 'receptionist')" >/dev/null
INV=$($P -d $DB -c "select id from club_invitations where club_id='$CED' order by created_at desc limit 1")
NOTE=$(commit_as $(U 3) "select add_booking_note(p_body => 'matrix', p_booking => '$BOOK', p_request => gen_random_uuid())" | grep -oE '"?(id|note)"?[:=] ?[0-9]+' | grep -oE '[0-9]+$' | head -1)
[ -z "$NOTE" ] && NOTE=$($P -d $DB -c "select max(id) from booking_notes" 2>/dev/null)
SERIES_R=$(commit_as $(U 2) "select staff_block_series(p_club => '$CED', p_courts => array['$CRT']::uuid[], p_dry_run => false, p_start => '22:00', p_end => '23:00', p_from => current_date + 3, p_until => current_date + 40, p_isodow => 3, p_reason => 'matrix')")
SERIES=$($P -d $DB -c "select id from block_series where club_id='$CED' order by created_at desc limit 1" 2>/dev/null)
ENTRY=$($P -d $DB -c "select l.id from club_ledger l where l.club_id='$CED' and l.kind='payment' and not exists (select 1 from club_ledger v where v.voids_id=l.id) order by l.id desc limit 1")
PROP_R=$(commit_as $(U 3) "select propose_reschedule(p_booking => '$BOOK', p_court => '$CRT', p_start => '$ST'::timestamptz + interval '3 hour', p_end => '$EN'::timestamptz + interval '3 hour', p_expected_price => (select quote_move(p_booking => '$BOOK', p_court => '$CRT', p_start => '$ST'::timestamptz + interval '3 hour', p_end => '$EN'::timestamptz + interval '3 hour')->>'new')::numeric, p_request => gen_random_uuid(), p_seen_court => '$CRT', p_seen_start => '$ST', p_seen_end => '$EN', p_valid_minutes => 60)")
PROP=$(echo "$PROP_R" | grep -oE "[0-9a-f]{8}-[0-9a-f-]{27}" | head -1)
$P -d $DB -c "delete from club_staff where profile_id = '$(U 7)'" >/dev/null    # revoked after acting
echo "made: series=[$SERIES_R] proposal=[$PROP_R]"
echo "objects: session=$SESSION invitation=$INV note=$NOTE series=$SERIES entry=$ENTRY proposal=$PROP"
declare -A CALL=(
 [close_cash_session]="close_cash_session(p_counted_cents => 0, p_note => 'matrix', p_session => '$SESSION')"
 [revoke_club_invitation]="revoke_club_invitation(p_invitation => '$INV')"
 [confirm_club_invitation]="confirm_club_invitation(p_confirm => true, p_invitation => '$INV')"
 [club_set_role]="club_set_role(p_club => '$CED', p_role => 'manager', p_subject => '$(U 3)')"
 [club_remove_member]="club_remove_member(p_club => '$CED', p_subject => '$(U 3)')"
 [staff_end_block_series]="staff_end_block_series(p_from => current_date + 10, p_series => '$SERIES')"
 [void_reception_payment]="void_reception_payment(p_entry => ${ENTRY:-0}, p_reason => 'matrix', p_request => gen_random_uuid())"
 [desk_payment_states]="desk_payment_states(p_bookings => array['$BOOK']::uuid[])"
 [withdraw_booking_note]="withdraw_booking_note(p_note => ${NOTE:-0})"
 [withdraw_reschedule]="withdraw_reschedule(p_proposal => '${PROP:-00000000-0000-0000-0000-000000000000}')"
 [club_staff_list]="club_staff_list(p_club => '$CED')"
)
WHO="anon:anon player:$(U 6) other_club:$(U 4) revoked:$(U 7) receptionist:$(U 3) manager:$(U 2) owner:$(U 1) admin:$(U 5)"
for fn in $(printf '%s\n' "${!CALL[@]}" | sort); do
  line="$fn"
  for w in $WHO; do n=${w%%:*}; id=${w#*:}
    r=$($P -d $DB -c "begin; $(as "$id") select ${CALL[$fn]}; rollback;" 2>&1)
    e=$(echo "$r" | grep -m1 ERROR | sed 's/.*ERROR:  //' | cut -c1-40)
    if [ "$fn" = club_staff_list ] && [ -z "$e" ]; then e="rows=$(echo "$r" | grep -c '(')"; fi
    line="$line | $n: ${e:-ok}"
  done; echo "$line"
done
