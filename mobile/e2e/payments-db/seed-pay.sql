-- Payment journeys (§2): a fee-online club (the court is paid at the club, a $2.00 booking fee online), four courts,
-- eight synthetic players and one admin (for recording refunds). LOCAL test database only.
\set ON_ERROR_STOP 1
-- Main's 0133 (#357): online fees for a real club are refused while the legacy booking door is open. The release order is
-- the switch first, then online fees (docs/release/LEGACY-BOOKING-0133.md step 3-4), so this LOCAL seed runs the switch
-- where the stage has it. The club stays a real (non-demo) club: demo holds are exempt from rule P and would test nothing.
do $$ begin
  if to_regclass('public.app_settings') is not null and to_regproc('public.hold_slot_core') is not null then
    update app_settings set value = 'refused' where key = 'legacy_booking';
  end if;
end $$;
insert into auth.users (id, phone) select ('d' || n || '000000-0000-4000-8000-0000000000d' || n)::uuid, '+9617100010' || n from generate_series(1, 8) n;
insert into auth.users (id, phone) values ('ad000000-0000-4000-8000-0000000000ad', '+96171000199');
update profiles set name = 'Synthetic Payer ' || substr(id::text, 2, 1), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id::text like 'd_000000-0000-4000-8000-0000000000d_' or id = 'ad000000-0000-4000-8000-0000000000ad';
update profiles set roles = '{player,admin}' where id = 'ad000000-0000-4000-8000-0000000000ad';
insert into clubs (id, name, slug, payment_mode, timezone, cancel_cutoff_hours, service_fee_usd, hold_minutes, max_upcoming_bookings)
  values ('cf000000-0000-4000-8000-0000000000cf', 'Synthetic Fee Club', 'synthetic-fee', 'fee_online', 'Asia/Beirut', 6, 2.00, 10, 20);
-- WS6 (overnight 7→8 Dec): a 30-day window. Stories book up to 23 days ahead; with the default 14 days, P-21 (13-14 days
-- ahead) was refused as beyond_booking_window whenever "now + 2 h" had crossed midnight UTC, i.e. every evening in Beirut.
update clubs set booking_window_days = 30 where id = 'cf000000-0000-4000-8000-0000000000cf';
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
-- P0A/P0C (overnight 7→8 Dec): one fresh player per story, so rule P (24 h, per player) never couples two stories
insert into auth.users (id, phone) select ('f' || n || '000000-0000-4000-8000-0000000000f' || n)::uuid, '+9617100018' || n from generate_series(6, 9) n;
update profiles set name = 'Synthetic Payer F' || right(id::text, 1), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id::text ~ '^f[6-9]000000-0000-4000-8000-0000000000f[6-9]$';
insert into auth.users (id, phone) select ('e' || n || '000000-0000-4000-8000-0000000000e' || n)::uuid, '+9617100017' || n from generate_series(1, 9) n;
update profiles set name = 'Synthetic Payer E' || right(id::text, 1), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id::text ~ '^e[1-9]000000-0000-4000-8000-0000000000e[1-9]$';
-- WS2 recovery stories (overnight 7→8 Dec): players A1–A7, nothing booked
insert into auth.users (id, phone) select ('aa000000-0000-4000-8000-0000000000a' || n)::uuid, '+9617100016' || n from generate_series(1, 9) n;
update profiles set name = 'Synthetic Phone A' || right(id::text, 1), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id::text ~ '^aa000000-0000-4000-8000-0000000000a[1-9]$';
-- WS4 booking-safety stress (overnight 7→8 Dec): its own pay-at-club club (4 courts, 30-day window, the maximum upcoming cap of 20 per player)
-- spread over 24 players so the cap never hides a race), staffed by Synthetic Fee Staff, and 24 players S01–S24 with nothing booked
insert into clubs (id, name, slug, payment_mode, timezone, cancel_cutoff_hours, max_upcoming_bookings)
  values ('dd000000-0000-4000-8000-0000000000dd', 'Synthetic Stress Club', 'synthetic-stress', 'at_desk', 'Asia/Beirut', 6, 20);
update clubs set booking_window_days = 30 where id = 'dd000000-0000-4000-8000-0000000000dd';
insert into courts (id, club_id, name, sport) select ('dd' || n || '00000-0000-4000-8000-0000000000dd')::uuid, 'dd000000-0000-4000-8000-0000000000dd', 'Stress Court ' || n, 'padel' from generate_series(1, 4) n;
insert into price_rules (club_id, start_time, end_time, price_usd, label) values ('dd000000-0000-4000-8000-0000000000dd', '06:00', '23:00', 30, 'Stress all day');
insert into club_staff (club_id, profile_id) values ('dd000000-0000-4000-8000-0000000000dd', 'd9000000-0000-4000-8000-0000000000d9');
insert into auth.users (id, phone) select ('cc0000' || lpad(n::text, 2, '0') || '-0000-4000-8000-0000000000cc')::uuid, '+961710002' || lpad(n::text, 2, '0') from generate_series(1, 24) n;
update profiles set name = 'Synthetic Stress ' || substr(id::text, 5, 2), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id::text ~ '^cc0000[0-9]{2}-0000-4000-8000-0000000000cc$';
-- 8 Dec (server authority stories, authority.journey): players X1–X9, nothing booked, one per story
insert into auth.users (id, phone) select ('ab000000-0000-4000-8000-0000000000b' || n)::uuid, '+9617100015' || n from generate_series(1, 9) n;
update profiles set name = 'Synthetic Payer X' || right(id::text, 1), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id::text ~ '^ab000000-0000-4000-8000-0000000000b[1-9]$';
-- 8 Dec (redirect security stories, redirect.journey): players R1–R4, nothing booked, one per story
insert into auth.users (id, phone) select ('ac000000-0000-4000-8000-0000000000c' || n)::uuid, '+9617100014' || n from generate_series(1, 4) n;
update profiles set name = 'Synthetic Payer R' || right(id::text, 1), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id::text ~ '^ac000000-0000-4000-8000-0000000000c[1-4]$';
-- 8 Dec (authority SA-6, SA-7): players X10, X11 (ids ab…ba, ab…bb)
insert into auth.users (id, phone) values ('ab000000-0000-4000-8000-0000000000ba', '+96171000138'), ('ab000000-0000-4000-8000-0000000000bb', '+96171000139');
update profiles set name = 'Synthetic Payer X' || right(id::text, 2), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id in ('ab000000-0000-4000-8000-0000000000ba', 'ab000000-0000-4000-8000-0000000000bb');
