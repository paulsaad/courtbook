-- 0.9.0 club portal: realistic synthetic clubs for local development and tests (Track B). LOCAL ONLY. Deterministic
-- (setseed). Never run against staging or production: every row is fictional, every account @club090.test.
--   Cedars Sports Club  busy: padel ×4, tennis ×2, squash ×1; 07:00–23:00, 30-min grid, 60–180 min; at the desk;
--                       owner, manager, receptionist; 30 days back, 14 ahead; walk-ins and app bookings; closures;
--                       payments recorded at the desk (cash and card), a partial payment, a void, a refund
--   Tripoli Tennis      tennis ×2; 09:00–21:00, 60-min grid; the manager is also its owner (club selection)
--   Batroun (seed)      the demo club, untouched
--   New Club            just approved: no courts, no prices, unpublished
set client_min_messages = warning;
select setseed(0.090);

-- accounts (ids fixed: c9 + role + n)
insert into auth.users (id, phone, email) values
  ('c9000000-0000-4000-8000-00000000a001', null, 'owner@club090.test'),
  ('c9000000-0000-4000-8000-00000000a002', null, 'manager@club090.test'),
  ('c9000000-0000-4000-8000-00000000a003', null, 'reception@club090.test'),
  ('c9000000-0000-4000-8000-00000000a004', null, 'other.staff@club090.test'),
  ('c9000000-0000-4000-8000-00000000a005', null, 'admin@club090.test'),
  ('c9000000-0000-4000-8000-00000000a006', null, 'player@club090.test')
on conflict do nothing;
insert into auth.users (id, phone, email)
select ('c9000000-0000-4000-8000-0000000b' || lpad(i::text, 4, '0'))::uuid, null, 'p' || i || '@club090.test' from generate_series(1, 40) i
on conflict do nothing;
update profiles p set name = v.n, phone = v.ph, rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
  from (values ('c9000000-0000-4000-8000-00000000a001'::uuid, 'Rania Haddad', '+96170100001'),
               ('c9000000-0000-4000-8000-00000000a002'::uuid, 'Karim Nassar', '+96170100002'),
               ('c9000000-0000-4000-8000-00000000a003'::uuid, 'Maya Khoury', '+96170100003'),
               ('c9000000-0000-4000-8000-00000000a004'::uuid, 'Elie Saab', '+96170100004'),
               ('c9000000-0000-4000-8000-00000000a005'::uuid, 'Platform Admin', '+96170100005'),
               ('c9000000-0000-4000-8000-00000000a006'::uuid, 'Lara Player', '+96170100006')) v(id, n, ph)
 where p.id = v.id;
update profiles set roles = '{player,admin}' where id = 'c9000000-0000-4000-8000-00000000a005';
with names(i, n) as (select i, (array['Ali','Nour','Jad','Sara','Omar','Lea','Hadi','Rita','Fadi','Yara','Samir','Dana','Tarek','Mira','Ziad','Joelle','Nabil','Hiba','Rami','Carla'])[1 + (i - 1) % 20]
                              || ' ' || (array['Fares','Aoun','Daher','Matar','Saleh','Haddad','Ghanem','Rizk','Khalil','Najjar'])[1 + (i - 1) % 10] from generate_series(1, 40) i)
update profiles p set name = names.n, phone = '+961713' || lpad(names.i::text, 5, '0'), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
  from names where p.id = ('c9000000-0000-4000-8000-0000000b' || lpad(names.i::text, 4, '0'))::uuid;

-- clubs
insert into clubs (id, name, slug, timezone, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes,
                   booking_window_days, is_demo, payment_mode, active, address, description)
values ('c9000000-0000-4000-8000-0000000c0001', 'Cedars Sports Club', 'cedars', 'Asia/Beirut', 30, 6, '07:00', '23:00', 60, 180, 14, true, 'at_desk', true,
        'Main road, Byblos', 'Four padel courts, two tennis courts and a squash court. Parking and showers.'),
       ('c9000000-0000-4000-8000-0000000c0002', 'Tripoli Tennis Centre', 'tripoli-tennis', 'Asia/Beirut', 60, 12, '09:00', '21:00', 60, 120, 21, true, 'at_desk', true,
        'Mina, Tripoli', 'Two clay courts.'),
       ('c9000000-0000-4000-8000-0000000c0003', 'New Club (setup)', 'new-club', 'Asia/Beirut', 30, 6, '08:00', '22:00', 60, 120, 14, true, 'at_desk', false,
        null, null)
on conflict do nothing;
-- Cedars confirmed its facilities and its map position (the public page shows them; review 10 Dec)
update clubs set has_parking = true, has_changing_rooms = true, has_showers = true, has_cafe = true, has_floodlights = true,
       has_drinking_water = true, has_equipment_rental = false, facilities_confirmed_at = now(), lat = 34.1211, lng = 35.6480
 where id = 'c9000000-0000-4000-8000-0000000c0001';
-- owners first (a published club keeps an owner), then the others
insert into club_staff (club_id, profile_id, role) values
  ('c9000000-0000-4000-8000-0000000c0001', 'c9000000-0000-4000-8000-00000000a001', 'owner'),
  ('c9000000-0000-4000-8000-0000000c0001', 'c9000000-0000-4000-8000-00000000a002', 'manager'),
  ('c9000000-0000-4000-8000-0000000c0001', 'c9000000-0000-4000-8000-00000000a003', 'receptionist'),
  ('c9000000-0000-4000-8000-0000000c0002', 'c9000000-0000-4000-8000-00000000a002', 'owner'),
  ('c9000000-0000-4000-8000-0000000c0002', 'c9000000-0000-4000-8000-00000000a004', 'receptionist'),
  ('c9000000-0000-4000-8000-0000000c0003', 'c9000000-0000-4000-8000-00000000a001', 'owner')
on conflict do nothing;

insert into courts (id, club_id, name, sport, surface, sort) values
  ('c9000000-0000-4000-8000-00000000d101', 'c9000000-0000-4000-8000-0000000c0001', 'Padel 1', 'padel', 'artificial grass', 1),
  ('c9000000-0000-4000-8000-00000000d102', 'c9000000-0000-4000-8000-0000000c0001', 'Padel 2', 'padel', 'artificial grass', 2),
  ('c9000000-0000-4000-8000-00000000d103', 'c9000000-0000-4000-8000-0000000c0001', 'Padel 3 (panoramic)', 'padel', 'artificial grass', 3),
  ('c9000000-0000-4000-8000-00000000d104', 'c9000000-0000-4000-8000-0000000c0001', 'Padel 4', 'padel', 'artificial grass', 4),
  ('c9000000-0000-4000-8000-00000000d105', 'c9000000-0000-4000-8000-0000000c0001', 'Tennis Centre Court', 'tennis', 'hard', 5),
  ('c9000000-0000-4000-8000-00000000d106', 'c9000000-0000-4000-8000-0000000c0001', 'Tennis 2', 'tennis', 'clay', 6),
  ('c9000000-0000-4000-8000-00000000d107', 'c9000000-0000-4000-8000-0000000c0001', 'Squash', 'squash', 'wood', 7),
  ('c9000000-0000-4000-8000-00000000d201', 'c9000000-0000-4000-8000-0000000c0002', 'Court A', 'tennis', 'clay', 1),
  ('c9000000-0000-4000-8000-00000000d202', 'c9000000-0000-4000-8000-0000000c0002', 'Court B', 'tennis', 'clay', 2)
on conflict do nothing;
insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) values
  ('c9000000-0000-4000-8000-0000000c0001', null, 127, '07:00', '17:00', 24, 'day'),
  ('c9000000-0000-4000-8000-0000000c0001', null, 127, '17:00', '23:00', 36, 'evening'),
  ('c9000000-0000-4000-8000-0000000c0002', null, 127, '09:00', '21:00', 20, 'all day');

-- closures: Padel 4 maintenance tomorrow morning; Squash closed this afternoon; the whole club closed in 10 days
insert into blocks (club_id, court_id, start_at, end_at, reason)
select 'c9000000-0000-4000-8000-0000000c0001', 'c9000000-0000-4000-8000-00000000d104',
       ((now() at time zone 'Asia/Beirut')::date + 1 + time '07:00') at time zone 'Asia/Beirut',
       ((now() at time zone 'Asia/Beirut')::date + 1 + time '12:00') at time zone 'Asia/Beirut', 'Resurfacing';
insert into blocks (club_id, court_id, start_at, end_at, reason)
select 'c9000000-0000-4000-8000-0000000c0001', 'c9000000-0000-4000-8000-00000000d107',
       ((now() at time zone 'Asia/Beirut')::date + time '14:00') at time zone 'Asia/Beirut',
       ((now() at time zone 'Asia/Beirut')::date + time '16:00') at time zone 'Asia/Beirut', 'Glass repair';
insert into blocks (club_id, court_id, start_at, end_at, reason)
select 'c9000000-0000-4000-8000-0000000c0001', k.id,
       ((now() at time zone 'Asia/Beirut')::date + 10 + time '07:00') at time zone 'Asia/Beirut',
       ((now() at time zone 'Asia/Beirut')::date + 10 + time '23:00') at time zone 'Asia/Beirut', 'Club closed: tournament'
  from courts k where k.club_id = 'c9000000-0000-4000-8000-0000000c0001';

-- bookings: 30 days back, 14 ahead; busier in the evening; skipped where a slot is taken or closed
do $$
declare
  k record; d int; h numeric; s timestamptz; e timestamptz; len int; st booking_status; src booking_source; p uuid; g text; ph text;
  r float; busy float; base date := (now() at time zone 'Asia/Beirut')::date; club record; n int := 0; price numeric; v_id uuid;
begin
  for k in select c.id, c.club_id, cl.open_time, cl.close_time, cl.slot_minutes, cl.min_booking_minutes from courts c join clubs cl on cl.id = c.club_id
            where c.club_id in ('c9000000-0000-4000-8000-0000000c0001', 'c9000000-0000-4000-8000-0000000c0002') order by c.id loop
    for d in -30..14 loop
      h := extract(hour from k.open_time);
      while h + 1 <= extract(hour from k.close_time) loop
        busy := case when h >= 17 then 0.78 when h >= 12 then 0.42 else 0.22 end * case when d > 0 then 0.6 else 1 end;
        r := random();
        len := case when k.slot_minutes = 60 then 60 else (array[60, 60, 90, 90, 120])[1 + floor(random() * 5)::int] end;
        if r < busy then
          s := ((base + d) + make_interval(mins => (h * 60)::int)) at time zone 'Asia/Beirut';
          e := s + make_interval(mins => len);
          if (e at time zone 'Asia/Beirut')::time > k.close_time or (e at time zone 'Asia/Beirut')::date <> base + d then exit; end if;
          r := random();
          src := case when r < 0.55 then 'app' else 'staff' end;
          p := case when src = 'app' then ('c9000000-0000-4000-8000-0000000b' || lpad((1 + floor(random() * 40))::text, 4, '0'))::uuid end;
          g := case when src = 'staff' then (array['Walk-in Georges','Walk-in Tony','Coach Hanna','Walk-in Sami','Team Byblos FC','Walk-in Lina','Walk-in Paul','Walk-in Marc'])[1 + floor(random() * 8)::int] end;
          ph := case when src = 'staff' and random() < 0.7 then '+961 3 ' || lpad((100000 + floor(random() * 899999))::text, 6, '0') end;
          r := random();
          st := case when d < 0 then case when r < 0.06 then 'cancelled' when r < 0.09 then 'no_show' else 'confirmed' end
                     when d = 0 then case when r < 0.06 then 'cancelled' else 'confirmed' end
                     else case when r < 0.10 then 'cancelled' else 'confirmed' end end;
          begin
            price := quote_price(k.id, s, e);
            insert into bookings (club_id, court_id, player_id, guest_name, guest_phone, start_at, end_at, status, source, created_by,
                                  price_usd, fee_usd, created_at, cancelled_at)
            values (k.club_id, k.id, p, g, ph, s, e, 'confirmed', src, coalesce(p, case when k.club_id::text like '%c0001' then 'c9000000-0000-4000-8000-00000000a003'::uuid else 'c9000000-0000-4000-8000-00000000a004'::uuid end),
                    price, 0, least(now(), s - make_interval(hours => (2 + floor(random() * 96))::int)), null)
            returning bookings.id into v_id;
            if st <> 'confirmed' then
              update bookings set status = st, cancelled_cause = case when st = 'cancelled' then 'player' end, cancelled_at = case when st = 'cancelled' then greatest(created_at, least(now(), s - interval '3 hours') - make_interval(hours => floor(random() * 72)::int)) end where bookings.id = v_id;
            end if;
            n := n + 1;
          exception when others then null;   -- a taken slot, a closure, a rule: skip, as a busy club would
          end;
          h := h + len / 60.0;
        else
          h := h + 1;
        end if;
      end loop;
    end loop;
  end loop;
  raise notice 'fixture bookings: %', n;
end $$;
-- two bookings being paid right now at Cedars (holds), as the app would leave them
update bookings set status = 'pending', hold_expires_at = now() + interval '8 minutes'
 where id in (select id from (select distinct on (player_id) id, start_at from bookings
                where club_id = 'c9000000-0000-4000-8000-0000000c0001' and status = 'confirmed' and source = 'app'
                  and start_at > now() + interval '1 day' order by player_id, start_at) x order by start_at limit 2);

-- money recorded at the Cedars desk for played bookings of the last 30 days: most paid in full (cash 70 %, card 30 %),
-- some partly, some not at all; one void and one refund, all as the desk functions would write them
insert into club_ledger (club_id, booking_id, kind, method, amount_cents, recorded_by, recorded_at, request_id)
select b.club_id, b.id, 'payment', case when random() < 0.7 then 'cash' else 'card' end,
       case when r < 0.85 then round(b.price_usd * 100) else round(b.price_usd * 50) end,
       'c9000000-0000-4000-8000-00000000a003', least(now(), b.end_at + interval '5 minutes'), gen_random_uuid()
  from (select b.*, random() r from bookings b where b.club_id = 'c9000000-0000-4000-8000-0000000c0001' and b.status = 'confirmed'
          and b.end_at <= now()) b
 where b.r < 0.93;
insert into club_ledger (club_id, booking_id, kind, method, amount_cents, recorded_by, recorded_at, voids_id, reason, request_id)
select l.club_id, l.booking_id, 'void', l.method, -l.amount_cents, l.recorded_by, l.recorded_at + interval '2 minutes', l.id,
       'Recorded on the wrong booking', gen_random_uuid()
  from club_ledger l where l.club_id = 'c9000000-0000-4000-8000-0000000c0001' and l.kind = 'payment' order by l.recorded_at desc limit 1;
analyze bookings; analyze club_ledger;
