-- Synthetic clubs for availability tests and measurements (campaign §6). Test databases only.
-- :clubs clubs numbered from :first, 6 courts each (padel, tennis, squash mixed), varied grids, hours, durations and windows; bookings
-- (confirmed, live holds, expired holds, cancelled) and blocks over the next 4 days; deterministic (setseed).
select setseed(0.42);
insert into auth.users (id, phone) values ('5e000000-0000-4000-8000-000000000001', '+96170999001') on conflict do nothing;
insert into clubs (name, slug, timezone, slot_minutes, open_time, close_time, min_booking_minutes, max_booking_minutes,
                   booking_window_days, cancel_cutoff_hours, payment_mode, active)
select 'Synth ' || lpad(n::text, 4, '0'), 'synth-' || n, 'Asia/Beirut',
       case when n % 5 = 0 then 60 else 30 end,
       (case n % 3 when 0 then '07:00' when 1 then '08:00' else '09:30' end)::time,
       (case n % 4 when 0 then '22:00' when 1 then '23:00' when 2 then '23:30' else '21:00' end)::time,
       case when n % 5 = 0 then 60 else (array[60, 60, 90])[1 + n % 3] end,
       case when n % 7 = 0 then 120 else 180 end, 14, 6, 'at_desk', true
  from generate_series(:first, :first + :clubs - 1) n;
insert into courts (club_id, name, sport, sort, active)
select c.id, 'S' || k, (array['padel', 'padel', 'tennis', 'padel', 'squash', 'tennis'])[k]::sport, k, k <> 6 or (c.slug::text like '%3')
  from clubs c, generate_series(1, 6) k where c.slug like 'synth-%' and substring(c.slug from 7)::int >= :first;
insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label)
select c.id, null::uuid, 127, '00:00'::time, '17:00'::time, 20 + (abs(hashtext(c.slug)) % 4) * 5, 'day' from clubs c where c.slug like 'synth-%' and substring(c.slug from 7)::int >= :first
union all
select c.id, null::uuid, 127, '17:00'::time, '23:59'::time, 30 + (abs(hashtext(c.slug)) % 4) * 5, 'evening' from clubs c where c.slug like 'synth-%' and substring(c.slug from 7)::int >= :first;
-- occupancy: about 40% of each court-day, in 60-120 min bookings on the club's grid, written directly (test data)
insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, hold_expires_at, price_usd, fee_usd)
select c.id, k.id, s, s + make_interval(mins => d),
       (array['confirmed', 'confirmed', 'confirmed', 'pending', 'pending', 'cancelled'])[1 + (abs(hashtext(k.id::text || g)) % 6)]::booking_status,
       'staff', 'Synthetic Guest Name', now() + case when g % 2 = 0 then interval '10 minutes' else interval '-10 minutes' end, 25, 0
  from clubs c join courts k on k.club_id = c.id
  cross join generate_series(0, 3) day
  cross join generate_series(0, 4) g
  cross join lateral (select ((current_date + day)::timestamp + c.open_time + make_interval(mins => g * 180 + (abs(hashtext(k.id::text || day)) % 3) * c.slot_minutes)) at time zone c.timezone s,
                             least(c.max_booking_minutes, c.min_booking_minutes * (1 + abs(hashtext(k.id::text || g || day)) % 2)) d) x
 where c.slug like 'synth-%' and substring(c.slug from 7)::int >= :first and k.active and random() < 0.75
   and x.s + make_interval(mins => x.d) <= ((current_date + day)::timestamp + c.close_time) at time zone c.timezone
on conflict do nothing;
insert into blocks (club_id, court_id, start_at, end_at, reason, created_by)
select c.id, k.id, ((current_date + 1)::timestamp + time '12:00') at time zone c.timezone, ((current_date + 1)::timestamp + time '13:30') at time zone c.timezone, 'maintenance', '5e000000-0000-4000-8000-000000000001'
  from clubs c join courts k on k.club_id = c.id where c.slug like 'synth-%' and substring(c.slug from 7)::int >= :first and k.sort = 2 and random() < 0.3
   and not exists (select 1 from bookings b where b.court_id = k.id and b.status in ('confirmed', 'pending')
                     and b.start_at < ((current_date + 1)::timestamp + time '13:30') at time zone c.timezone
                     and b.end_at > ((current_date + 1)::timestamp + time '12:00') at time zone c.timezone)
on conflict do nothing;
