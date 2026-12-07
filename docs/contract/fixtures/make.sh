#!/usr/bin/env bash
# Regenerates the contract fixtures (docs/contract/CONTRACT-v1.md) from a LOCAL scratch database: candidate 2 schema
# (courtbook_test built by supabase/tests/run.sh) + the proposed 0128 and 0129 taken from their draft branches.
# Synthetic data only. Each file is what PostgREST answers for that call: rows as a JSON array; a scalar or jsonb as
# itself; a function with OUT parameters as one object. Ids and times differ on every run; shapes and codes do not.
#   PSQL="sudo -u postgres psql" bash docs/contract/fixtures/make.sh
set -eu
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_fixtures; OUT=docs/contract/fixtures
$PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T template courtbook_test" >/dev/null
trap '$PSQL -q -d postgres -c "drop database if exists courtbook_fixtures" >/dev/null 2>&1' EXIT
for ref in "origin/fix/walkin-request-id:supabase/migrations/0128_staff_book_requests.sql" "origin/feat/availability-api:supabase/migrations/0129_availability_api.sql"; do
  git show "$ref" > /tmp/fx_mig.sql 2>/dev/null && chmod 644 /tmp/fx_mig.sql && $PSQL -q -d $T -v ON_ERROR_STOP=1 -1 -c "set client_min_messages to warning" -f /tmp/fx_mig.sql >/dev/null
done
q() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1"; }
P=f1c00000-0000-4000-8000-000000000001; P2=f1c00000-0000-4000-8000-000000000002; S=f1c00000-0000-4000-8000-000000000009
as() { echo "set role authenticated; set request.jwt.claim.sub = '$1'; set request.jwt.claims = '{\"sub\":\"$1\",\"role\":\"authenticated\"}';"; }
anon() { echo "set role anon; set request.jwt.claim.sub = '';"; }
val() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1 select to_json(($2))" | python3 -m json.tool --indent 1 > "$OUT/$3.json"; echo "$3.json"; }   # a scalar, as PostgREST answers it
rows() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1 select coalesce(json_agg(t), '[]'::json) from ($2) t" | python3 -m json.tool --indent 1 > "$OUT/$3.json"; echo "$3.json"; }
one() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1 select to_json(x) from ($2) x" | python3 -m json.tool --indent 1 > "$OUT/$3.json"; echo "$3.json"; }
q "insert into auth.users (id, phone) values ('$P', '+96170888001'), ('$P2', '+96170888002'), ('$S', '+96170888009');
   update profiles set name = case id when '$P' then 'Synthetic Player' when '$P2' then 'Synthetic Partner' else 'Synthetic Staff' end, rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id in ('$P', '$P2', '$S');
   insert into club_staff (club_id, profile_id) select id, '$S' from clubs where slug = 'batroun';
   update clubs set payment_mode = 'simulated', max_upcoming_bookings = 20 where slug = 'batroun';" >/dev/null
CLUB=$(q "select id from clubs where slug = 'batroun'"); COURT=$(q "select id from courts where name = 'Padel 1'")
D="current_date + 2"
AT="((current_date + 2)::timestamp + time '10:00') at time zone 'Asia/Beirut'"
rows "$(anon)" "select * from club_day_summary($D, null, null, null, null, 50, 0)" club_day_summary
rows "$(anon)" "select * from club_slots('$CLUB', $D) limit 6" club_slots
rows "$(anon)" "select * from quote_prices(jsonb_build_array(jsonb_build_object('court', '$COURT', 'start', $AT, 'end', $AT + interval '90 minutes'), jsonb_build_object('court', gen_random_uuid(), 'start', $AT, 'end', $AT + interval '1 hour')))" quote_prices
val "$(anon)" "quote_price('$COURT', $AT, $AT + interval '90 minutes')" quote_price
rows "$(anon)" "select * from club_day_slots($D) limit 3" club_day_slots
rows "$(anon)" "select * from club_discovery() limit 2" club_discovery
rows "$(anon)" "select code, name_en, active from sports order by name_en" sports
TOKEN=f1c00000-0000-4000-8000-0000000000aa
rows "$(as $P)" "select * from hold_slot('$CLUB', '$COURT', $AT, $AT + interval '90 minutes', '$TOKEN')" hold_slot
rows "$(as $P)" "select * from hold_slot('$CLUB', '$COURT', $AT, $AT + interval '90 minutes', '$TOKEN')" hold_slot_replay
B=$(q "select id from bookings where player_id = '$P' order by created_at desc limit 1")
rows "$(as $P)" "select * from my_booking_by_token('$TOKEN')" my_booking_by_token
PAY=$(q "select id from payments where booking_id = '$B'")
q "set role service_role; select confirm_payment('$PAY', 'SIM-fixture', (select total_usd from payments where id = '$PAY'))" >/dev/null
rows "$(as $P)" "select * from my_booking('$B')" my_booking
rows "$(as $P)" "select * from my_booking_payment('$B')" my_booking_payment
rows "$(as $P)" "select * from my_bookings_money(array['$B'::uuid])" my_bookings_money
one "$(as $P)" "select * from unread_notice_counts()" unread_notice_counts
NID=$(q "select id from notifications where profile_id = '$P' order by created_at desc limit 1")
val "$(as $P)" "mark_notices_read_v(jsonb_build_array(jsonb_build_object('id', '$NID', 'rev', (select rev from notifications where id = '$NID'))), 'app-booking')" mark_notices_read_v
val "$(as $P)" "register_push_device('f1c00000-0000-4000-8000-0000000000bb', 'ExponentPushToken[fixture0000aaaa]', 'android', '0.8.0', true, null)" register_push_device
one "$(as $P)" "select * from push_preferences()" push_preferences
MID=$(q "$(as $P) select post_match('$CLUB', 'padel', $AT, $AT + interval '90 minutes', 2, 5, 3, 'fixture game', '$B', 'open', 'f1c00000-0000-4000-8000-0000000000cc')" | tail -1)
rows "$(as $P2)" "select * from open_matches(null, null, null, null, null, null, 5)" open_matches
rows "$(as $P2)" "select * from match_detail('$MID')" match_detail
val "$(as $P2)" "join_match('$MID')" join_match
rows "$(as $P)" "select * from coaches_directory() limit 2" coaches_directory
# errors as PostgREST answers them: {code, message, ...}; the app branches on message (the raised text)
for c in "slot_taken|$(as $P2) select * from hold_slot('$CLUB', '$COURT', $AT, $AT + interval '90 minutes', gen_random_uuid())" \
         "not_found|$(as $P2) select cancel_booking('$B')" "club_not_found|$(anon) select * from club_slots(gen_random_uuid(), $D)"; do
  name=${c%%|*}; out=$($PSQL -d $T -X -q -At -v ON_ERROR_STOP=0 -c "\\set VERBOSITY verbose" -c "${c#*|}" 2>&1 | sed -n 's/^ERROR:  \([0-9A-Z]*\): \(.*\)$/{"code": "\1", "message": "\2"}/p' | head -1)
  echo "$out" | python3 -m json.tool --indent 1 > "$OUT/error_$name.json"; echo "error_$name.json"
done
