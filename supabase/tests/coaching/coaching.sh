#!/usr/bin/env bash
# Draft stage s12 (0159 coaching, 0160 chat and lifecycle, 0161 hardening, Main, 18 Dec) on a copy of club090 at s9 with s10 and s11 applied.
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
#   K17 client functions after 0161: 326
#   K18-K31 review round (18 Dec): booking race, collected money kept, link codes, eligibility, optional contact,
#   blocked/suspended/closing lifecycle, retention, lesson chat, Lessons preference, e-mails, search, photos
# CONTROL=noexcl     the exclusion constraint on lessons is dropped        -> K8 must FAIL
# CONTROL=nocap      add_lesson_participant ignores the capacity           -> K7 must FAIL
# CONTROL=leaky      any signed-in account reads every client             -> K5 must FAIL
# CONTROL=nolock     create_lesson checks the booking without locking it  -> K18 must FAIL
# CONTROL=hidepaid   revenue counts payments of active rows only (old)    -> K19 must FAIL
# CONTROL=lessonfirst update_lesson locks the lesson before the booking     -> K18b must FAIL
# CONTROL=pgcrypto   the link code uses pgcrypto's digest() again (old 0159) -> K20 must FAIL (pgcrypto is in extensions)
#   PSQL="sudo -u postgres psql" bash supabase/tests/coaching/coaching.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=coach_q; SRC=${SRC:-club090}
[ "$($PSQL -X -At -d $SRC -c "select shobj_description(oid, 'pg_database') from pg_database where datname = '$SRC'" 2>/dev/null)" = "club090 stage: s9 (0153 last)" ] \
  || { echo "needs $SRC at stage s9 (S9=1 bash supabase/tests/club090/build.sh)"; exit 2; }
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
# As on Supabase (18 Dec): pgcrypto lives in schema extensions, which functions with search_path = public do not see.
# Locally it was in public, which hid 0159's digest()/gen_random_bytes() calls; every suite after this runs as staging does.
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -c "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null \
  || { echo "cannot move pgcrypto to schema extensions"; exit 2; }
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[01]_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/coach.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/coach.err; exit 2; }
done
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
. supabase/tests/lib/mutate.sh
[ "${CONTROL:-}" = noexcl ] && { db "alter table lessons drop constraint lessons_no_overlap" >/dev/null
  [ -z "$(db "select 1 from pg_constraint where conname = 'lessons_no_overlap'")" ] && mut_ok "lessons_no_overlap dropped"; }
[ "${CONTROL:-}" = nocap ] && mutate_fn $T 'add_lesson_participant(uuid,uuid,numeric)' "  if n >= l.capacity then raise exception 'lesson_full'; end if;" ""
[ "${CONTROL:-}" = leaky ] && { db "drop policy \"coach_clients: the coach only\" on coach_clients; create policy leaky on coach_clients for select to authenticated using (true)" >/dev/null
  [ -n "$(db "select 1 from pg_policy where polname = 'leaky'")" ] && mut_ok "coach_clients readable by every signed-in account"; }
[ "${CONTROL:-}" = nolock ] && mutate_fn $T 'create_lesson(text,text,timestamp with time zone,integer,integer,uuid,text,uuid,uuid[],numeric,text)' \
  "  if p_booking is not null then perform 1 from bookings where id = p_booking for share; end if;" ""
[ "${CONTROL:-}" = hidepaid ] && mutate_fn $T 'coach_revenue(date,date)' "coalesce(sum(paid_usd), 0)," "coalesce(sum(paid_usd) filter (where active), 0),"
[ "${CONTROL:-}" = pgcrypto ] && mutate_fn $T 'coach_client_link_code(uuid)' "encode(sha256(convert_to(code, 'UTF8')), 'hex')" "encode(digest(code, 'sha256'), 'hex')"
[ "${CONTROL:-}" = lessonfirst ] && mutate_fn $T 'update_lesson(uuid,integer,timestamp with time zone,integer,integer,uuid,text,uuid,text)' \
  "  perform 1 from bookings where id in (cur, p_booking) order by id for share;
  select * into l from lessons where id = p_lesson and coach_id = me for update;" "  select * into l from lessons where id = p_lesson and coach_id = me for update;
  perform 1 from bookings where id in (cur, p_booking) order by id for share;"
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
# 19 Dec: a court that is free then (the s9 fixture club has bookings of its own: the first court could be taken that day)
# 21 Dec: and not blocked then. The fixture's blocks are fixed dates (the template's build), so on some run dates every
# court of the club is blocked at +6 days 10:00 (K10 then failed slot_blocked, K11 after it): the first day from +6 on
# with a free, unblocked court is used.
for d in $(seq 6 30); do
  S4=$(inmonth $d); COURT=$(db "select c.id from courts c where c.club_id = '$CLUB' and c.active and not exists (select 1 from bookings b where b.court_id = c.id and b.status <> 'cancelled' and tstzrange(b.start_at, b.end_at) && tstzrange('$S4', '$S4'::timestamptz + interval '2 hours')) and not exists (select 1 from blocks k where k.court_id = c.id and k.period && tstzrange('$S4', '$S4'::timestamptz + interval '2 hours')) order by c.id limit 1")
  [ -n "$COURT" ] && break
done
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
ok "K17 client-callable functions after 0161: 326 (288 + 38)" "$( [ "$N" = 326 ] && echo yes)" "$N"


# ======================================================================== review round (18 Dec)
q2c() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 | grep -E 'ERROR|^[0-9a-f-]{36}$' | tail -1; }
# ---- K18: lesson linking vs the club cancelling the booking, both orders, at the same moment
S5=$(date -u -d "+9 days" +%Y-%m-%dT02:00:00Z)
BK2=$(db "set session_replication_role = replica; insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source) values ('$CLUB', '$COURT', '$C1', '$S5', '$S5'::timestamptz + interval '2 hours', 'confirmed', 'app') returning id")
( q2c "$C1" "begin; select create_lesson('individual', 'tennis', '$S5', 60, 1, '$CLUB', null, '$BK2', null, 30); select pg_sleep(2); commit;" > /tmp/k18a ) &
sleep 0.5; db "update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club' where id = '$BK2'" >/dev/null; wait
R18A=$(db "select status || '|' || coalesce(booking_id::text, 'unlinked') from lessons where id = '$(cat /tmp/k18a)'")
S6=$(date -u -d "+10 days" +%Y-%m-%dT02:00:00Z)
BK3=$(db "set session_replication_role = replica; insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source) values ('$CLUB', '$COURT', '$C1', '$S6', '$S6'::timestamptz + interval '2 hours', 'confirmed', 'app') returning id")
( $PSQL -X -q -d $T -c "begin; update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club' where id = '$BK3'; select pg_sleep(2); commit;" >/dev/null 2>&1 ) &
sleep 0.5; R18B=$(q2c "$C1" "select create_lesson('individual', 'tennis', '$S6', 60, 1, '$CLUB', null, '$BK3', null, 30)"); wait
ok "K18 linking and cancelling at the same moment: a lesson saved first is unlinked by the cancellation; a cancellation first refuses the link" \
   "$( [ "$R18A" = "scheduled|unlinked" ] && has "$R18B" lesson_booking_invalid && echo yes)" "$R18A | $R18B"

# ---- K18b: update_lesson takes the booking lock before the lesson's, as a cancellation does (no deadlock), both orders
S8=$(date -u -d "+16 days" +%Y-%m-%dT02:00:00Z); S9=$(date -u -d "+17 days" +%Y-%m-%dT02:00:00Z)
BK5=$(db "set session_replication_role = replica; insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source) values ('$CLUB', '$COURT', '$C1', '$S8', '$S8'::timestamptz + interval '2 hours', 'confirmed', 'app') returning id")
BK6=$(db "set session_replication_role = replica; insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source) values ('$CLUB', '$COURT', '$C1', '$S9', '$S9'::timestamptz + interval '2 hours', 'confirmed', 'app') returning id")
L18=$(as "$C1" "select create_lesson('individual', 'tennis', '$S8', 60, 1, '$CLUB', null, '$BK5', null, 30)")
L19=$(as "$C1" "select create_lesson('individual', 'tennis', '$S9', 60, 1, '$CLUB', null, '$BK6', null, 30)")
R18=$(db "select rev from lessons where id = '$L18'"); R19=$(db "select rev from lessons where id = '$L19'")
( q2c "$C1" "begin; select update_lesson('$L18', $R18, '$S8', 90, 1, '$CLUB', null, '$BK5', 'longer'); select pg_sleep(2); commit;" > /tmp/k18c ) &
sleep 0.5; C18=$($PSQL -X -At -q -d $T -c "update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club' where id = '$BK5'" 2>&1); wait
A18="$(db "select coalesce(booking_id::text, 'unlinked') || '|' || (upper(during) - lower(during)) from lessons where id = '$L18'")"
( $PSQL -X -q -d $T -c "begin; update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club' where id = '$BK6'; select pg_sleep(2); commit;" > /tmp/k18d 2>&1 ) &
sleep 0.5; U19=$(q2c "$C1" "select update_lesson('$L19', $R19, '$S9', 90, 1, '$CLUB', null, '$BK6', 'longer')"); wait
ORD=$(db "select position('for share' in prosrc) < position('for update' in prosrc) and position('for share' in prosrc) > 0 from pg_proc where oid = 'update_lesson(uuid,integer,timestamp with time zone,integer,integer,uuid,text,uuid,text)'::regprocedure")
ok "K18b update_lesson vs a cancellation, both orders: no deadlock; edit first -> saved then unlinked; cancellation first -> the edit is refused as stale; bookings are locked before the lesson" \
   "$( ! grep -qi deadlock /tmp/k18c /tmp/k18d && ! echo "$C18 $U19" | grep -qi deadlock && [ "$A18" = "unlinked|01:30:00" ] && has "$U19" stale_lesson && [ "$ORD" = t ] && echo yes)" "$A18 | $U19 | $ORD | $(cat /tmp/k18c /tmp/k18d | tr '\n' ' ')"

# ---- K19: money already collected stays counted after a cancellation and a removal
S7=$(inmonth 11)
L7=$(as "$C1" "select create_lesson('group', 'padel', '$S7', 60, 4, null, 'Court', null, array['$CL1','$CL2']::uuid[], 20)")
P71=$(db "select id from lesson_participants where lesson_id = '$L7' and client_id = '$CL1'"); P72=$(db "select id from lesson_participants where lesson_id = '$L7' and client_id = '$CL2'")
as "$C1" "select set_lesson_payment('$P71', 20, 'cash')" >/dev/null; as "$C1" "select set_lesson_payment('$P72', 5, 'cash')" >/dev/null
as "$C1" "select remove_lesson_participant('$L7', '$CL2')" >/dev/null
D7=$(date -u -d "+11 days" +%Y-%m-%d)
A19=$(as "$C1" "select earned_usd || '|' || paid_usd || '|' || collected_cancelled_usd from coach_revenue('$D7', '$D7')")
as "$C1" "select cancel_lesson('$L7', $(db "select rev from lessons where id = '$L7'"), 'rain')" >/dev/null
B19=$(as "$C1" "select earned_usd || '|' || paid_usd || '|' || collected_cancelled_usd from coach_revenue('$D7', '$D7')")
ok "K19 collected money is never hidden: after a removal 20 due, 25 collected (5 on the removed); after cancelling 0 due, 25 collected, all 25 on cancelled" \
   "$( [ "$A19" = "20.00|25.00|5.00" ] && [ "$B19" = "0|25.00|25.00" ] && echo yes)" "$A19 / $B19"

# ---- K20: link codes
CL9=$(as "$C1" "select save_coach_client(null, 'Code test', null, null)")
CODE=$(as "$C1" "select coach_client_link_code('$CL9')")
PLAIN=$(db "select count(*) from coach_clients where link_code = '$CODE'")
P9=$(mk player9b)
W=""; for i in 1 2 3 4 5; do W="$W$(as "$P9" "select accept_coach_client_link('WRONGCODE$i')" | grep -c link_invalid)"; done
RL=$(as "$P9" "select accept_coach_client_link('$CODE')")
db "delete from coach_link_attempts where profile_id = '$P9'" >/dev/null
db "update coach_clients set link_expires_at = now() - interval '1 minute' where id = '$CL9'" >/dev/null
EXP=$(as "$P9" "select accept_coach_client_link('$CODE')")
CODE2=$(as "$C1" "select coach_client_link_code('$CL9')"); OLD=$(as "$P9" "select accept_coach_client_link('$CODE')")
GOOD=$(as "$P9" "select accept_coach_client_link('${CODE2,,}')")
ok "K20 link codes: 10 characters, stored only hashed; 5 wrong codes then refused even with the right one; expired and replaced codes fail; lower case accepted" \
   "$( [ ${#CODE} = 10 ] && [ "$PLAIN" = 0 ] && [ "$W" = 11111 ] && has "$RL" link_rate_limited && has "$EXP" link_invalid && has "$OLD" link_invalid && has "$GOOD" coach && echo yes)" "${#CODE} $PLAIN $W | $RL | $EXP | $OLD | $GOOD"

# ---- K21, K22: eligibility and optional contact
NV=$(db "insert into auth.users (id, email) values (gen_random_uuid(), 'noverify@coach.test') returning id"); db "update profiles set name = 'noverify', age_confirmed_at = now(), age_confirmed_via = 'web' where id = '$NV'" >/dev/null
R21=$(as "$NV" "select submit_coach_application(null, null, '$DATA'::jsonb)")
C6=$(mk coachNoPhone); NOWA=$(echo "$DATA" | sed 's/"whatsapp":"+961 3 111 222",//')
R22=$(as "$C6" "select submit_coach_application(null, null, '$NOWA'::jsonb)")
BADWA=$(echo "$DATA" | sed 's/+961 3 111 222/call me/'); C6b=$(mk coachBadPhone); R22b=$(as "$C6b" "select submit_coach_application(null, null, '$BADWA'::jsonb)")
ok "K21/K22 an unverified e-mail is refused; WhatsApp is optional but, when given, must be a number" \
   "$(has "$R21" email_not_confirmed && has "$R22" submitted && has "$R22b" coach_whatsapp_invalid && echo yes)" "$R21 | $R22 | $R22b"

# ---- K23: blocking a coach cancels their future lessons and tells the participants; their writes stop
C7=$(mk coachBlocked); R=$(as "$C7" "select submit_coach_application(null, null, '$DATA'::jsonb)"); A7=$(jget "$R" id)
as "$ADM" "select admin_decide_coach_application('$A7', 'approve', '', $(db "select revision from coach_applications where id = '$A7'"))" >/dev/null
CB=$(as "$C7" "select save_coach_client(null, 'Linked', null, null)"); link2() { local code; code=$(as "$1" "select coach_client_link_code('$2')"); as "$3" "select accept_coach_client_link('$code')" >/dev/null; }
P10=$(mk player10); link2 "$C7" "$CB" "$P10"
L23=$(as "$C7" "select create_lesson('individual', 'tennis', '$(inmonth 12)', 60, 1, null, 'x', null, array['$CB']::uuid[], 25)")
as "$ADM" "select admin_block_coach('$C7', 'test')" >/dev/null
K23="$(db "select status from lessons where id = '$L23'")|$(db "select count(*) from notifications where profile_id = '$P10' and kind = 'lesson_cancelled' and lesson_id = '$L23'")"
W23=$(as "$C7" "select save_coach_offering(null, 'individual', 'tennis', 60, 30, 1)")/$(as "$C7" "select save_coach_client(null, 'x', null, null)")
ok "K23 a blocked coach: future lessons cancelled and the participant told; offerings and clients refused" \
   "$( [ "$K23" = "cancelled|1" ] && [ "$(echo "$W23" | grep -o not_a_coach | wc -l)" = 2 ] && echo yes)" "$K23 | $W23"

# ---- K24: a participant suspended leaves their future lessons; the coach is told
L24=$(as "$C1" "select create_lesson('individual', 'tennis', '$(inmonth 13)', 60, 1, null, 'x', null, array['$CL4']::uuid[], 25)")
db "insert into account_suspensions (profile_id, reason, suspended_by) values ('$P4', 'test', '$ADM')" >/dev/null
K24="$(db "select status from lesson_participants where lesson_id = '$L24'")|$(db "select count(*) from notifications where profile_id = '$C1' and kind = 'lesson_left' and lesson_id = '$L24'")"
ok "K24 a suspended participant leaves their future lessons; the coach is told" "$( [ "$K24" = "removed|1" ] && echo yes)" "$K24"

# ---- K25, K26: a coach closing their account, then deleted: lessons cancelled, money kept without names
C8=$(mk coachLeaving); R=$(as "$C8" "select submit_coach_application(null, null, '$DATA'::jsonb)"); A8=$(jget "$R" id)
as "$ADM" "select admin_decide_coach_application('$A8', 'approve', '', $(db "select revision from coach_applications where id = '$A8'"))" >/dev/null
P11=$(mk player11); C8C=$(as "$C8" "select save_coach_client(null, 'Lina K', '+961 3 1', 'note')"); link2 "$C8" "$C8C" "$P11"
LP=$(db "insert into lessons (coach_id, kind, sport, during, capacity, place_text) select id, 'individual', 'tennis', tstzrange(now() - interval '3 days', now() - interval '3 days' + interval '1 hour'), 1, 'past' from coaches where profile_id = '$C8' returning id")
db "insert into lesson_participants (lesson_id, client_id, price_usd, paid_usd, paid_method, paid_at) values ('$LP', '$C8C', 40, 40, 'cash', now())" >/dev/null
LF=$(as "$C8" "select create_lesson('individual', 'tennis', '$(inmonth 14)', 60, 1, null, 'x', null, array['$C8C']::uuid[], 40)")
db "insert into account_deletions (subject_id, requested_via, status) values ('$C8', 'web', 'requested')" >/dev/null
K25="$(db "select status from lessons where id = '$LF'")|$(db "select count(*) from notifications where profile_id = '$P11' and kind = 'lesson_cancelled' and lesson_id = '$LF'")"
ok "K25 a coach closing the account: future lessons cancelled, participants told" "$( [ "$K25" = "cancelled|1" ] && echo yes)" "$K25"
db "set session_replication_role = replica; delete from account_deletions where subject_id = '$C8'" >/dev/null
db "delete from auth.users where id = '$C8'" >/dev/null 2>&1
K26="$(db "select coalesce(coach_id::text, 'no coach') from lessons where id = '$LP'")|$(db "select coalesce(client_id::text, 'no name') || '/' || price_usd || '/' || paid_usd from lesson_participants where lesson_id = '$LP'")|$(db "select count(*) from coach_clients where id = '$C8C'")"
# a linked player deleted: the coach's record keeps the lessons as "Former client"
db "delete from auth.users where id = '$P2'" >/dev/null 2>&1
K26b=$(db "select name || '|' || coalesce(phone, '-') || '|' || coalesce(notes, '-') from coach_clients where id = '$CL2'")
ok "K26 a deleted coach: past lessons and amounts kept with no coach and no names; a deleted player becomes 'Former client' (no phone, no notes)" \
   "$( [ "$K26" = "no coach|no name/40.00/40.00|0" ] && [ "$K26b" = "Former client|-|-" ] && echo yes)" "$K26 | $K26b"

# ---- K27: lesson chat
S27=$(inmonth 15)
L27=$(as "$C1" "select create_lesson('group', 'padel', '$S27', 60, 4, null, 'x', null, array['$CL1','$CL3']::uuid[], 20)")
db "update profiles set rules_accepted_at = now() where id in ('$C1', '$P1', '$P3')" >/dev/null
M1=$(as "$C1" "select lesson_chat_send('$L27', 'Bring water, see you at 6')")
M2=$(as "$P1" "select lesson_chat_send('$L27', 'Thanks coach')")
M3=$(as "$C1" "select lesson_chat_send('$L27', 'Court 2 today')")
OUT=$(as "$P4" "select lesson_chat_send('$L27', 'hi')")
UN3=$(as "$P3" "select unread from my_lesson_chats() where lesson_id = '$L27'")
BELL=$(db "select count(*) || '/' || max(rev) from notifications where profile_id = '$P3' and kind = 'lesson_message' and lesson_id = '$L27' and read_at is null")
CNT3=$(as "$P3" "select notices || '/' || messages from unread_notice_counts()")
NB3=$(db "select count(*) from notifications where profile_id = '$P3' and read_at is null and kind not in ('match_message', 'lesson_message')")
LIST=$(as "$P3" "select string_agg(author_name || ':' || body, ' / ' order by seq) from lesson_chat_messages('$L27')")
LAST=$(db "select max(seq) from lesson_messages where lesson_id = '$L27'")
as "$P3" "select lesson_chat_read('$L27', $LAST)" >/dev/null
AFTER="$(as "$P3" "select unread from my_lesson_chats() where lesson_id = '$L27'")/$(db "select count(*) from notifications where profile_id = '$P3' and kind = 'lesson_message' and read_at is null")"
db "insert into blocked_terms (term, lang) values ('zzbadword', 'en') on conflict do nothing" >/dev/null; TERM=zzbadword; BT=$(as "$P1" "select lesson_chat_send('$L27', 'you $TERM')")
as "$P3" "select block_player('$P1')" >/dev/null
HID=$(as "$P3" "select count(*) from lesson_chat_messages('$L27') where author_id = '$P1'")
RP=$(as "$P1" "select report_content('lesson_message', '$M3', 'spam', null)"); RPN=$(db "select count(*) from reports where target_kind = 'lesson_message' and target_key = '$M3' and profile_id = '$C1'")
RID=$(db "select id from reports where target_kind = 'lesson_message' and target_key = '$M3'")
as "$ADM" "select admin_hide_lesson_message('$RID', 'test')" >/dev/null
GONE=$(as "$P1" "select count(*) from lesson_chat_messages('$L27') where id = '$M3'")
CATM=$(db "select push_category('lesson_message') || '|' || push_text('lesson_message')")
ok "K27 lesson chat: members only; one Bell row per reader and chat (3 messages -> 1 row, revision 3); unread 3 then 0; counted in Messages, not in the Bell (M1); blocked terms refused; a blocked author hidden; a report; an admin hide; push 'You have a new message.'" \
   "$(has "$OUT" not_found && [ "$UN3" = 3 ] && [ "$BELL" = "1/3" ] && [ "${CNT3#*/}" -ge 1 ] && [ "${CNT3%/*}" = "$NB3" ] && echo "$LIST" | grep -q "coachA:Bring water" && [ "$AFTER" = "0/0" ] && has "$BT" message_not_allowed && [ "$HID" = 0 ] && [ "$RPN" = 1 ] && [ "$GONE" = 0 ] && [ "$CATM" = "messages|You have a new message." ] && echo yes)" \
   "$OUT | $UN3 | $BELL | counts $CNT3 | $LIST | $AFTER | $BT | $HID | $RP $RPN | $GONE | $CATM"

# ---- K28: the Lessons preference
P28=$(as "$P1" "select lessons from set_push_preferences(true, true, true, false)")
OLD3=$(as "$P1" "select bookings from set_push_preferences(true, true, true)"); KEPT=$(as "$P1" "select lessons from push_preferences_all()")
db "update app_settings set value = 'on' where key = 'push_delivery'" >/dev/null
N28=$(db "insert into notifications (profile_id, kind, body, lesson_id) values ('$P1', 'lesson_update', 'x', '$L27') returning id")
db "select push_prepare(500)" >/dev/null
CL28=$(db "set role push_sender; select count(*) from claim_push_work(100) where data->>'k' = 'lesson_update' and data->>'l' = '$L27'")
ok "K28 Lessons switched off: the lesson alert is not sent; the three-switch call keeps Lessons as it was" \
   "$( [ "$P28" = f ] && [ "$KEPT" = f ] && [ "$CL28" = 0 ] && echo yes)" "$P28 | $OLD3 | $KEPT | $CL28"
db "update push_settings set lessons = true where profile_id = '$P1'" >/dev/null

# ---- K29: coaching e-mails
E1=$(db "select count(*) from admin_notifications where kind = 'coach_application_submitted' and coach_application_id = '$APP'")
E2=$(db "select snapshot->>'decision' from admin_notifications where kind = 'coach_application_decision' and coach_application_id = '$APP' order by created_at desc limit 1")
CLM=$(db "select string_agg(kind || ':' || coalesce(email, '-'), ',' order by kind) from claim_coach_emails(50) where coach_application_id = '$APP'")
NOCL=$(as "$P1" "select count(*) from claim_coach_emails(5)")
ok "K29 e-mails: MatchSlot is told of each submission (2: sent and resent), the applicant of each decision; only the server claims them" \
   "$( [ "$E1" = 2 ] && [ "$E2" = approved ] && echo "$CLM" | grep -q "coach_application_decision:coachA@coach.test" && has "$NOCL" "permission denied" && echo yes)" "$E1 | $E2 | $CLM | $NOCL"

# ---- K30: search
S1C=$(as "$P1" "select string_agg(name || ':' || independent || ':' || coalesce(town, '-'), ',') from coach_search('tennis', null, null, 'bsharri', 40, 'coacha')")
S2C=$(as "$P1" "select count(*) from coach_search(null, null, null, null, null, 'coachBlocked')")
S3C=$(as "$P1" "select count(*) from coach_search('tennis', null, null, null, 10, null) where name = 'coachA'")
PROF=$(as "$P1" "select (p->'offerings') is not null and jsonb_array_length(p->'hours') = 2 and p->>'town' = 'Tourza' from coach_public_profile('$CA') p")
ok "K30 search by sport, district, price and name finds the independent coach; a blocked coach is never found; the public profile has offerings, hours and town" \
   "$( [ "$S1C" = "coachA:true:Tourza" ] && [ "$S2C" = 0 ] && [ "$S3C" = 0 ] && [ "$PROF" = t ] && echo yes)" "$S1C | $S2C | $S3C | $PROF"

OTHER_P=$(mk strangerP)
# ---- K31: photos between a coach and their participants
PH="$(db "select can_see_player_photo('$P1', '$C1')")/$(db "select can_see_player_photo('$C1', '$P1')")/$(db "select can_see_player_photo('$OTHER_P', '$C1')" 2>/dev/null)"
# a stranger sees a LISTED coach's photo (public coach profile) but never a participant's
PH2="$(db "select can_see_player_photo('$OTHER_P', '$P1')")"
WEBP="decode('524946460000000057454250' || repeat('00', 52), 'hex')"
db "insert into player_photos (profile_id, image, width, height) values ('$P1', $WEBP, 64, 64), ('$C1', $WEBP, 64, 64)" >/dev/null
LPV=$(as "$P3" "select count(*) from lesson_photo_versions('$L27')")/$(as "$OTHER_P" "select count(*) from lesson_photo_versions('$L27')")
CSV=$(as "$OTHER_P" "select (photo_version is not null)::text from coach_search(null, null, null, null, null, 'coachA')")
ok "K31 photos: a coach and their participant see each other's; a stranger sees the listed coach's (public profile) but not the participant's; lesson_photo_versions for members only (player3 blocked player1 in K27: only the coach)" \
   "$( [ "$PH" = "t/t/t" ] && [ "$PH2" = f ] && [ "$LPV" = "1/0" ] && [ "$CSV" = true ] && echo yes)" "$PH | $PH2 | $LPV | $CSV"

# ---- K32-K35 (19 Dec, WS5): attendance, archived clients, cancellation, club staff
S32=$(inmonth 21)
L32=$(as "$C1" "select create_lesson('group', 'padel', '$S32', 60, 3, '$CLUB', null, null, array['$CL1','$CL3']::uuid[], 20)")
Q1=$(db "select id from lesson_participants where lesson_id = '$L32' and client_id = '$CL1'")
A1=$(as "$C1" "select set_lesson_attendance('$Q1', true)")
A2=$(as "$C2" "select set_lesson_attendance('$Q1', false)"); A3=$(as "$P1" "select set_lesson_attendance('$Q1', false)")
K32=$(db "select coalesce(attended::text, 'null') from lesson_participants where id = '$Q1'")
ok "K32 attendance: the lesson's coach records it; another coach and the player are refused (not_found); it stays as recorded" \
   "$( [ -z "$A1" ] && has "$A2" not_found && has "$A3" not_found && [ "$K32" = true ] && echo yes)" "$A1 | $A2 | $A3 | $K32"

AR1=$(as "$C1" "select archive_coach_client('$CL4', true)"); AR2=$(as "$C2" "select archive_coach_client('$CL4', false)")
NEWL=$(as "$C1" "select create_lesson('individual', 'tennis', '$(inmonth 22)', 60, 1, null, 'x', null, array['$CL4']::uuid[], 30)")
ADDA=$(as "$C1" "select add_lesson_participant('$L32', '$CL4', 20)")
as "$C1" "select archive_coach_client('$CL4', false)" >/dev/null
ADDB=$(as "$C1" "select add_lesson_participant('$L32', '$CL4', 20)")
ok "K33 an archived client cannot be put in a new lesson or added to one; another coach cannot unarchive; unarchived, it can" \
   "$( [ -z "$AR1" ] && has "$AR2" not_found && has "$NEWL" not_found && has "$ADDA" not_found && ! has "$ADDB" ERROR && ! has "$ADDB" not_found && echo yes)" "$AR1 | $AR2 | $NEWL | $ADDA | $ADDB"

RV32=$(db "select rev from lessons where id = '$L32'")
CX1=$(as "$C1" "select cancel_lesson('$L32', $((RV32-1)), 'rain')")
CX2=$(as "$C1" "select cancel_lesson('$L32', $RV32, 'rain')")
CX3=$(as "$C1" "select cancel_lesson('$L32', $((RV32+1)), 'again')")
TOLD=$(db "select count(*) from notifications where lesson_id = '$L32' and kind = 'lesson_cancelled' and profile_id in ('$P1', '$P3')")
MYS=$(as "$P1" "select status from my_lessons() where lesson_id = '$L32'")
PAY=$(as "$C1" "select set_lesson_payment('$Q1', 20, 'cash')")
K34=$(db "select status || '|' || coalesce(cancel_reason, '-') from lessons where id = '$L32'")
ok "K34 cancellation: a stale screen refused; cancelled once (reason kept); a second time refused; both players told; the player sees it cancelled" \
   "$(has "$CX1" stale_lesson && [ -z "$CX2" ] && has "$CX3" lesson_cancelled && [ "$TOLD" = 2 ] && [ "$MYS" = cancelled ] && [ "$K34" = "cancelled|rain" ] && echo yes)" \
   "$CX1 | $CX2 | $CX3 | $TOLD | $MYS | $K34 | pay $PAY"

# club staff: a manager of the club the lesson is held at, and one of another club, see no coach's clients or players
STF=$(mk staffHere); STO=$(mk staffOther)
OCLUB=$(db "select id from clubs where id <> '$CLUB' order by id limit 1")
db "insert into club_staff (club_id, profile_id, role) values ('$CLUB', '$STF', 'manager'), ('$OCLUB', '$STO', 'manager')" >/dev/null 2>&1 \
  || db "insert into club_staff (club_id, profile_id) values ('$CLUB', '$STF'), ('$OCLUB', '$STO')" >/dev/null
K35=""
for who in "$STF" "$STO"; do
  K35="$K35$(as "$who" "select count(*) from coach_clients")/$(as "$who" "select count(*) from lesson_participants")/$(as "$who" "select count(*) from lesson_messages" | sed "s/permission denied for table lesson_messages/0/")/$(as "$who" "select count(*) from my_lessons()") "
done
ENTER=$(as "$STF" "select lesson_chat_send('$L27', 'hello')")
ok "K35 club staff (the lesson's club and another): no coach's clients, participants, lesson messages or lessons; cannot write in a lesson chat" \
   "$( [ "$K35" = "0/0/0/0 0/0/0/0 " ] && has "$ENTER" not_found && echo yes)" "$K35 | $ENTER"

echo "summary: $pass PASS, $fail FAIL"
[ $fail = 0 ] && echo "COACHING (0159): PASS" || echo "COACHING (0159): FAIL"
exit $fail
