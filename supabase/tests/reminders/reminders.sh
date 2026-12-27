#!/usr/bin/env bash
# DRAFT reminders (Paul's M8, 28 Dec) on a scratch copy of the S17 state (SRC, default s17stg) + the push-language draft
# + the reminders draft. Fixture rows are written past the slot checks (session_replication_role = replica), as fixtures do.
#   R0 as applied: off (lead 0) until Paul sets it
#   R1 a booking 90 min ahead, booked yesterday: one reminder (in-app text in the club's local time, never e-mailed)
#   R2 booked 20 min ago for 90 min ahead (inside the window): no reminder
#   R3 a second tick: no duplicate
#   R4 cancelled before the tick: none; cancelled after the reminder was made: withdrawn (marked read → never sent)
#   R5 moved to a new time: the old reminder withdrawn; one for the new time when it enters the window
#   R6 the start passed: withdrawn; nothing created inside the last 30 minutes
#   R7 a lesson: the coach and the participant get one each; a cancelled lesson none
#   R7b a participant who leaves: theirs withdrawn at once; R4/R5 withdrawals happen in the change's own transaction
#   R8 the claim: an Arabic phone gets «لديك حجز قريب.»; the Bookings switch off drops it; no time or place on the lock screen
#   R9 lead 0 = off; only the worker may run it
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=reminders; SRC=${SRC:-s17stg}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
for f in supabase/drafts/125-push-language/push_language.sql supabase/drafts/127-reminders/activity_reminders.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f $f >/dev/null 2>/tmp/rem.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/rem.err; exit 2; }
done
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
rx() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "set session_replication_role = replica" -c "$1" 2>&1 | tail -1; }
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
mk() { db "insert into auth.users (id, email) values (gen_random_uuid(), '$1@rem.test') returning id"; }
tick() { db "select reminders_tick()::text"; }
rem() { db "select count(*) from notifications where profile_id = '$1' and kind = '$2' and read_at is null"; }
K=$(rx "insert into clubs (name, slug, active, approved_at, timezone) values ('Reminder Club', 'rem-' || left(gen_random_uuid()::text, 6), true, now(), 'Asia/Beirut') returning id")
C1=$(rx "insert into courts (club_id, name, sport, active) values ('$K', 'Court 1', 'padel', true) returning id")
bk() { local c; c=$(rx "insert into courts (club_id, name, sport, active) values ('$K', 'Court ' || left(gen_random_uuid()::text, 4), 'padel', true) returning id")   # one court each: no overlap between cases
       rx "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, created_by, created_at) values ('$K', '$c', '$1', $2, $2 + interval '1 hour', 'confirmed', 'app', '$1', $3) returning id"; }
P1=$(mk p1); P2=$(mk p2); P3=$(mk p3); P4=$(mk p4)
# R0 as applied: off (nothing until Paul sets the lead)
B0=$(bk "$P1" "date_trunc('minute', now()) + interval '110 minutes'" "now() - interval '1 day'"); T0=$(tick)
ok "R0 as applied the lead is 0: off, nothing made" "$( [ "$(db "select value from app_settings where key = 'reminder_lead_minutes'")" = 0 ] && echo "$T0" | grep -q '"off": true' && [ "$(rem "$P1" booking_reminder)" = 0 ] && echo yes)" "$T0"
rx "update bookings set status = 'cancelled', cancelled_at = now() where id = '$B0'" >/dev/null
db "update app_settings set value = '120' where key = 'reminder_lead_minutes'" >/dev/null

# R1–R3
B1=$(bk "$P1" "date_trunc('minute', now()) + interval '90 minutes'" "now() - interval '1 day'")
B2=$(bk "$P2" "date_trunc('minute', now()) + interval '90 minutes'" "now() - interval '20 minutes'")
T1=$(tick); T2=$(tick)
LOCAL=$(db "select to_char((select start_at from bookings where id = '$B1') at time zone 'Asia/Beirut', 'HH24:MI')")
BODY=$(db "select body || '|' || (emailed_at is not null) from notifications where profile_id = '$P1' and kind = 'booking_reminder'")
ok "R1 one reminder, local time in the app text, never e-mailed" "$( [ "$(rem "$P1" booking_reminder)" = 1 ] && [ "$BODY" = "Your booking at Reminder Club starts at $LOCAL.|true" ] && echo yes)" "$T1 | $BODY"
ok "R2 booked inside the window: none" "$( [ "$(rem "$P2" booking_reminder)" = 0 ] && echo yes)" "$(rem "$P2" booking_reminder)"
ok "R3 a second tick: no duplicate" "$( [ "$(db "select count(*) from notifications where kind = 'booking_reminder'")" = 1 ] && echo yes)" "$T2"

# R4
B3=$(bk "$P3" "date_trunc('minute', now()) + interval '100 minutes'" "now() - interval '1 day'")
rx "update bookings set status = 'cancelled', cancelled_at = now() where id = '$B3'" >/dev/null; tick >/dev/null
A=$(rem "$P3" booking_reminder)
B4=$(bk "$P4" "date_trunc('minute', now()) + interval '100 minutes'" "now() - interval '1 day'"); tick >/dev/null; M=$(rem "$P4" booking_reminder)
db "update bookings set status = 'cancelled', cancelled_at = now() where id = '$B4'" >/dev/null   # no tick: the trigger
ok "R4 cancelled before: none; cancelled after: withdrawn in the same transaction (read, no tick needed)" "$( [ "$A" = 0 ] && [ "$M" = 1 ] && [ "$(rem "$P4" booking_reminder)" = 0 ] && echo yes)" "$A | $M | $(rem "$P4" booking_reminder)"

# R5 moved
rx "update bookings set start_at = start_at + interval '20 minutes', end_at = end_at + interval '20 minutes' where id = '$B1'" >/dev/null; tick >/dev/null
OLD=$(db "select count(*) from notifications where profile_id = '$P1' and kind = 'booking_reminder' and read_at is not null")
NEW=$(rem "$P1" booking_reminder)
ok "R5 moved: the old reminder withdrawn, one for the new time" "$( [ "$OLD" = 1 ] && [ "$NEW" = 1 ] && [ "$(db "select count(*) from reminders_sent where ref_id = '$B1'")" = 2 ] && echo yes)" "$OLD | $NEW"

# R6 start passed; last 30 minutes
rx "update bookings set start_at = now() - interval '5 minutes', end_at = now() + interval '55 minutes' where id = '$B1'" >/dev/null; tick >/dev/null
P5=$(mk p5); bk "$P5" "date_trunc('minute', now()) + interval '20 minutes'" "now() - interval '1 day'" >/dev/null; tick >/dev/null
ok "R6 started: withdrawn; starting in 20 minutes: none" "$( [ "$(rem "$P1" booking_reminder)" = 0 ] && [ "$(rem "$P5" booking_reminder)" = 0 ] && echo yes)" "$(rem "$P1" booking_reminder) | $(rem "$P5" booking_reminder)"

# R7 lessons
CU=$(mk coach); CO=$(rx "insert into coaches (profile_id, sports, levels, price_usd, independent_at, active) values ('$CU', '{padel}', '{beginner}', 25, now(), true) returning id")
PL=$(mk lp); CL=$(rx "insert into coach_clients (coach_id, profile_id, name) values ('$CO', '$PL', 'lp') returning id")
L1=$(rx "insert into lessons (coach_id, kind, sport, during, capacity, place_text, status, source, created_at) values ('$CO', 'individual', 'padel', tstzrange(date_trunc('minute', now()) + interval '80 minutes', date_trunc('minute', now()) + interval '140 minutes'), 1, 'Beach', 'scheduled', 'coach', now() - interval '1 day') returning id")
rx "insert into lesson_participants (lesson_id, client_id, status, price_usd) values ('$L1', '$CL', 'in', 20)" >/dev/null
L2=$(rx "insert into lessons (coach_id, kind, sport, during, capacity, place_text, status, source, created_at) values ('$CO', 'individual', 'padel', tstzrange(date_trunc('minute', now()) + interval '85 minutes', date_trunc('minute', now()) + interval '145 minutes'), 1, 'Beach', 'cancelled', 'coach', now() - interval '1 day') returning id")
tick >/dev/null
ok "R7 a lesson: the coach and the participant one each; a cancelled lesson none" "$( [ "$(rem "$CU" lesson_reminder)" = 1 ] && [ "$(rem "$PL" lesson_reminder)" = 1 ] && [ "$(db "select count(*) from notifications where lesson_id = '$L2'")" = 0 ] && echo yes)" "$(rem "$CU" lesson_reminder)/$(rem "$PL" lesson_reminder)"

# R7b a participant leaves after the reminder: theirs withdrawn at once, the coach's stays
db "update lesson_participants set status = 'left' where lesson_id = '$L1'" >/dev/null
ok "R7b a participant leaves: their reminder withdrawn, the coach's kept" "$( [ "$(rem "$PL" lesson_reminder)" = 0 ] && [ "$(rem "$CU" lesson_reminder)" = 1 ] && echo yes)" "$(rem "$PL" lesson_reminder)/$(rem "$CU" lesson_reminder)"

# R8 the claim
db "insert into app_settings (key, value) values ('push_delivery', 'on') on conflict (key) do update set value = 'on'" >/dev/null
P6=$(mk p6); P7=$(mk p7)
for p in "$P6:ar" "$P7:en"; do db "insert into push_devices (installation, profile_id, secret_hash, binding_id, token, platform, owner_since, token_proven, lang) values (gen_random_uuid(), '${p%%:*}', '\\x00', gen_random_uuid(), 'ExponentPushToken[rem${p##*:}phoneabc]', 'android', now() - interval '2 days', true, '${p##*:}')" >/dev/null; done
db "insert into push_settings (profile_id, bookings) values ('$P7', false) on conflict (profile_id) do update set bookings = false" >/dev/null 2>&1
bk "$P6" "date_trunc('minute', now()) + interval '95 minutes'" "now() - interval '1 day'" >/dev/null
bk "$P7" "date_trunc('minute', now()) + interval '95 minutes'" "now() - interval '1 day'" >/dev/null
tick >/dev/null; db "select push_prepare(100)" >/dev/null
OUT=$(db "select token || '=' || body from claim_push_work(50) order by token")
ok "R8 Arabic phone: «لديك حجز قريب.»; Bookings off: nothing; no time or place on the lock screen" \
  "$(echo "$OUT" | grep -q 'remarphoneabc\]=لديك حجز قريب\.' && ! echo "$OUT" | grep -q remenphone && ! echo "$OUT" | grep -qE '[0-9]{2}:[0-9]{2}|Reminder Club' && echo yes)" "$OUT"

# R9
db "update app_settings set value = '0' where key = 'reminder_lead_minutes'" >/dev/null
P8=$(mk p8); bk "$P8" "date_trunc('minute', now()) + interval '90 minutes'" "now() - interval '1 day'" >/dev/null; OFF=$(tick)
F=$($PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$P8', false)" -c "select reminders_tick()" 2>&1 | tail -1)
ok "R9 lead 0: off, nothing made; a signed-in user can't run it" "$( [ "$(rem "$P8" booking_reminder)" = 0 ] && echo "$OFF" | grep -q '"off": true' && echo "$F" | grep -qiE 'permission denied|forbidden' && echo yes)" "$OFF | $F"
echo "reminders (draft): $pass passed, $fail failed"
[ $fail = 0 ]
