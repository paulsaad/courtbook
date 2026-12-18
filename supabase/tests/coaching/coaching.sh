#!/usr/bin/env bash
# Draft stage s12 (0159 coaching + 0160 hardening, Main, 18 Dec) on a copy of club090 at s9 with s10 and s11 applied.
#   K1  apply: refused before the age check; one notice per administrator; not listed before approval
#   K2  changes requested -> the applicant is told; a stale resubmit is refused; resubmit; approve -> listed
#       independently at their town; the decision notice is an 'account' push
#   K3  an existing club-listed coach stays listed at the club and is not independent until approved
#   K4  personal weekly hours (no club), overlapping hours refused; offerings readable on the card by a player
#   K5  clients are the coach's only: another coach, a player and an administrator read none
#   K6  an individual lesson for a linked player: the player is told, sees it in my_lessons, sees only their own row
#   K7  group capacity 3: a 4th participant is refused by the server
#   K8  two overlapping lessons saved at the same moment from two sessions: exactly one is kept
#   K9  a stale edit is refused; a lesson in the past cannot be created
#   K10 a court booking held by the coach links; cancelling the booking unlinks, keeps the lesson and tells the coach
#   K11 payments: totals from the server; above the price refused; the player sees only their own payment
#   K12 the participant leaves: the coach is told; the player no longer reaches the lesson
#   K13 another coach can neither read nor change this coach's lessons
#   K14 a blocked coach is unlisted at once and cannot create lessons
#   K15 the participant's price is kept when the offering's price later changes (historical price)
#   K16 push: lesson notices are category 'lessons' with the fixed text; the payload carries the lesson id ('l')
#   K17 client functions after 0160: 315
# CONTROL=noexcl     the exclusion constraint on lessons is dropped        -> K8 must FAIL
# CONTROL=nocap      add_lesson_participant ignores the capacity           -> K7 must FAIL
# CONTROL=leaky      any signed-in account reads every client             -> K5 must FAIL
#   PSQL="sudo -u postgres psql" bash supabase/tests/coaching/coaching.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=coach_q; SRC=${SRC:-club090}
[ "$($PSQL -X -At -d $SRC -c "select shobj_description(oid, 'pg_database') from pg_database where datname = '$SRC'" 2>/dev/null)" = "club090 stage: s9 (0153 last)" ] \
  || { echo "needs $SRC at stage s9 (S9=1 bash supabase/tests/club090/build.sh)"; exit 2; }
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/0160_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/coach.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/coach.err; exit 2; }
done
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
. supabase/tests/lib/mutate.sh
[ "${CONTROL:-}" = noexcl ] && { db "alter table lessons drop constraint lessons_no_overlap" >/dev/null
  [ -z "$(db "select 1 from pg_constraint where conname = 'lessons_no_overlap'")" ] && mut_ok "lessons_no_overlap dropped"; }
[ "${CONTROL:-}" = nocap ] && mutate_fn $T 'add_lesson_participant(uuid,uuid,numeric)' "  if n >= l.capacity then raise exception 'lesson_full'; end if;" ""
[ "${CONTROL:-}" = leaky ] && { db "drop policy \"coach_clients: the coach only\" on coach_clients; create policy leaky on coach_clients for select to authenticated using (true)" >/dev/null
  [ -n "$(db "select 1 from pg_policy where polname = 'leaky'")" ] && mut_ok "coach_clients readable by every signed-in account"; }
mutation_required
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 \
       | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]*\^' | tail -1; }
pass=0; fail=0
ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
has() { echo "$1" | grep -q -- "$2"; }
jget() { echo "$1" | sed -n "s/.*\"$2\": *\"\{0,1\}\([^\",}]*\).*/\1/p"; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@coach.test', now()) returning id")
       db "update profiles set name = '$1', age_confirmed_at = now(), age_confirmed_via = 'web' where id = '$id'" >/dev/null; echo "$id"; }
ADM=$(mk admin1); ADM2=$(mk admin2); db "update profiles set roles = '{player,admin}' where id in ('$ADM', '$ADM2')" >/dev/null
TOWN=$(db "select id from towns where district_code = 'bsharri' and name_en = 'Tourza'")
DATA="{\"sports\":[\"tennis\",\"padel\"],\"levels\":[\"beginner\",\"intermediate\"],\"town_id\":\"$TOWN\",\"bio\":\"Coach in Tourza\",\"whatsapp\":\"+961 3 111 222\",\"price_usd\":30,\"declaration\":true}"
inmonth() { date -u -d "+$1 days" +%Y-%m-%dT10:00:00Z; }

# ---- K1
YOUNG=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), 'noage@coach.test', now()) returning id")
R0=$(as "$YOUNG" "select submit_coach_application(null, null, '$DATA'::jsonb)")
C1=$(mk coachA)
R=$(as "$C1" "select submit_coach_application(null, null, '$DATA'::jsonb)"); APP=$(jget "$R" id)
NA=$(db "select count(*) from notifications where kind = 'coach_application_submitted' and coach_application_id = '$APP'")
WANT=$(db "select count(*) from profiles where 'admin' = any (roles) and id <> '$C1' and not club_powers_barred(id)")   # the fixture's own administrator too
NSELF=$(db "select count(*) from notifications where profile_id = '$C1' and kind = 'coach_application_submitted'")
P1=$(mk player1)
DIR=$(as "$P1" "select count(*) from coaches_directory() where coach_id in (select id from coaches where profile_id = '$C1')")
ok "K1 refused before the age check; submitted; 1 notice per administrator, none to the applicant; not listed" \
   "$(has "$R0" age_not_confirmed && has "$R" '"status": "submitted"' && [ "$NA/$NSELF/$DIR" = "$WANT/0/0" ] && [ "$WANT" -ge 2 ] && echo yes)" "$R0 | $R | $NA/$NSELF/$DIR"

# ---- K2
REV=$(db "select revision from coach_applications where id = '$APP'")
as "$ADM" "select admin_decide_coach_application('$APP', 'request_changes', 'Add your qualifications to the bio', $REV)" >/dev/null
TOLD=$(db "select count(*) from notifications where profile_id = '$C1' and kind = 'coach_application' and coach_application_id = '$APP'")
STALE=$(as "$C1" "select submit_coach_application('$APP', $REV, '$DATA'::jsonb)")
R2=$(as "$C1" "select submit_coach_application('$APP', $((REV+1)), '$DATA'::jsonb)")
REV2=$(db "select revision from coach_applications where id = '$APP'")
APPR=$(as "$ADM" "select admin_decide_coach_application('$APP', 'approve', '', $REV2)")
DIR2=$(as "$P1" "select town || '|' || coalesce(club_id::text, 'independent') from coaches_directory() where coach_id = (select id from coaches where profile_id = '$C1')")
CAT=$(db "select push_category(kind) || '|' || push_text(kind) from notifications where profile_id = '$C1' and kind = 'coach_application' order by created_at desc limit 1")
ok "K2 changes requested (applicant told); stale resubmit refused; resubmit; approve; listed independently at Tourza; account push" \
   "$( [ "$TOLD" = 1 ] && has "$STALE" stale_revision && has "$R2" submitted && has "$APPR" approved && [ "$DIR2" = "Tourza|independent" ] && [ "$CAT" = "account|You have an account update." ] && echo yes)" "$TOLD | $STALE | $R2 | $APPR | $DIR2 | $CAT"
CA=$(db "select id from coaches where profile_id = '$C1'")

# ---- K3: an existing coach listed at a fixture club
C3=$(mk coachOld); CLUB=$(db "select id from clubs where id::text like 'c9000000-%' and active order by id limit 1")
C3ID=$(db "insert into coaches (profile_id, sports, levels, price_usd) values ('$C3', '{tennis}', '{beginner}', 20) returning id")
db "insert into coach_clubs (coach_id, club_id, status, requested_at, decided_at) values ('$C3ID', '$CLUB', 'approved', now(), now())" >/dev/null
K3=$(as "$P1" "select string_agg(coalesce(club_id::text, 'independent'), ',') from coaches_directory() where coach_id = '$C3ID'")
ok "K3 an existing club-listed coach stays listed at the club only (not independent without an approved application)" \
   "$( [ "$K3" = "$CLUB" ] && echo yes)" "$K3 (club $CLUB)"

# ---- K4
H=$(as "$C1" "select set_coach_hours('[{\"weekday\":1,\"start\":\"09:00\",\"end\":\"12:00\"},{\"weekday\":3,\"start\":\"16:00\",\"end\":\"20:00\"}]'::jsonb)")
HO=$(as "$C1" "select set_coach_hours('[{\"weekday\":1,\"start\":\"09:00\",\"end\":\"12:00\"},{\"weekday\":1,\"start\":\"11:00\",\"end\":\"13:00\"}]'::jsonb)")
HN=$(db "select count(*) from availability_rules where coach_id = '$CA' and club_id is null")
O1=$(as "$C1" "select save_coach_offering(null, 'individual', 'tennis', 60, 30, 5)"); O2=$(as "$C1" "select save_coach_offering(null, 'group', 'padel', 90, 15, 4)")
SEEN=$(as "$P1" "select count(*) || '/' || (select count(*) from availability_rules where coach_id = '$CA') from coach_offerings where coach_id = '$CA'")
CAP1=$(db "select capacity from coach_offerings where id = '$O1'")
ok "K4 personal hours (2, no club; overlap refused, previous kept); offerings (individual forced to capacity 1) readable on the card" \
   "$( [ "$H" = 2 ] && has "$HO" hours_overlap && [ "$HN" = 2 ] && [ "$SEEN" = "2/2" ] && [ "$CAP1" = 1 ] && echo yes)" "$H | $HO | $HN | $SEEN | $CAP1"

# ---- clients
P2=$(mk player2); P3=$(mk player3); P4=$(mk player4)
CL1=$(as "$C1" "select save_coach_client(null, 'Rami K', '+961 3 999 000', 'left-handed, knee care')")
CL2=$(as "$C1" "select save_coach_client(null, 'Lina', null, null)"); CL3=$(as "$C1" "select save_coach_client(null, 'Omar', null, null)"); CL4=$(as "$C1" "select save_coach_client(null, 'Maya', null, null)")
link() { local code; code=$(as "$C1" "select coach_client_link_code('$1')"); as "$2" "select accept_coach_client_link('$code')" >/dev/null; }
link "$CL1" "$P1"; link "$CL2" "$P2"; link "$CL3" "$P3"; link "$CL4" "$P4"

# ---- K5
C2=$(mk coachB); D2=$(echo "$DATA" | sed 's/Coach in Tourza/Other coach/'); R=$(as "$C2" "select submit_coach_application(null, null, '$D2'::jsonb)"); A2=$(jget "$R" id)
as "$ADM2" "select admin_decide_coach_application('$A2', 'approve', '', $(db "select revision from coach_applications where id = '$A2'"))" >/dev/null
K5=$(as "$C2" "select count(*) from coach_clients")/$(as "$P1" "select count(*) from coach_clients")/$(as "$ADM" "select count(*) from coach_clients")/$(as "$C1" "select count(*) from coach_clients")
ADML=$(as "$ADM" "select count(*) from admin_coach_applications(null)")/$(as "$P1" "select count(*) from admin_coach_applications(null)")
ok "K5b the review queue: administrators only" "$( [ "${ADML%%/*}" -ge 2 ] && has "${ADML#*/}" forbidden && echo yes)" "$ADML"
ok "K5 clients: another coach 0, a (linked) player 0, an administrator 0; the coach 4" "$( [ "$K5" = "0/0/0/4" ] && echo yes)" "$K5"

# ---- K6
S1=$(inmonth 3)
L1=$(as "$C1" "select create_lesson('individual', 'tennis', '$S1', 60, 1, null, 'Tourza public court', null, array['$CL1']::uuid[], 30)")
N6=$(db "select count(*) from notifications where profile_id = '$P1' and kind = 'lesson_update' and lesson_id = '$L1'")
ML=$(as "$P1" "select count(*) || '|' || min(coach_name) || '|' || min(price_usd) from my_lessons() where lesson_id = '$L1'")
NOTE=$(as "$P1" "select count(*) from coach_clients where notes is not null")
ok "K6 individual lesson: the player is told (1), sees it with coach and price, never the coach's notes" \
   "$( [ "$N6" = 1 ] && [ "$ML" = "1|coachA|30.00" ] && [ "$NOTE" = 0 ] && echo yes)" "$N6 | $ML | $NOTE"

# ---- K7
S2=$(inmonth 4)
L2=$(as "$C1" "select create_lesson('group', 'padel', '$S2', 90, 3, '$CLUB', null, null, array['$CL1','$CL2','$CL3']::uuid[], 15)")
F4=$(as "$C1" "select add_lesson_participant('$L2', '$CL4', 15)")
N7=$(db "select count(*) from lesson_participants where lesson_id = '$L2' and status = 'in'")
ok "K7 group lesson of 3: the 4th is refused by the server; 3 inside" "$(has "$F4" lesson_full && [ "$N7" = 3 ] && echo yes)" "$F4 | $N7"
P2SEES=$(as "$P2" "select count(*) from lesson_participants where lesson_id = '$L2'")

# ---- K8: two sessions at the same moment (the first holds its transaction open)
S3=$(inmonth 5); S3b=$(date -u -d "+5 days" +%Y-%m-%dT10:30:00Z)
q2() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$C1', false)" -c "$1" 2>&1 | grep -E 'ERROR|^[0-9a-f-]{36}$' | tail -1; }
( q2 "begin; select create_lesson('individual', 'tennis', '$S3', 60, 1, null, 'A', null, null, 30); select pg_sleep(2); commit;" > /tmp/k8a ) &
sleep 0.5
q2 "select create_lesson('individual', 'tennis', '$S3b', 60, 1, null, 'B', null, null, 30)" > /tmp/k8b; wait
K8=$(db "select count(*) from lessons where coach_id = '$CA' and status <> 'cancelled' and during && tstzrange('$S3', '$S3'::timestamptz + interval '90 minutes')")
ok "K8 two overlapping saves at the same moment: exactly one kept, the other refused 'lesson_overlap'" \
   "$( [ "$K8" = 1 ] && grep -q lesson_overlap /tmp/k8b && echo yes)" "$K8 | $(cat /tmp/k8a) | $(cat /tmp/k8b)"

# ---- K9
RV=$(db "select rev from lessons where id = '$L1'")
U1=$(as "$C1" "select update_lesson('$L1', $RV, '$S1', 90, 1, null, 'Tourza public court', null, null)")
U2=$(as "$C1" "select update_lesson('$L1', $RV, '$S1', 45, 1, null, 'Tourza public court', null, null)")
PAST=$(as "$C1" "select create_lesson('individual', 'tennis', now() - interval '1 hour', 60, 1, null, null, null, null, 30)")
ok "K9 an edit from a stale screen is refused; a lesson in the past cannot be created" \
   "$( [ "$U1" = $((RV+1)) ] && has "$U2" stale_lesson && has "$PAST" lesson_in_past && echo yes)" "$U1 | $U2 | $PAST"

# ---- K10
S4=$(inmonth 6); COURT=$(db "select id from courts where club_id = '$CLUB' and active order by id limit 1")
BK=$(db "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source) values ('$CLUB', '$COURT', '$C1', '$S4', '$S4'::timestamptz + interval '2 hours', 'confirmed', 'app') returning id")
BAD=$(as "$C1" "select create_lesson('individual', 'tennis', '$S4'::timestamptz + interval '90 minutes', 60, 1, '$CLUB', null, '$BK', array['$CL2']::uuid[], 30)")
L4=$(as "$C1" "select create_lesson('individual', 'tennis', '$S4', 60, 1, '$CLUB', null, '$BK', array['$CL2']::uuid[], 30)")
db "update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club' where id = '$BK'" >/dev/null
K10="$(db "select status || '|' || coalesce(booking_id::text, 'unlinked') from lessons where id = '$L4'")|$(db "select count(*) from notifications where profile_id = '$C1' and lesson_id = '$L4' and kind = 'lesson_booking_unlinked'")"
ok "K10 a lesson outside its booking is refused; inside links; the club cancels the booking: lesson kept, unlinked, coach told" \
   "$(has "$BAD" lesson_booking_invalid && [ "$K10" = "scheduled|unlinked|1" ] && echo yes)" "$BAD | $K10"

# ---- K11
PP1=$(db "select id from lesson_participants where lesson_id = '$L2' and client_id = '$CL1'"); PP2=$(db "select id from lesson_participants where lesson_id = '$L2' and client_id = '$CL2'")
as "$C1" "select set_lesson_payment('$PP1', 15, 'cash')" >/dev/null; as "$C1" "select set_lesson_payment('$PP2', 10, 'transfer')" >/dev/null
OVER=$(as "$C1" "select set_lesson_payment('$PP2', 20, 'cash')")
FROM=$(date -u +%Y-%m-%d); TO=$(date -u -d "+40 days" +%Y-%m-%d)
REVN=$(as "$C1" "select earned_usd || '|' || paid_usd || '|' || unpaid_usd || '|' || unpaid_count from coach_revenue('$FROM', '$TO')")
MINE=$(as "$P2" "select string_agg(price_usd || '/' || paid_usd, ',') from my_lessons() where lesson_id = '$L2'")
OTHERS=$(as "$P2" "select count(*) from lesson_participants where lesson_id = '$L2'")
# expected: L1 30 (unpaid) + L2 3x15 (15 paid, 10 paid) + L4 30 + the K8 lesson (no participants) = 105 earned, 25 paid
ok "K11 server totals (earned 105, paid 25, unpaid 80 over 4 participants); above the price refused; the player sees only their own payment" \
   "$( [ "$REVN" = "105.00|25.00|80.00|4" ] && has "$OVER" paid_above_price && [ "$MINE" = "15.00/10.00" ] && [ "$OTHERS" = 1 ] && echo yes)" "$REVN | $OVER | $MINE | $OTHERS"

# ---- K12
LV=$(as "$P3" "select leave_lesson('$L2')")
K12=$(db "select count(*) from notifications where profile_id = '$C1' and kind = 'lesson_left' and lesson_id = '$L2'")/$(as "$P3" "select count(*) from lessons where id = '$L2'")/$(as "$P3" "select count(*) from my_lessons() where lesson_id = '$L2'")
ok "K12 a participant leaves: the coach is told; the player no longer reaches the lesson" "$( [ "$K12" = "1/0/0" ] && echo yes)" "$LV | $K12"

# ---- K13
K13=$(as "$C2" "select count(*) from lessons where coach_id = '$CA'")/$(as "$C2" "select count(*) from lesson_participants")
CH=$(as "$C2" "select cancel_lesson('$L1', $(db "select rev from lessons where id = '$L1'"), 'x')"); PAY=$(as "$C2" "select set_lesson_payment('$PP1', 0, null)")
ok "K13 another coach reads none of these lessons or participants and can change none" \
   "$( [ "$K13" = "0/0" ] && has "$CH" not_found && has "$PAY" not_found && echo yes)" "$K13 | $CH | $PAY"

# ---- K14
as "$ADM" "select admin_block_coach('$C2', 'test block')" >/dev/null
B1=$(as "$P1" "select count(*) from coaches_directory() where coach_id = (select id from coaches where profile_id = '$C2')")
B2=$(as "$C2" "select create_lesson('individual', 'tennis', '$(inmonth 8)', 60, 1, null, null, null, null, 30)")
ok "K14 a blocked coach is unlisted at once and cannot create lessons" "$( [ "$B1" = 0 ] && has "$B2" not_a_coach && echo yes)" "$B1 | $B2"

# ---- K15
as "$C1" "select save_coach_offering('$O2', 'group', 'padel', 90, 25, 4)" >/dev/null
K15=$(db "select string_agg(distinct price_usd::text, ',') from lesson_participants where lesson_id = '$L2'")
ok "K15 the offering's later price (25) leaves the participants' price (15) unchanged" "$( [ "$K15" = "15.00" ] && echo yes)" "$K15"

# ---- K16
db "update app_settings set value = 'on' where key = 'push_delivery'" >/dev/null
I=$(db "select gen_random_uuid()"); S=$(db "select gen_random_uuid()")
$PSQL -X -At -q -d $T -c "set role authenticated; set request.jwt.claim.sub = '$P1'; set request.jwt.claims = '{\"sub\":\"$P1\",\"role\":\"authenticated\",\"session_id\":\"$S\"}'" \
  -c "select register_push_device('$I', 'ExponentPushToken[coach-k16]', 'android', '0.9.0 (4)', false, null)" >/dev/null 2>&1
db "update push_devices set owner_since = now() - interval '1 hour', token_proven = true where installation = '$I'" >/dev/null
db "select push_prepare(500)" >/dev/null
PAY16=$(db "set role push_sender; select string_agg(body || '|' || (data->>'k') || '|' || coalesce(data->>'l', '-'), E'\n') from claim_push_work(100) where data->>'k' like 'lesson%'")
ok "K16 a lesson alert: 'You have a lesson update.', the lesson's id in 'l', nothing else from the notice" \
   "$(echo "$PAY16" | grep -qx "You have a lesson update.|lesson_update|$L1" && ! echo "$PAY16" | grep -qi "tourza\|coachA" && echo yes)" "$PAY16"

# ---- K17
N=$(db "select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f','p') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))")
ok "K17 client-callable functions after 0160: 315 (288 + 27)" "$( [ "$N" = 315 ] && echo yes)" "$N"

echo "summary: $pass PASS, $fail FAIL"
[ $fail = 0 ] && echo "COACHING (0159): PASS" || echo "COACHING (0159): FAIL"
exit $fail
