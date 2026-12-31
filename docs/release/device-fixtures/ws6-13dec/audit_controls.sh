#!/usr/bin/env bash
# WS6: each planted defect (in a transaction that is rolled back) must turn the named audit row to CHECK; the clean
# database must give no CHECK at all. Local rehearsal database only (setup_fx.sh + sim_today.sql).
set -u; cd "$(dirname "$0")"; S=${S:-fx080_audit}; fails=0
AL="'de00000a-0000-4000-8000-0000000000da'"; BR="'de00000b-0000-4000-8000-0000000000db'"; REAL="'11111111-2222-4333-8444-555555555555'"
run() {  # name, expected check text (regex), plant SQL
  local out; out=$(sudo -u postgres psql -X -At -F '|' -d $S -v ON_ERROR_STOP=1 -c "begin" -c "set session_replication_role = replica" -c "$3" -c "set session_replication_role = origin" -f fixture_audit_080.sql -c "rollback" 2>&1)
  if echo "$out" | grep -q ERROR; then echo "ERROR $1: $(echo "$out" | grep -m1 ERROR)"; fails=$((fails+1)); return; fi
  local hit; hit=$(echo "$out" | grep '|CHECK$' | cut -d'|' -f2)
  if echo "$hit" | grep -qE "$2"; then echo "CAUGHT $1 ($(echo "$hit" | grep -cE .) CHECK rows)"; else echo "MISSED $1: got [$hit]"; fails=$((fails+1)); fi
}
clean=$(sudo -u postgres psql -X -At -F '|' -d $S -c "set default_transaction_read_only = on" -f fixture_audit_080.sql 2>&1)
n=$(echo "$clean" | grep -c '|CHECK$'); rows=$(echo "$clean" | grep -c '|\(OK\|CHECK\|INFO\)$')
echo "clean: $rows rows, $n CHECK"; [ "$n" = 0 ] || fails=$((fails+1))
run overlap 'overlapping active|same player, court and start' "alter table bookings drop constraint no_double_booking_court; insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd) select club_id, court_id, player_id, start_at, end_at, 'confirmed', 'app', price_usd, 0 from bookings where client_token = 'de00b001-0000-4000-8000-00000000b001'"
run token 'one request id' "drop index bookings_one_per_client_token; insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd, client_token, cancelled_at) select club_id, court_id, player_id, start_at, end_at, 'cancelled', 'app', price_usd, 0, client_token, now() from bookings where client_token = 'de00b001-0000-4000-8000-00000000b001'"
run price 'price = \$30' "update bookings set price_usd = price_usd + 1 where client_token = 'de00b001-0000-4000-8000-00000000b001'"
run feeclub 'Device Fee Club' "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd) values ('de0000c2-0000-4000-8000-0000000000c2', 'de0001c2-0000-4000-8000-0000000000c2', $AL, now() + interval '3 days', now() + interval '3 days 1 hour', 'confirmed', 'app', 30, 0)"
run realclub 'bookings on a club that is not' "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd) select k.club_id, k.id, $BR, now() + interval '5 days', now() + interval '5 days 1 hour', 'confirmed', 'app', 30, 0 from courts k where k.club_id::text not like 'de0000c_-%' limit 1"
run realplayer 'not a fixture account' "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd) values ('de0000c1-0000-4000-8000-0000000000c1', 'de0003c1-0000-4000-8000-0000000000c1', $REAL, now() + interval '6 days', now() + interval '6 days 1 hour', 'confirmed', 'app', 30, 0)"
run state 'cancellation time' "update bookings set cancelled_at = now() where client_token = 'de00b001-0000-4000-8000-00000000b001'"
run released 'calendar does NOT show free' "insert into blocks (club_id, court_id, start_at, end_at, reason) select club_id, court_id, start_at, end_at, 'control' from bookings where status = 'cancelled' and start_at > now() + interval '1 hour' and club_id::text like 'de0000c_-%' and not exists (select 1 from bookings b2 where b2.court_id = bookings.court_id and b2.status = 'confirmed' and b2.period && bookings.period)"
run payment 'payments for fixture' "insert into payments (booking_id, profile_id, club_id, provider, amount_usd, fee_usd, total_usd, status) select id, player_id, club_id, 'simulated', 30, 0, 30, 'paid' from bookings where client_token = 'de00b001-0000-4000-8000-00000000b001'"
run credit 'credit' "update bookings set credit_tx_id = gen_random_uuid() where client_token = 'de00b001-0000-4000-8000-00000000b001'"
run push 'push devices registered' "insert into push_devices (installation, profile_id, secret_hash, binding_id, token, platform) values (gen_random_uuid(), $AL, '\\x00', gen_random_uuid(), 'ExponentPushToken[controlcontrol]', 'android')"
run realgame 'places in fixture games' "insert into match_players (match_id, profile_id, status) select id, $REAL, 'accepted' from matches where note = 'Device approval game'"
run overfull 'more accepted players' "update matches set players_needed = 1 where note = 'Device approval game'; update match_players set status = 'accepted', decided_at = now() where match_id = (select id from matches where note = 'Device approval game')"
run chat 'not in the game' "insert into match_messages (match_id, profile_id, body, seq) select id, 'de00000e-0000-4000-8000-0000000000de', 'control', 999999 from matches where note = 'Device approval game'"
run notice 'notifications between' "insert into notifications (profile_id, kind, actor_id, body) values ($REAL, 'join_request', $AL, 'control')"
run staff 'club staff' "insert into club_staff (club_id, profile_id) values ('de0000c1-0000-4000-8000-0000000000c1', $REAL)"
run fav 'favourites' "insert into club_favourites (profile_id, club_id) values ($REAL, 'de0000c1-0000-4000-8000-0000000000c1')"
run pushon 'push delivery setting' "update app_settings set value = 'on' where key = 'push_delivery'"
run lostcourt 'open games still counting' "update bookings set status = 'cancelled', cancelled_at = now() where id = (select booking_id from matches where note = 'Device linked game'); update matches set status = 'open', court_lost_at = null where note = 'Device linked game'"
run file 'files stored' "insert into storage.objects (owner, name, bucket_id) values ('de00000a-0000-4000-8000-0000000000da', 'control', 'player-photos')"
echo "controls: $fails failed"; exit $fails
