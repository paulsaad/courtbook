-- Pilot simulation (§5): a pay-at-club club with its own staff, and 20 accounts that exist at Auth but have not
-- completed their MatchSlot profile yet (registration is completed in the app by the simulation). LOCAL only.
\set ON_ERROR_STOP 1
insert into auth.users (id, phone) select ('5e' || lpad(to_hex(n), 2, '0') || '0000-0000-4000-8000-00000000005e')::uuid, '+961712' || lpad(n::text, 5, '0') from generate_series(1, 20) n;
insert into clubs (id, name, slug, payment_mode, timezone, cancel_cutoff_hours, max_upcoming_bookings)
  values ('ce000000-0000-4000-8000-0000000000ce', 'Synthetic Sim Desk Club', 'synthetic-sim-desk', 'at_desk', 'Asia/Beirut', 6, 10);
insert into courts (id, club_id, name, sport) select ('ce' || n || '00000-0000-4000-8000-0000000000ce')::uuid, 'ce000000-0000-4000-8000-0000000000ce', 'Sim Court ' || n, 'padel' from generate_series(1, 3) n;
insert into price_rules (club_id, start_time, end_time, price_usd, label) values ('ce000000-0000-4000-8000-0000000000ce', '08:00', '23:00', 24, 'All day');
insert into club_staff (club_id, profile_id) values ('ce000000-0000-4000-8000-0000000000ce', 'd9000000-0000-4000-8000-0000000000d9');
-- a second member of staff at both clubs (two staff acting on the same booking at once)
insert into auth.users (id, phone) values ('db000000-0000-4000-8000-0000000000db', '+96171000198');
update profiles set name = 'Synthetic Second Staff', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = 'db000000-0000-4000-8000-0000000000db';
insert into club_staff (club_id, profile_id) values ('ce000000-0000-4000-8000-0000000000ce', 'db000000-0000-4000-8000-0000000000db'), ('cf000000-0000-4000-8000-0000000000cf', 'db000000-0000-4000-8000-0000000000db');
