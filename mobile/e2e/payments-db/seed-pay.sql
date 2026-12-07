-- Payment journeys (§2): a fee-online club (the court is paid at the club, a $2.00 booking fee online), four courts,
-- eight synthetic players and one admin (for recording refunds). LOCAL test database only.
\set ON_ERROR_STOP 1
insert into auth.users (id, phone) select ('d' || n || '000000-0000-4000-8000-0000000000d' || n)::uuid, '+9617100010' || n from generate_series(1, 8) n;
insert into auth.users (id, phone) values ('ad000000-0000-4000-8000-0000000000ad', '+96171000199');
update profiles set name = 'Synthetic Payer ' || substr(id::text, 2, 1), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id::text like 'd_000000-0000-4000-8000-0000000000d_' or id = 'ad000000-0000-4000-8000-0000000000ad';
update profiles set roles = '{player,admin}' where id = 'ad000000-0000-4000-8000-0000000000ad';
insert into clubs (id, name, slug, payment_mode, timezone, cancel_cutoff_hours, service_fee_usd, hold_minutes, max_upcoming_bookings)
  values ('cf000000-0000-4000-8000-0000000000cf', 'Synthetic Fee Club', 'synthetic-fee', 'fee_online', 'Asia/Beirut', 6, 2.00, 10, 20);
insert into courts (id, club_id, name, sport) select ('cf' || n || '00000-0000-4000-8000-0000000000cf')::uuid, 'cf000000-0000-4000-8000-0000000000cf', 'Fee Court ' || n, 'padel' from generate_series(1, 4) n;
insert into price_rules (club_id, start_time, end_time, price_usd, label) values ('cf000000-0000-4000-8000-0000000000cf', '08:00', '23:00', 30, 'All day');
-- the provider this database's holds are written for: the name Main's fake gateway answers to (only a name; nothing
-- Whish-specific is modelled). New API connections read it; run.sh reconnects them after this seed.
alter database courtbook_api set app.payment_provider = 'whish';
-- a member of the club's staff (club cancellations)
insert into auth.users (id, phone) values ('d9000000-0000-4000-8000-0000000000d9', '+96171000109');
update profiles set name = 'Synthetic Fee Staff', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = 'd9000000-0000-4000-8000-0000000000d9';
insert into club_staff (club_id, profile_id) values ('cf000000-0000-4000-8000-0000000000cf', 'd9000000-0000-4000-8000-0000000000d9');
-- P0 payment uncertainty stories (P-21, P-22): players with no earlier payment of their own
insert into auth.users (id, phone) values ('f1000000-0000-4000-8000-0000000000f1', '+96171000181'), ('f2000000-0000-4000-8000-0000000000f2', '+96171000182'), ('f3000000-0000-4000-8000-0000000000f3', '+96171000183');
update profiles set name = 'Synthetic Payer F' || right(id::text, 1), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id in ('f1000000-0000-4000-8000-0000000000f1', 'f2000000-0000-4000-8000-0000000000f2', 'f3000000-0000-4000-8000-0000000000f3');
-- commercial player journey (CJ-1): a player whose details are complete (name and contact phone), nothing booked
insert into auth.users (id, phone) values ('f4000000-0000-4000-8000-0000000000f4', '+96171000184');
update profiles set name = 'Synthetic Customer', phone = '+96171000184', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id = 'f4000000-0000-4000-8000-0000000000f4';
-- P-23 (same payment, two attempts): a player with no earlier payment
insert into auth.users (id, phone) values ('f5000000-0000-4000-8000-0000000000f5', '+96171000185');
update profiles set name = 'Synthetic Payer F5', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = 'f5000000-0000-4000-8000-0000000000f5';
