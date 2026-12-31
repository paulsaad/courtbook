-- PROPOSAL for Main (Aux, 7 Dec), on top of 0129 (#327, 58673116): the Courts list card shows the first three free
-- times and "+N more" (approved design 2). club_day_summary returns only first_free_at, so the card would lose two
-- times and its count. Two columns added at the END (existing readers unaffected; the function is dropped and
-- re-created because RETURNS TABLE changes):
--   first_starts     timestamptz[]  the first three DISTINCT free start times (any court), earliest first
--   distinct_starts  int            how many distinct free start times that day (free_starts counts court x start)
-- Same rule (day_free_runs), same filters, order, paging and visibility. Applied ONLY to local stage 080c3x.
drop function if exists club_day_summary(date, sport, text, text, text, int, int);
create or replace function club_day_summary(p_date date, p_sport sport default null, p_governorate text default null,
                                             p_district text default null, p_query text default null,
                                             p_limit int default 50, p_offset int default 0)
returns table (club_id uuid, club_name text, slug text, town text, district text, price_from numeric, sports sport[],
               slot_minutes int, min_minutes int, max_minutes int, service_fee_usd numeric, hold_minutes int,
               cancel_cutoff_hours int, timezone text, is_demo boolean,
               free_starts int, courts_free int, first_free_at timestamptz, longest_free_minutes int, total_clubs int,
               first_starts timestamptz[], distinct_starts int)
language sql stable security definer set search_path = public set jit = off as $$
  with q as (select nullif(trim(p_query), '') as text),
  cl as (
    select cl.*, tw.name_en as town_name, d.name_en as district_name, g.sort_order gso, d.sort_order dso,
           (select min(pr.price_usd) from price_rules pr where pr.club_id = cl.id) as pf
      from clubs cl
      left join towns tw on tw.id = cl.town_id
      left join districts d on d.code = tw.district_code
      left join governorates g on g.code = d.governorate_code, q
     where cl.active and club_visible_to_me(cl.id, cl.is_demo)
       and (p_sport is null or exists (select 1 from courts k where k.club_id = cl.id and k.active and k.sport = p_sport))
       and (p_governorate is null or g.code = p_governorate)
       and (p_district is null or d.code = p_district)
       and (q.text is null or cl.name ilike '%' || q.text || '%' or tw.name_en ilike '%' || q.text || '%' or tw.name_ar like '%' || q.text || '%'
            -- 0100: a sport the club offers, by name or alias ("ping pong")
            or exists (select 1 from courts k2 join sports s2 on s2.code = k2.sport where k2.club_id = cl.id and k2.active and s2.active
                        and (s2.name_en ilike '%' || q.text || '%' or exists (select 1 from unnest(s2.aliases) a where a ilike '%' || q.text || '%'))))
       and p_date >= (now() at time zone cl.timezone)::date
       and p_date <= (now() at time zone cl.timezone)::date + cl.booking_window_days),
  page as (
    select cl.*, count(*) over () as total from cl
     order by cl.gso nulls last, cl.dso nulls last, cl.name, cl.id
     limit least(greatest(coalesce(p_limit, 50), 1), 100) offset greatest(coalesce(p_offset, 0), 0))
  select p.id, p.name, p.slug, p.town_name, p.district_name, p.pf, club_sports(p.id),
         p.slot_minutes, p.min_booking_minutes, p.max_booking_minutes, p.service_fee_usd, p.hold_minutes, p.cancel_cutoff_hours,
         p.timezone, p.is_demo,
         coalesce(s.n, 0)::int, coalesce(s.courts, 0)::int, s.first_at, coalesce(s.longest, 0)::int, p.total::int,
         coalesce(s.fs, '{}'), coalesce(s.ds, 0)::int
    from page p
    left join lateral (select count(*) n, count(distinct r.court_id) courts, min(r.start_at) first_at, max(r.free_minutes) longest,
                              (array_agg(distinct r.start_at order by r.start_at))[1:3] fs, count(distinct r.start_at) ds
                         from day_free_runs(p.id, p_date, p_sport) r) s on true
   order by p.gso nulls last, p.dso nulls last, p.name, p.id
$$;
revoke all on function club_day_summary(date, sport, text, text, text, int, int) from public;
grant execute on function club_day_summary(date, sport, text, text, text, int, int) to anon, authenticated;

