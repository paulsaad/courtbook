-- Data like a small production at 0077, for the rehearsal only: 300 players, a real club next to the demo one, 2,000
-- bookings from 60 days ago to 14 days ahead (all five states, guests, desk bookings), closures, 120 games with players
-- and chat, coaches with hours, levels, notices, payments at the desk, credits, reports, blocks, a suspension.
-- Triggers are off while it loads: this is history as it would lie there, not a test of the rules.
set session_replication_role = replica;
insert into auth.users (id, email) select ('5e000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'p' || g || '@pilot.test' from generate_series(1, 300) g;
insert into profiles (id, name, phone, sports, roles, rules_accepted_at)
  select ('5e000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'Player ' || g, '+9617' || lpad(g::text, 7, '0'), '{padel}',
         case when g = 1 then '{admin}'::app_role[] else '{}'::app_role[] end, now() - interval '30 days' from generate_series(1, 300) g
  on conflict (id) do update set name = excluded.name, phone = excluded.phone, sports = excluded.sports, roles = excluded.roles, rules_accepted_at = excluded.rules_accepted_at;
insert into clubs (id, name, slug, town_id, payment_mode, is_demo, active, address)
  select 'c1000000-0000-4000-8000-000000000001', 'Rehearsal Club', 'rehearsal-club', (select id from towns order by name_en limit 1), 'at_desk', false, true, 'Main road';
insert into courts (id, club_id, name, sport, active) select ('c2000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'c1000000-0000-4000-8000-000000000001', 'Court ' || g, case when g < 3 then 'padel' else 'tennis' end::sport, true from generate_series(1, 4) g;
insert into price_rules (club_id, start_time, end_time, price_usd) values ('c1000000-0000-4000-8000-000000000001', '08:00', '23:00', 24);
insert into club_staff (club_id, profile_id, role) values ('c1000000-0000-4000-8000-000000000001', '5e000000-0000-4000-8000-000000000002', 'manager');
with c as (select id court_id, club_id, row_number() over (order by id) - 1 rn, count(*) over () n from courts where sport is not null),
     s as (select g, date_trunc('hour', now()) - interval '60 days' + g * interval '53 minutes' t from generate_series(1, 2000) g)
insert into bookings (id, club_id, court_id, player_id, guest_name, guest_phone, status, source, start_at, end_at, price_usd, created_by, cancelled_at, created_at)
select ('b0000000-0000-4000-8000-' || lpad(s.g::text, 12, '0'))::uuid, c.club_id, c.court_id,
       case when s.g % 7 = 0 then null else ('5e000000-0000-4000-8000-' || lpad((1 + s.g % 300)::text, 12, '0'))::uuid end,
       case when s.g % 7 = 0 then 'Guest ' || s.g end, case when s.g % 7 = 0 then '+9613' || lpad(s.g::text, 6, '0') end,
       (case when s.g % 9 = 0 then 'cancelled' when s.g % 23 = 0 and s.t < now() then 'no_show' when s.g % 31 = 0 then 'expired' else 'confirmed' end)::booking_status,
       (case when s.g % 7 = 0 then (select e::text from unnest(enum_range(null::booking_source)) e where e::text <> 'app' limit 1) else 'app' end)::booking_source,
       s.t, s.t + interval '50 minutes', 20 + s.g % 5, '5e000000-0000-4000-8000-000000000002', case when s.g % 9 = 0 then s.t - interval '1 day' end, s.t - interval '3 days'
from s join c on c.rn = s.g % c.n;
insert into blocks (club_id, court_id, start_at, end_at, reason, created_by) select club_id, id, now() + interval '40 days', now() + interval '40 days 3 hours', 'Maintenance', '5e000000-0000-4000-8000-000000000002' from courts;
insert into payments (booking_id, profile_id, club_id, provider, amount_usd, fee_usd, total_usd, status, paid_at)
  select id, player_id, club_id, 'simulated', price_usd, 0, price_usd, 'paid', start_at from bookings where player_id is not null and status = 'confirmed' and start_at < now() limit 150;
insert into matches (id, club_id, sport, organizer_id, start_at, end_at, players_needed, note)
  select ('a0000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'c1000000-0000-4000-8000-000000000001', 'padel', ('5e000000-0000-4000-8000-' || lpad((3 + g)::text, 12, '0'))::uuid,
         now() + (g - 60) * interval '6 hours', now() + (g - 60) * interval '6 hours' + interval '90 minutes', 3, 'Game ' || g from generate_series(1, 120) g;
insert into match_players (match_id, profile_id, status) select ('a0000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, ('5e000000-0000-4000-8000-' || lpad((130 + g)::text, 12, '0'))::uuid, 'accepted' from generate_series(1, 120) g;
insert into match_messages (match_id, profile_id, body, created_at) select ('a0000000-0000-4000-8000-' || lpad((1 + g % 120)::text, 12, '0'))::uuid, ('5e000000-0000-4000-8000-' || lpad((4 + g % 120)::text, 12, '0'))::uuid, 'Message ' || g, now() - g * interval '1 hour' from generate_series(1, 400) g;
insert into notifications (profile_id, kind, match_id, body, created_at, read_at) select ('5e000000-0000-4000-8000-' || lpad((4 + g % 120)::text, 12, '0'))::uuid, 'match_message', ('a0000000-0000-4000-8000-' || lpad((1 + g % 120)::text, 12, '0'))::uuid, 'Player 9: Message ' || g, now() - g * interval '1 hour', case when g % 2 = 0 then now() end from generate_series(1, 400) g;
insert into player_levels (profile_id, sport, level) select ('5e000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'padel', 1 + g % 5 from generate_series(3, 250) g;
insert into coaches (id, profile_id, sports, price_usd, bio, levels) select ('d0000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, ('5e000000-0000-4000-8000-' || lpad((280 + g)::text, 12, '0'))::uuid, '{padel}', 25, 'Coach ' || g, '{beginner}' from generate_series(1, 5) g;
insert into coach_clubs (coach_id, club_id, status) select ('d0000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'c1000000-0000-4000-8000-000000000001', 'approved' from generate_series(1, 5) g;
insert into availability_rules (coach_id, club_id, weekday, start_time, end_time) select ('d0000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'c1000000-0000-4000-8000-000000000001', g, '09:00', '12:00' from generate_series(1, 5) g;
insert into player_blocks (blocker_id, blocked_id) values ('5e000000-0000-4000-8000-000000000010', '5e000000-0000-4000-8000-000000000011');
insert into account_suspensions (profile_id, reason, suspended_by) values ('5e000000-0000-4000-8000-000000000012', 'rehearsal', '5e000000-0000-4000-8000-000000000001');
insert into reports (reporter_id, target_kind, profile_id, target_key, reason, snapshot) values ('5e000000-0000-4000-8000-000000000013', 'player', '5e000000-0000-4000-8000-000000000014', '5e000000-0000-4000-8000-000000000014', 'spam', 'rehearsal');
set session_replication_role = origin;
