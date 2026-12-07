-- 0129 (number provisional; assigned at integration): availability for the Courts list and the club page without
-- downloading every slot of every club (campaign §6; Aux: 8.8 MB per day at 100 clubs).
-- One authoritative availability rule, used by every reader:
--   day_free_runs(club, date, sport)   internal: per court, each start on the club's grid and the free run from it,
--                                       exactly the rule of club_day_slots since 0039/0078 (same window, grid, hours,
--                                       maximum, the same live bookings, holds and blocks)
--   club_day_slots(...)                 unchanged signature, columns and search (0100's sport and alias clause);
--                                       now built on day_free_runs (old builds keep working)
--   club_slots(club, date, sport)       NEW: one club's free starts, three columns per row (the club page)
--   club_day_summary(... , limit, offset, after) NEW: one row per club for the Courts list, paged (keyset cursor); slots on demand
--   club_day_order(filters)            NEW (§5): the listing's order, frozen once (ids only)
--   club_day_summary_for(filters, ids) NEW (§5): club_day_summary's rows for the next ids of that order (no skip, no repeat
--                                       while clubs change; renamed or moved clubs keep their place)
--   quote_prices(items)                 NEW: many prices in one call; every item priced BY quote_price itself
-- Nothing here books or holds: hold_slot / book_at_desk re-check everything inside their transaction, so a stale answer
-- can only make a tap fail ("slot taken"), never double-book. No caching is introduced.
-- jit = off on these functions: the grid's generate_series has no row estimate, so the planner's cost crosses the JIT
-- threshold and compiling costs ~80 ms per club for a ~5 ms query (measured: perf-results.md). Planning is unaffected.
-- Privacy: every answer is about courts and times; no booking id, player, name, payment, note or match is returned.

create or replace function day_free_runs(p_club uuid, p_date date, p_sport sport default null)
returns table (court_id uuid, court_sort int, start_at timestamptz, minute_of_day int, free_minutes int)
language sql stable security definer set search_path = public set jit = off as $$
  with c as (
    select cl.id, cl.timezone tz, cl.slot_minutes s, cl.min_booking_minutes mn, cl.max_booking_minutes mx, cl.booking_window_days w,
           (extract(epoch from cl.open_time) / 60)::int o, (extract(epoch from cl.close_time) / 60)::int cz
      from clubs cl where cl.id = p_club),
  k as (select k0.id, k0.sort from courts k0, c where k0.club_id = c.id and k0.active and (p_sport is null or k0.sport = p_sport)),
  st as (   -- candidate starts on the club's local grid, inside the booking window (rolling, as hold_slot)
    select m, ((p_date::timestamp + make_interval(mins => m)) at time zone c.tz) t
      from c, generate_series(c.o, c.cz - c.mn, c.s) m),
  st2 as (select st.* from st, c where st.t > now() + interval '5 min' and st.t <= now() + make_interval(days => c.w)),
  occ as (  -- what occupies these courts that day: live bookings and holds, and blocks (fetched once)
    select b.court_id, b.start_at, b.end_at from bookings b
     where b.court_id in (select id from k)
       and b.start_at < (select max(t) from st2) + (select make_interval(mins => mx) from c) and b.end_at > (select min(t) from st2)
       and (b.status = 'confirmed' or (b.status = 'pending' and b.hold_expires_at > now()))
    union all
    select x.court_id, x.start_at, x.end_at from blocks x
     where x.court_id in (select id from k)
       and x.start_at < (select max(t) from st2) + (select make_interval(mins => mx) from c) and x.end_at > (select min(t) from st2)),
  steps as (   -- from each start, the grid steps a booking could extend over (same bounds as the loop of 0039)
    select k.id court, k.sort, st2.m, st2.t, r,
           exists (select 1 from occ o where o.court_id = k.id
                     and o.start_at < st2.t + make_interval(mins => (r + 1) * c.s) and o.end_at > st2.t + make_interval(mins => r * c.s)) busy
      from k cross join st2 cross join c
      cross join lateral generate_series(0, greatest(0, ceil(c.mx::numeric / c.s)::int - 1)) r
     where st2.m + (r + 1) * c.s <= c.cz and r * c.s < c.mx),
  runs as (
    select court, sort, m, t, coalesce(min(r) filter (where busy), count(*)::int) * (select s from c) run
      from steps group by court, sort, m, t)
  select court, sort, t, m, run from runs, c where run >= c.mn
$$;
revoke all on function day_free_runs(uuid, date, sport) from public, anon, authenticated;

-- unchanged contract (columns, order, filters, visibility); one implementation underneath
CREATE OR REPLACE FUNCTION public.club_day_slots(p_date date, p_sport sport DEFAULT NULL::sport, p_governorate text DEFAULT NULL::text, p_district text DEFAULT NULL::text, p_query text DEFAULT NULL::text)
 RETURNS TABLE(club_id uuid, club_name text, slug text, town text, district text, price_from numeric, sports sport[], slot_minutes integer, min_minutes integer, max_minutes integer, service_fee_usd numeric, hold_minutes integer, cancel_cutoff_hours integer, timezone text, court_id uuid, court_name text, court_sport sport, start_at timestamp with time zone, free_minutes integer, is_demo boolean)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' SET jit TO 'off'
AS $function$
  with q as (select nullif(trim(p_query), '') as text),
  cl as (
    select cl.*, tw.name_en as town_name, d.name_en as district_name, g.sort_order gso, d.sort_order dso,
           (select min(pr.price_usd) from price_rules pr where pr.club_id = cl.id) as pf, club_sports(cl.id) as sp
      from clubs cl
      left join towns tw on tw.id = cl.town_id
      left join districts d on d.code = tw.district_code
      left join governorates g on g.code = d.governorate_code, q
     where cl.active and club_visible_to_me(cl.id, cl.is_demo)
       and (p_governorate is null or g.code = p_governorate)
       and (p_district is null or d.code = p_district)
       and (q.text is null or cl.name ilike '%' || q.text || '%' or tw.name_en ilike '%' || q.text || '%' or tw.name_ar like '%' || q.text || '%'
            -- 0100: a sport the club offers, by name or alias ("ping pong")
            or exists (select 1 from courts k2 join sports s2 on s2.code = k2.sport where k2.club_id = cl.id and k2.active and s2.active
                        and (s2.name_en ilike '%' || q.text || '%' or exists (select 1 from unnest(s2.aliases) a where a ilike '%' || q.text || '%'))))
       and p_date >= (now() at time zone cl.timezone)::date
       and p_date <= (now() at time zone cl.timezone)::date + cl.booking_window_days)
  select cl.id, cl.name, cl.slug, cl.town_name, cl.district_name, cl.pf, cl.sp,
         cl.slot_minutes, cl.min_booking_minutes, cl.max_booking_minutes, cl.service_fee_usd, cl.hold_minutes, cl.cancel_cutoff_hours, cl.timezone,
         r.court_id, k.name, k.sport, r.start_at, r.free_minutes, cl.is_demo
    from cl cross join lateral day_free_runs(cl.id, p_date, p_sport) r join courts k on k.id = r.court_id
   order by cl.gso nulls last, cl.dso nulls last, cl.name, cl.id, r.court_sort, r.court_id, r.minute_of_day
$function$;

-- the club page: one club, one day, three small columns per free start
create or replace function club_slots(p_club uuid, p_date date, p_sport sport default null)
returns table (court_id uuid, start_at timestamptz, free_minutes int)
language plpgsql stable security definer set search_path = public set jit = off as $$
declare c clubs%rowtype;
begin
  select * into c from clubs where id = p_club and active;
  if not found or not club_visible_to_me(c.id, c.is_demo) then raise exception 'club_not_found'; end if;
  if p_date is null then raise exception 'bad_date'; end if;
  if p_date < (now() at time zone c.timezone)::date or p_date > (now() at time zone c.timezone)::date + c.booking_window_days then
    return;   -- outside the window: nothing bookable (as club_day_slots)
  end if;
  return query select r.court_id, r.start_at, r.free_minutes from day_free_runs(p_club, p_date, p_sport) r order by r.court_sort, r.court_id, r.minute_of_day;
end $$;
revoke all on function club_slots(uuid, date, sport) from public;
grant execute on function club_slots(uuid, date, sport) to anon, authenticated;

-- the Courts list: one row per club (paged), its facts once, and what is free that day in summary; slots on demand.
-- WS2 (7 Dec): `first_starts` = the club's first three distinct free start times (§5: what a card shows) and `start_times` = how many distinct
-- start times it has (what a list card shows; the rest and the courts behind a time come from club_slots on tap), and a keyset cursor `p_after` = the last club of the previous page.
-- With the cursor, a club published or unpublished between two page requests can no longer make another club appear
-- twice or never (offset paging shifts; availability.sh A22 demonstrates it). Offset stays for old callers.
create or replace function club_day_summary(p_date date, p_sport sport default null, p_governorate text default null,
                                             p_district text default null, p_query text default null,
                                             p_limit int default 50, p_offset int default 0, p_after uuid default null)
returns table (club_id uuid, club_name text, slug text, town text, district text, price_from numeric, sports sport[],
               slot_minutes int, min_minutes int, max_minutes int, service_fee_usd numeric, hold_minutes int,
               cancel_cutoff_hours int, timezone text, is_demo boolean,
               free_starts int, courts_free int, first_free_at timestamptz, longest_free_minutes int, total_clubs int,
               first_starts timestamptz[], start_times int)
language plpgsql stable security definer set search_path = public set jit = off as $$
#variable_conflict use_column
declare big constant int := 2147483647; k_gso int; k_dso int; k_name text; k_id uuid;
begin
  if p_after is not null then
    -- the cursor club's own sort key, read whatever its visibility now (nothing of it is returned)
    select coalesce(g.sort_order, big), coalesce(d.sort_order, big), cl.name, cl.id into k_gso, k_dso, k_name, k_id
      from clubs cl left join towns tw on tw.id = cl.town_id left join districts d on d.code = tw.district_code
      left join governorates g on g.code = d.governorate_code where cl.id = p_after;
    if not found then raise exception 'bad_cursor'; end if;
  end if;
  return query
  with q as (select nullif(trim(p_query), '') as text),
  cl as (
    select cl.*, tw.name_en as town_name, d.name_en as district_name, coalesce(g.sort_order, big) gso, coalesce(d.sort_order, big) dso,
           (select min(pr.price_usd) from price_rules pr where pr.club_id = cl.id) as pf
      from clubs cl
      left join towns tw on tw.id = cl.town_id
      left join districts d on d.code = tw.district_code
      left join governorates g on g.code = d.governorate_code, q
     where cl.active and club_visible_to_me(cl.id, cl.is_demo)
       and (p_sport is null or exists (select 1 from courts k2 where k2.club_id = cl.id and k2.active and k2.sport = p_sport))
       and (p_governorate is null or g.code = p_governorate)
       and (p_district is null or d.code = p_district)
       and (q.text is null or cl.name ilike '%' || q.text || '%' or tw.name_en ilike '%' || q.text || '%' or tw.name_ar like '%' || q.text || '%'
            -- 0100: a sport the club offers, by name or alias ("ping pong")
            or exists (select 1 from courts k2 join sports s2 on s2.code = k2.sport where k2.club_id = cl.id and k2.active and s2.active
                        and (s2.name_en ilike '%' || q.text || '%' or exists (select 1 from unnest(s2.aliases) a where a ilike '%' || q.text || '%'))))
       and p_date >= (now() at time zone cl.timezone)::date
       and p_date <= (now() at time zone cl.timezone)::date + cl.booking_window_days),
  tot as (select count(*)::int n from cl),
  page as (
    select cl.* from cl
     where p_after is null or (cl.gso, cl.dso, cl.name, cl.id) > (k_gso, k_dso, k_name, k_id)
     order by cl.gso, cl.dso, cl.name, cl.id
     limit least(greatest(coalesce(p_limit, 50), 1), 100)
     offset case when p_after is null then greatest(coalesce(p_offset, 0), 0) else 0 end)
  select p.id, p.name, p.slug, p.town_name, p.district_name, p.pf, club_sports(p.id),
         p.slot_minutes, p.min_booking_minutes, p.max_booking_minutes, p.service_fee_usd, p.hold_minutes, p.cancel_cutoff_hours,
         p.timezone, p.is_demo,
         coalesce(s.n, 0)::int, coalesce(s.courts, 0)::int, s.first_at, coalesce(s.longest, 0)::int, (select n from tot),
         coalesce(s.firsts, '{}'), coalesce(s.times, 0)::int
    from page p
    left join lateral (with r as materialized (select * from day_free_runs(p.id, p_date, p_sport))
                       select count(*) n, count(distinct r.court_id) courts, min(r.start_at) first_at, max(r.free_minutes) longest,
                              count(distinct r.start_at) times,
                              (select array_agg(t order by t) from (select distinct r2.start_at t from r r2 order by 1 limit 3) f) firsts
                         from r) s on true
   order by p.gso, p.dso, p.name, p.id;
end $$;
revoke all on function club_day_summary(date, sport, text, text, text, int, int, uuid) from public;
grant execute on function club_day_summary(date, sport, text, text, text, int, int, uuid) to anon, authenticated;

-- §5 (7 Dec): a frozen listing order. Keyset paging (p_after) cannot promise "no club skipped or repeated" when a club
-- CHANGES its place in the order while the list is read (renamed, moved to another town) — the cursor club itself
-- included. So the list is read as a snapshot: club_day_order gives every club the listing would show, in its order,
-- once (ids only: cheap); the pages are then club_day_summary_for(…, next ids). A club renamed or moved keeps its place
-- in this listing; one unpublished, or no longer matching the filters, is left out of the page it would have been on;
-- a club published or added after the order was read is not in this listing (it is in the next one: a refresh). Within
-- one listing nothing is skipped or repeated (integration.sh B4f–B4k). The rows are club_day_summary's, computed the
-- same way, at the moment each page is read (availability and visibility are never frozen).
create or replace function club_day_order(p_date date, p_sport sport default null, p_governorate text default null,
                                          p_district text default null, p_query text default null)
returns table (ids uuid[], total int, as_of timestamptz)
language plpgsql stable security definer set search_path = public set jit = off as $$
declare big constant int := 2147483647;
begin
  return query
  with q as (select nullif(trim(p_query), '') as text),
  cl as (
    select cl.*, tw.name_en as town_name, d.name_en as district_name, coalesce(g.sort_order, big) gso, coalesce(d.sort_order, big) dso,
           (select min(pr.price_usd) from price_rules pr where pr.club_id = cl.id) as pf
      from clubs cl
      left join towns tw on tw.id = cl.town_id
      left join districts d on d.code = tw.district_code
      left join governorates g on g.code = d.governorate_code, q
     where cl.active and club_visible_to_me(cl.id, cl.is_demo)
       and (p_sport is null or exists (select 1 from courts k2 where k2.club_id = cl.id and k2.active and k2.sport = p_sport))
       and (p_governorate is null or g.code = p_governorate)
       and (p_district is null or d.code = p_district)
       and (q.text is null or cl.name ilike '%' || q.text || '%' or tw.name_en ilike '%' || q.text || '%' or tw.name_ar like '%' || q.text || '%'
            -- 0100: a sport the club offers, by name or alias ("ping pong")
            or exists (select 1 from courts k2 join sports s2 on s2.code = k2.sport where k2.club_id = cl.id and k2.active and s2.active
                        and (s2.name_en ilike '%' || q.text || '%' or exists (select 1 from unnest(s2.aliases) a where a ilike '%' || q.text || '%'))))
       and p_date >= (now() at time zone cl.timezone)::date
       and p_date <= (now() at time zone cl.timezone)::date + cl.booking_window_days)
  select coalesce(array_agg(cl.id order by cl.gso, cl.dso, cl.name, cl.id), '{}'), count(*)::int, now() from cl;
end $$;
revoke all on function club_day_order(date, sport, text, text, text) from public;
grant execute on function club_day_order(date, sport, text, text, text) to anon, authenticated;

create or replace function club_day_summary_for(p_date date, p_sport sport, p_governorate text, p_district text, p_query text,
                                                p_ids uuid[])
returns table (club_id uuid, club_name text, slug text, town text, district text, price_from numeric, sports sport[],
               slot_minutes int, min_minutes int, max_minutes int, service_fee_usd numeric, hold_minutes int,
               cancel_cutoff_hours int, timezone text, is_demo boolean,
               free_starts int, courts_free int, first_free_at timestamptz, longest_free_minutes int, total_clubs int,
               first_starts timestamptz[], start_times int)
language plpgsql stable security definer set search_path = public set jit = off as $$
#variable_conflict use_column
declare big constant int := 2147483647;
begin
  if p_ids is null or cardinality(p_ids) > 100 then raise exception 'bad_ids'; end if;
  return query
  with q as (select nullif(trim(p_query), '') as text),
  cl as (
    select cl.*, tw.name_en as town_name, d.name_en as district_name, coalesce(g.sort_order, big) gso, coalesce(d.sort_order, big) dso,
           (select min(pr.price_usd) from price_rules pr where pr.club_id = cl.id) as pf
      from clubs cl
      left join towns tw on tw.id = cl.town_id
      left join districts d on d.code = tw.district_code
      left join governorates g on g.code = d.governorate_code, q
     where cl.active and club_visible_to_me(cl.id, cl.is_demo)
       and (p_sport is null or exists (select 1 from courts k2 where k2.club_id = cl.id and k2.active and k2.sport = p_sport))
       and (p_governorate is null or g.code = p_governorate)
       and (p_district is null or d.code = p_district)
       and (q.text is null or cl.name ilike '%' || q.text || '%' or tw.name_en ilike '%' || q.text || '%' or tw.name_ar like '%' || q.text || '%'
            -- 0100: a sport the club offers, by name or alias ("ping pong")
            or exists (select 1 from courts k2 join sports s2 on s2.code = k2.sport where k2.club_id = cl.id and k2.active and s2.active
                        and (s2.name_en ilike '%' || q.text || '%' or exists (select 1 from unnest(s2.aliases) a where a ilike '%' || q.text || '%'))))
       and p_date >= (now() at time zone cl.timezone)::date
       and p_date <= (now() at time zone cl.timezone)::date + cl.booking_window_days),
  page as (select cl.*, array_position(p_ids, cl.id) pos from cl where cl.id = any(p_ids))
  select p.id, p.name, p.slug, p.town_name, p.district_name, p.pf, club_sports(p.id),
         p.slot_minutes, p.min_booking_minutes, p.max_booking_minutes, p.service_fee_usd, p.hold_minutes, p.cancel_cutoff_hours,
         p.timezone, p.is_demo,
         coalesce(s.n, 0)::int, coalesce(s.courts, 0)::int, s.first_at, coalesce(s.longest, 0)::int, null::int,
         coalesce(s.firsts, '{}'), coalesce(s.times, 0)::int
    from page p
    left join lateral (with r as materialized (select * from day_free_runs(p.id, p_date, p_sport))
                       select count(*) n, count(distinct r.court_id) courts, min(r.start_at) first_at, max(r.free_minutes) longest,
                              count(distinct r.start_at) times,
                              (select array_agg(t order by t) from (select distinct r2.start_at t from r r2 order by 1 limit 3) f) firsts
                         from r) s on true
   order by p.pos;
end $$;
revoke all on function club_day_summary_for(date, sport, text, text, text, uuid[]) from public;
grant execute on function club_day_summary_for(date, sport, text, text, text, uuid[]) to anon, authenticated;


-- many prices in one call (Aux's proposal, mobile/e2e/db/proposals): each item IS quote_price (same rules, visibility
-- and errors); a failing item returns its error instead of failing the batch; at most 400 items
create or replace function quote_prices(p_items jsonb)
returns table (court_id uuid, start_at timestamptz, end_at timestamptz, price numeric, error text)
language plpgsql stable security definer set search_path = public as $$
declare it jsonb;
begin
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'bad_items'; end if;
  if jsonb_array_length(p_items) > 400 then raise exception 'too_many_items'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    court_id := null; start_at := null; end_at := null;   -- never carry the previous item's values into a bad one
    begin
      court_id := (it->>'court')::uuid; start_at := (it->>'start')::timestamptz; end_at := (it->>'end')::timestamptz;
      price := quote_price(court_id, start_at, end_at); error := null;
    exception when others then
      price := null; error := case when sqlstate = 'P0001' then sqlerrm else 'bad_item' end;   -- no internal error text
    end;
    return next;
  end loop;
end $$;
revoke all on function quote_prices(jsonb) from public;
grant execute on function quote_prices(jsonb) to anon, authenticated;
