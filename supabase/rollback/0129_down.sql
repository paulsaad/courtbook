-- Undo 0129 (availability API): back to 0128. One transaction. 0129 stores nothing, so nothing is lost.
-- ORDER (corrected 9 Dec, F-UD1): KEEP the current website and app builds; never roll the website back to a pre-M1 build:
-- after 0126 (M1 restrict) the pre-M1 website must never be served again (its staff tools read the tables directly and lose bookings under 0126). The current website falls back to club_day_slots by itself on PGRST202 (reads only), so the undo breaks no
-- page; a build that needs the new calls shows the older, larger list.
-- club_day_slots is restored to its exact pre-0129 definition (generated from a database migrated to 0128:
-- pg_get_functiondef, 7 Dec), with its grants.
drop function if exists club_day_summary_for(date, sport, text, text, text, uuid[]);
drop function if exists club_day_order(date, sport, text, text, text);
drop function if exists club_day_summary(date, sport, text, text, text, int, int, uuid);
drop function if exists club_slots(uuid, date, sport);
drop function if exists quote_prices(jsonb);
CREATE OR REPLACE FUNCTION public.club_day_slots(p_date date, p_sport sport DEFAULT (NULL::text)::sport, p_governorate text DEFAULT NULL::text, p_district text DEFAULT NULL::text, p_query text DEFAULT NULL::text)
 RETURNS TABLE(club_id uuid, club_name text, slug text, town text, district text, price_from numeric, sports sport[], slot_minutes integer, min_minutes integer, max_minutes integer, service_fee_usd numeric, hold_minutes integer, cancel_cutoff_hours integer, timezone text, court_id uuid, court_name text, court_sport sport, start_at timestamp with time zone, free_minutes integer, is_demo boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare
  c record; k record; day0 timestamp; open_min int; close_min int; m int; t timestamptz; run int; q text := nullif(trim(p_query), '');
begin
  for c in
    select cl.*, tw.name_en as town_name, d.name_en as district_name,
           (select min(pr.price_usd) from price_rules pr where pr.club_id = cl.id) as pf
    from clubs cl
    left join towns tw on tw.id = cl.town_id
    left join districts d on d.code = tw.district_code
    left join governorates g on g.code = d.governorate_code
    where cl.active and club_visible_to_me(cl.id, cl.is_demo)
      and (p_governorate is null or g.code = p_governorate)
      and (p_district is null or d.code = p_district)
      and (q is null or cl.name ilike '%' || q || '%' or tw.name_en ilike '%' || q || '%' or tw.name_ar like '%' || q || '%' or exists (select 1 from courts k2 join sports s2 on s2.code = k2.sport where k2.club_id = cl.id and k2.active and s2.active and (s2.name_en ilike '%' || q || '%' or exists (select 1 from unnest(s2.aliases) a where a ilike '%' || q || '%'))))
      and p_date >= (now() at time zone cl.timezone)::date
      and p_date <= (now() at time zone cl.timezone)::date + cl.booking_window_days
    order by g.sort_order nulls last, d.sort_order nulls last, cl.name
  loop
    day0 := p_date::timestamp;
    open_min := (extract(epoch from c.open_time) / 60)::int;
    close_min := (extract(epoch from c.close_time) / 60)::int;
    for k in select k0.* from courts k0 where k0.club_id = c.id and k0.active and (p_sport is null or k0.sport = p_sport) order by k0.sort loop
      m := open_min;
      while m + c.min_booking_minutes <= close_min loop
        t := (day0 + make_interval(mins => m)) at time zone c.timezone;
        -- same window as hold_slot: start must be <= now() + booking_window_days (rolling, not whole-day)
        if t > now() + interval '5 min' and t <= now() + make_interval(days => c.booking_window_days) then
          -- free run from t, in grid steps, capped at the maximum
          run := 0;
          while m + run + c.slot_minutes <= close_min and run < c.max_booking_minutes loop
            exit when exists (
              select 1 from bookings b where b.court_id = k.id
                and b.start_at < t + make_interval(mins => run + c.slot_minutes) and b.end_at > t + make_interval(mins => run)
                and (b.status = 'confirmed' or (b.status = 'pending' and b.hold_expires_at > now())))
              or exists (
              select 1 from blocks x where x.court_id = k.id
                and x.start_at < t + make_interval(mins => run + c.slot_minutes) and x.end_at > t + make_interval(mins => run));
            run := run + c.slot_minutes;
          end loop;
          if run >= c.min_booking_minutes then
            club_id := c.id; club_name := c.name; slug := c.slug; town := c.town_name; district := c.district_name; price_from := c.pf;
            sports := club_sports(c.id);
            slot_minutes := c.slot_minutes; min_minutes := c.min_booking_minutes; max_minutes := c.max_booking_minutes;
            service_fee_usd := c.service_fee_usd; hold_minutes := c.hold_minutes; cancel_cutoff_hours := c.cancel_cutoff_hours; timezone := c.timezone;
            court_id := k.id; court_name := k.name; court_sport := k.sport; start_at := t; free_minutes := run;
            is_demo := c.is_demo;
            return next;
          end if;
        end if;
        m := m + c.slot_minutes;
      end loop;
    end loop;
  end loop;
end $function$

;
drop function if exists day_free_runs(uuid, date, sport);
revoke all on function club_day_slots(date, sport, text, text, text) from public;
grant execute on function club_day_slots(date, sport, text, text, text) to anon, authenticated, service_role;
