-- WS5 (0.9.0 overnight): SYNTHETIC clubs for the map previews, on the LOCAL disposable API database only
-- (courtbook_api, built by e2e/db/build.sh). Never loaded anywhere else. Triggers are bypassed for this local copy
-- (session_replication_role) so the preview can show published clubs without owners, approvals and photos.
do $$ begin if current_database() <> 'courtbook_api' then raise exception 'map-seed.sql: local preview database only'; end if; end $$;
set session_replication_role = replica;
with c(n, name, slug, lat, lng, sports) as (values
  (1, 'Batroun Beach Padel', 'pv-batroun', 34.2553, 35.6581, '{padel}'),
  (2, 'Jbeil Tennis Club', 'pv-jbeil', 34.1230, 35.6519, '{tennis,padel}'),
  (3, 'Jounieh Sports Centre', 'pv-jounieh', 33.9808, 35.6178, '{padel,squash}'),
  (4, 'Achrafieh Padel', 'pv-achrafieh', 33.8869, 35.5208, '{padel}'),
  (5, 'Hamra Squash House', 'pv-hamra', 33.8960, 35.4830, '{squash}'),
  (6, 'Verdun Courts', 'pv-verdun', 33.8820, 35.4860, '{tennis}'),
  (7, 'نادي طرابلس للتنس', 'pv-tripoli-ar', 34.4367, 35.8497, '{tennis}'),
  (8, 'Zahle Valley Sports', 'pv-zahle', 33.8463, 35.9020, '{padel,tennis}'),
  (9, 'Saida Seaside Club', 'pv-saida', 33.5630, 35.3688, '{padel}'),
  (10, 'Broummana Hills Padel', 'pv-broummana', 33.8829, 35.6206, '{padel}'),
  (11, 'Broummana Hills Tennis', 'pv-broummana-t', 33.8829, 35.6206, '{tennis}'),     -- same point as 10
  (12, 'Fully Booked Arena', 'pv-full', 33.9000, 35.5500, '{padel}'),
  (13, 'Ehden Mountain Club', 'pv-ehden', null, null, '{tennis}'))                        -- no map point yet
insert into clubs (id, name, slug, timezone, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes,
                   booking_window_days, is_demo, payment_mode, active, lat, lng, address, approved_at)
select ('7e570000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, name, slug, 'Asia/Beirut', 30, 6, '07:00', '23:59', 60, 120, 14, false, 'at_desk', true, lat, lng, 'Preview address', now()
  from c on conflict do nothing;
insert into courts (id, club_id, name, sport, surface, sort)
select ('7e570000-0000-4000-8000-0000' || lpad(n::text, 2, '0') || lpad(k::text, 6, '0'))::uuid, ('7e570000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       initcap(s) || ' ' || k, s, 'hard', k
  from (values (1),(2),(3),(4),(5),(6),(7),(8),(9),(10),(11),(12),(13)) v(n)
  cross join lateral (select unnest(case n when 2 then '{tennis,padel}'::text[] when 3 then '{padel,squash}' when 5 then '{squash}' when 6 then '{tennis}' when 7 then '{tennis}' when 8 then '{padel,tennis}' when 11 then '{tennis}' when 13 then '{tennis}' else '{padel}' end) s) sp
  cross join generate_series(1, 2) k
on conflict do nothing;
insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label)
select ('7e570000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, null, 127, '07:00', '23:59', 20 + n * 2, 'all day' from generate_series(1, 13) n;
-- the fully booked arena: every court blocked for the next 15 days
insert into blocks (club_id, court_id, start_at, end_at, reason)
select k.club_id, k.id, date_trunc('day', now()) - interval '1 day', date_trunc('day', now()) + interval '16 days', 'preview: fully booked'
  from courts k where k.club_id = '7e570000-0000-4000-8000-000000000012';
set session_replication_role = origin;
