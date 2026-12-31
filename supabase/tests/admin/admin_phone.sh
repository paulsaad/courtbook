#!/usr/bin/env bash
# DEVELOPMENT (dev/097-admin-phone, Main 21 Dec): admin access to players' account phone numbers (0164, stage s14) on a
# copy of club090 at s9 with 0154..0165. Local only. Paul (21 Dec): restricted to legitimate operational needs, logged.
#   A1  table reads: a signed-in admin sees only their own profile row (no other phone); a player likewise
#   A2  table writes: an admin cannot change another account's name or phone; everyone can still change their own
#   A3  the deletion board (admin_account_deletions) shows the phone masked to its last 3 digits; same shape
#   A4  admin_player_contact for an unfinished account deletion returns the number and records who, whom, purpose, reason
#   A5  a purpose with no real case is refused (contact_no_case): no deletion, no open report, no recent booking
#   A6  real cases: an open report about the player, a report by the player, a booking in the last 90 days
#   A7  refusals: short or missing reason, unknown purpose, own account, a non-admin, anonymous, an unknown account
#   A8  every refusal writes no record and returns no number; the record is unreadable through the API
#   A9  the stage's strict list: 332 client functions, admin_player_contact among them; mask_phone and the log closed
#   Bypass checks (Paul 22 Dec: no bypass through direct API or database access with application admin credentials):
#   A10 the access record cannot be read, written, changed, deleted or emptied by a signed-in admin
#   A11 profiles through the table as an admin: no insert, no delete, no read or change of another account
#   A12 with admin club changes ALLOWED: an admin cannot make themselves a club member (add_club_staff, or confirming
#       their own invitation), so stays a non-member whose reads of club contact phones are masked and recorded
#   A13 the functions that can return a phone to a signed-in account are exactly the reviewed nine (a new one fails here)
# CONTROL=nolog    admin_player_contact does not record              -> A4 and A8 must FAIL
# CONTROL=nocase   admin_player_contact accepts any purpose's case   -> A5 and A6 must FAIL
# CONTROL=selfstaff add_club_staff accepts the admin's own e-mail           -> A12 must FAIL
# CONTROL=policy   the admin branch is put back on the profiles policies -> A1 and A2 must FAIL (A7 follows: A2's write lands)
#   PSQL="psql" bash supabase/tests/admin/admin_phone.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=admin_phone; SRC=${SRC:-club090}
[ "$($PSQL -X -At -d $SRC -c "select shobj_description(oid, 'pg_database') from pg_database where datname = '$SRC'" 2>/dev/null)" = "club090 stage: s9 (0153 last)" ] \
  || { echo "needs $SRC at stage s9 (S9=1 bash supabase/tests/club090/build.sh)"; exit 2; }
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -c "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null || exit 2
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-5]_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/aphone.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/aphone.err; exit 2; }
done
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
. supabase/tests/lib/mutate.sh
[ "${CONTROL:-}" = nolog ] && mutate_fn $T 'admin_player_contact(uuid,text,text)' \
  "  insert into admin_support_access (admin_id, action, subject_id, purpose, reason)
  values (auth.uid(), 'admin_player_contact', p_profile, p_purpose, why);" "  null;"
[ "${CONTROL:-}" = nocase ] && mutate_fn $T 'admin_player_contact(uuid,text,text)' \
  "  if not has_case then raise exception 'contact_no_case'; end if;" "  null;"
[ "${CONTROL:-}" = policy ] && { db "drop policy \"profiles: read own\" on profiles; create policy \"profiles: read own\" on profiles for select using (id = auth.uid() or is_admin());
  drop policy \"profiles: update own\" on profiles; create policy \"profiles: update own\" on profiles for update using (id = auth.uid() or is_admin())" >/dev/null
  [ "$(db "select count(*) from pg_policy where polrelid = 'profiles'::regclass and pg_get_expr(polqual, polrelid) like '%is_admin()%'")" = 2 ] && mut_ok "admin branch restored"; }
[ "${CONTROL:-}" = selfstaff ] && mutate_fn $T 'add_club_staff(uuid,text)' \
  "  if v_id = auth.uid() then raise exception 'self_assignment'; end if;" "  null;"
mutation_required
as() { $PSQL -X -At -q -d $T -c "set role ${3:-authenticated}" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 \
       | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]*\^' | tail -1; }
pass=0; fail=0
ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
has() { echo "$1" | grep -q -- "$2"; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@phone.test', now()) returning id")
       db "update profiles set name = '$1', phone = '$2' where id = '$id'" >/dev/null; echo "$id"; }
logs() { db "select count(*) from admin_support_access where action = 'admin_player_contact'"; }
contact() { as "$1" "select coalesce(name, '-') || '|' || coalesce(phone, '-') from admin_player_contact('$2', '$3', $4)"; }

AD=$(mk admin1 '+96170111111'); db "update profiles set roles = array_append(roles, 'admin') where id = '$AD'" >/dev/null
P1=$(mk deleting '+96171222333'); P2=$(mk plain '+96176444555'); P3=$(mk reported '+96103666777'); P4=$(mk reporter '+96181888999')
PB=$(db "select player_id from bookings where player_id is not null and start_at > now() - interval '60 days' and status = 'confirmed' limit 1")
db "update profiles set phone = '+96170123456' where id = '$PB'" >/dev/null
db "insert into account_deletions (subject_id, requested_via, status, held_reason) values ('$P1', 'app', 'held', 'coach_has_bookings') returning status" | grep -qx held || { echo 'fixture: deletion not inserted'; exit 2; }
db "insert into reports (reporter_id, target_kind, target_key, profile_id, reason) values ('$P4', 'player', '$P3', '$P3', 'abuse')" >/dev/null

# ---- A1
SEEA=$(as "$AD" "select count(*) || '|' || count(*) filter (where id = '$AD') from profiles")
SEEP=$(as "$P2" "select count(*) || '|' || count(*) filter (where id = '$P2') from profiles")
OTHER=$(as "$AD" "select coalesce(string_agg(phone, ','), 'none') from profiles where id in ('$P1', '$P2', '$PB')")
ok "A1 an admin's table read returns only their own row (no other phone); a player's likewise" \
   "$( [ "$SEEA" = "1|1" ] && [ "$SEEP" = "1|1" ] && [ "$OTHER" = none ] && echo yes)" "$SEEA | $SEEP | $OTHER"

# ---- A2
as "$AD" "update profiles set phone = '+96170000000', name = 'changed' where id = '$P2'" >/dev/null
OWN=$(as "$P2" "update profiles set phone = '+96176444556' where id = '$P2' returning phone")
OWNA=$(as "$AD" "update profiles set name = 'admin1b' where id = '$AD' returning name")
NOW=$(db "select name || '|' || phone from profiles where id = '$P2'")
ok "A2 an admin cannot change another account through the table; own changes still work" \
   "$( [ "$NOW" = "plain|+96176444556" ] && [ "$OWN" = "+96176444556" ] && [ "$OWNA" = admin1b ] && echo yes)" "$NOW | $OWN | $OWNA"

# ---- A3
BOARD=$(as "$AD" "select name || '|' || phone from admin_account_deletions() where subject_id = '$P1'")
SHAPE=$(db "select pg_get_function_result('admin_account_deletions'::regproc) like '%name text, phone text, upcoming_bookings integer%'")
ok "A3 the deletion board shows the phone masked to its last 3 digits; the shape is unchanged" \
   "$( [ "$BOARD" = "deleting|•••333" ] && [ "$SHAPE" = t ] && echo yes)" "$BOARD | $SHAPE"

# ---- A4
L0=$(logs); R=$(contact "$AD" "$P1" account_deletion "'Held account: call about the coach bookings'")
REC=$(db "select (admin_id = '$AD')::text || '|' || subject_id || '|' || purpose || '|' || reason from admin_support_access where action = 'admin_player_contact' order by id desc limit 1")
ok "A4 an unfinished account deletion: the number is returned and the read recorded (who, whom, purpose, reason)" \
   "$( [ "$R" = "deleting|+96171222333" ] && [ "$(logs)" = $((L0+1)) ] && [ "$REC" = "true|$P1|account_deletion|Held account: call about the coach bookings" ] && echo yes)" "$R | $L0 -> $(logs) | $REC"

# ---- A5
L0=$(logs)
N1=$(contact "$AD" "$P2" account_deletion "'No deletion exists for this one'"); N2=$(contact "$AD" "$P2" report "'No report exists for this one'")
N3=$(contact "$AD" "$P2" booking_dispute "'No booking exists for this one'")
db "update account_deletions set status = 'data_removed' where subject_id = '$P1'" >/dev/null
N4=$(contact "$AD" "$P1" account_deletion "'Finished deletion, nothing to call about'")
ok "A5 no real case refused (contact_no_case): no deletion, no open report, no recent booking, a finished deletion" \
   "$(has "$N1" contact_no_case && has "$N2" contact_no_case && has "$N3" contact_no_case && has "$N4" contact_no_case && [ "$(logs)" = "$L0" ] && echo yes)" "$N1 | $N2 | $N3 | $N4 | $L0 -> $(logs)"

# ---- A6
G1=$(contact "$AD" "$P3" report "'Open abuse report about this player'"); G2=$(contact "$AD" "$P4" report "'Follow-up with the person who reported'")
G3=$(contact "$AD" "$PB" booking_dispute "'Club disputes a recent booking payment'")
db "update reports set status = 'dismissed', closed_at = now() where target_key = '$P3'" >/dev/null
G4=$(contact "$AD" "$P3" report "'Report already closed, no case now'")
ok "A6 real cases: open report about, report by, a recent booking; a closed report no longer counts" \
   "$( [ "$G1" = "reported|+96103666777" ] && [ "$G2" = "reporter|+96181888999" ] && echo "$G3" | grep -q '|+96170123456$' && has "$G4" contact_no_case && echo yes)" "$G1 | $G2 | $G3 | $G4"

# ---- A7 and A8
L0=$(logs)
X1=$(contact "$AD" "$P2" safety "'short'"); X2=$(contact "$AD" "$P2" safety null); X3=$(contact "$AD" "$P2" curiosity "'Just want to see the number'")
X4=$(contact "$AD" "$AD" account_support "'My own number, through the tool'"); X5=$(contact "$P4" "$P2" safety "'A player trying the admin tool'")
X6=$(as "$P2" "select phone from admin_player_contact('$P3', 'safety', 'Anonymous caller trying it')" anon)
X7=$(contact "$AD" "$(cat /proc/sys/kernel/random/uuid)" safety "'An account that does not exist'")
X8=$(contact "$AD" "$P2" safety "'$(printf 'x%.0s' $(seq 1 301))'")
S1=$(contact "$AD" "$P2" safety "'Threat reported by phone to the club, verifying'")
READLOG=$(as "$AD" "select count(*) from admin_support_access"); MASK=$(as "$AD" "select mask_phone('123456')")
ok "A7 refusals: reason too short, missing or too long, unknown purpose, own account, a non-admin, anonymous, unknown account; safety with a reason allowed" \
   "$(has "$X1" contact_reason_required && has "$X2" contact_reason_required && has "$X8" contact_reason_required && has "$X3" contact_purpose_invalid && has "$X4" forbidden \
      && has "$X5" forbidden && has "$X6" 'permission denied' && has "$X7" contact_no_account && [ "$S1" = "plain|+96176444556" ] && echo yes)" \
   "$X1 | $X2 | $X8 | $X3 | $X4 | $X5 | $X6 | $X7 | $S1"
ok "A8 refusals record nothing (only the one allowed read); the record and the mask are closed to signed-in accounts" \
   "$( [ "$(logs)" = $((L0+1)) ] && has "$READLOG" 'permission denied' && has "$MASK" 'permission denied' && echo yes)" "$L0 -> $(logs) | $READLOG | $MASK"

# ---- A9
CLIENT=$(db "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind in ('f','p')
  and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))")
GR=$(db "select has_function_privilege('authenticated', 'admin_player_contact(uuid,text,text)', 'execute') || '|' || has_function_privilege('anon', 'admin_player_contact(uuid,text,text)', 'execute')")
ok "A9 the stage's strict list: 332 client functions; admin_player_contact for signed-in accounts only" \
   "$( [ "$CLIENT" = 332 ] && [ "$GR" = "true|false" ] && echo yes)" "$CLIENT | $GR"

# ---- A10
W1=$(as "$AD" "select count(*) from admin_support_access"); W2=$(as "$AD" "insert into admin_support_access (admin_id, action) values ('$AD', 'desk_bookings')")
W3=$(as "$AD" "update admin_support_access set reason = 'x'"); W4=$(as "$AD" "delete from admin_support_access"); W5=$(as "$AD" "truncate admin_support_access")
ok "A10 the access record: read, insert, update, delete and truncate all refused to a signed-in admin" \
   "$(for w in "$W1" "$W2" "$W3" "$W4" "$W5"; do has "$w" 'permission denied' || echo no; done | grep -q no || echo yes)" "$W1 | $W2 | $W3 | $W4 | $W5"

# ---- A11
I1=$(as "$AD" "insert into profiles (id, name) values (gen_random_uuid(), 'x')"); I2=$(as "$AD" "delete from profiles where id = '$P3' returning id")
I3=$(as "$AD" "select count(*) from profiles where phone is not null and id <> '$AD'"); STILL=$(db "select count(*) from profiles where id = '$P3'")
ok "A11 profiles as an admin: insert refused, delete removes nothing, no other account's phone readable" \
   "$( { has "$I1" 'permission denied' || has "$I1" 'row-level security'; } && { [ -z "$I2" ] || has "$I2" 'permission denied'; } && [ "$I3" = 0 ] && [ "$STILL" = 1 ] && echo yes)" "$I1 | $I2 | $I3 | $STILL"

# ---- A12
db "update app_settings set value = 'allowed' where key = 'club090.admin_club_changes'" >/dev/null
CL=$(db "select c.id from clubs c where exists (select 1 from club_staff s where s.club_id = c.id) order by c.id limit 1")
ADMAIL=$(db "select email from auth.users where id = '$AD'")
SA=$(as "$AD" "select add_club_staff('$CL', '$ADMAIL')")
TOK=$(as "$AD" "select create_club_invitation('$CL', 'receptionist', 'self')"); as "$AD" "select accept_club_invitation('$TOK')" >/dev/null
INV=$(db "select id from club_invitations where accepted_by = '$AD' order by accepted_at desc limit 1")
SC=$(as "$AD" "select confirm_club_invitation('$INV', true)")
MEM=$(db "select count(*) from club_staff where profile_id = '$AD'")
LC0=$(db "select count(*) from admin_support_access where action = 'club_customers'")
CU=$(as "$AD" "select bool_and(phone is null or phone like '•••%') from club_customers('$CL', null, 20, 0)")
LC1=$(db "select count(*) from admin_support_access where action = 'club_customers'")
OTHER=$(mk staffother '+96170999888'); SB=$(as "$AD" "select add_club_staff('$CL', 'staffother@phone.test') is not null")
db "update app_settings set value = 'refused' where key = 'club090.admin_club_changes'" >/dev/null
ok "A12 admin club changes allowed: no self-made membership (add_club_staff, own invitation); still masked and recorded; adding someone else still works" \
   "$(has "$SA" self_assignment && has "$SC" self_assignment && [ "$MEM" = 0 ] && [ "$CU" = t ] && [ "$LC1" -gt "$LC0" ] && [ "$SB" = t ] && echo yes)" "$SA | $SC | members $MEM | masked $CU | records $LC0 -> $LC1 | other $SB"

# ---- A13
PH=$(db "select string_agg(p.proname, ',' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
  and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')) and pg_get_function_result(p.oid) ~* 'phone'")
ok "A13 the functions that return a phone column to a signed-in account are exactly the reviewed nine" \
   "$( [ "$PH" = "admin_account_deletions,admin_player_contact,club_booking_contacts,club_customers,club_find_bookings,club_money_day,club_recent_guests,desk_booking,desk_bookings" ] && echo yes)" "$PH"

echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
