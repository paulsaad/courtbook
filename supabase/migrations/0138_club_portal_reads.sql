-- DRAFT 0142 — club portal reads (0.9.0, Track B). NOT in supabase/migrations: local databases only
-- (supabase/tests/club090/build.sh), after drafts 0140 (roles) and 0141 (money). One authoritative implementation of
-- the figures the website and the app show; neither client computes them (contract: docs/club/090/13-CONTRACTS.md).
--
-- Every function: SECURITY DEFINER, fixed search_path, refuses visitors, and checks the caller's rank in THAT club
-- (club_rank_at_least, 0140) before reading anything; a club id the caller is not a member of answers 'forbidden',
-- never another club's rows. Read only (stable). Money appears only from the club ledger (0141): figures that were never
-- recorded are reported as not recorded, never estimated.

-- ------------------------------------------------------------------ the clubs I may manage
create or replace function my_clubs()
returns table (club_id uuid, slug text, name text, role text, rank int, timezone text, payment_mode text, published boolean, is_demo boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.slug, c.name, s.role, rank_of(s.role), c.timezone, c.payment_mode::text, c.active, c.is_demo
    from club_staff s join clubs c on c.id = s.club_id
   where s.profile_id = auth.uid()
     and not club_powers_barred(auth.uid())   -- review of #458 (Aux, 13 Dec): an account under closure or suspended lists no
                                              -- club, so an open desk closes and drops what it loaded; restored on unsuspend
   order by c.name
$$;
revoke all on function my_clubs() from public, anon;
grant execute on function my_clubs() to authenticated;
-- The same rule for the person's own membership rows read directly (the website's "you are not staff" checks read
-- club_staff): club_rank_at_least already admits a non-barred member to their own club (and an admin), and is false for a
-- barred account and on a retired device-test fixture, so the separate "own row" alternative is dropped.
drop policy if exists "club_staff: read" on club_staff;
create policy "club_staff: read" on club_staff for select using (club_rank_at_least(club_id, 1));

-- C6 (10 Dec): every club read filters bookings by club and time, in every status; the existing indexes are per court
-- and partial (confirmed/pending). Plain CREATE INDEX: bookings is small (a brief write lock at apply time).
create index if not exists bookings_club_start_idx on bookings (club_id, start_at);

-- ------------------------------------------------------------------ helpers
-- the club's open interval on a local day, as a timestamptz range
create or replace function club_open_range(p_club uuid, p_day date) returns tstzrange
language sql stable security definer set search_path = public as $$
  select tstzrange((p_day + c.open_time) at time zone c.timezone, (p_day + c.close_time) at time zone c.timezone, '[)')
    from clubs c where c.id = p_club
$$;
revoke all on function club_open_range(uuid, date) from public, anon, authenticated;
-- WS3 O1 (10 Dec night): the club's OPEN HOURS on a local day, as a multirange. Here the club's single pair; draft 0143
-- replaces this function (same signature) with that day's own intervals (several a day, or none on a closed date). Every
-- available-time figure reads it; every booking COUNT reads the whole local day (club_day_range): a booking kept outside
-- new hours is still a booking of that day.
create or replace function club_open_hours(p_club uuid, p_day date) returns tstzmultirange
language sql stable security definer set search_path = public as $$
  select tstzmultirange(club_open_range(p_club, p_day)) $$;
revoke all on function club_open_hours(uuid, date) from public, anon, authenticated;
create or replace function club_day_range(p_club uuid, p_day date) returns tstzrange
language sql stable security definer set search_path = public as $$
  select tstzrange(p_day::timestamp at time zone c.timezone, (p_day + 1)::timestamp at time zone c.timezone, '[)') from clubs c where c.id = p_club $$;
revoke all on function club_day_range(uuid, date) from public, anon, authenticated;

-- minutes of a range (0 for empty or null)
create or replace function range_minutes(r tstzrange) returns numeric language sql immutable as $$
  select case when r is null or isempty(r) then 0 else extract(epoch from (upper(r) - lower(r))) / 60 end
$$;
revoke all on function range_minutes(tstzrange) from public, anon, authenticated;
create or replace function mr_minutes(r tstzmultirange) returns numeric language sql immutable as $$
  select coalesce(sum(range_minutes(x)), 0) from unnest(r) x
$$;
revoke all on function mr_minutes(tstzmultirange) from public, anon, authenticated;

-- per court and local day: open minutes, minutes closed by blocks inside the hours, minutes booked (confirmed or no-show,
-- inside the hours and never inside a block: the database forbids a booking under a block), and minutes still being paid
create or replace function club_court_days(p_club uuid, p_from date, p_to date)
returns table (day date, court_id uuid, sport text, open_min numeric, closed_min numeric, booked_min numeric, held_min numeric,
               bookings int, cancelled int, no_shows int, walk_ins int, app_bookings int)
language sql stable security definer set search_path = public as $$
  -- C6 (10 Dec): set-based. The club's bookings and blocks in the period are read ONCE (bookings_club_start_idx), then
  -- matched to each court-day; the first version ran 7 subqueries per court-day against partial indexes that cannot
  -- serve 'no_show' or 'cancelled' (93 days: 17 s). Same answers: perf.sh compares both on every range it tries.
  with d as (select g::date as day, club_open_hours(p_club, g::date) as open_r, club_day_range(p_club, g::date) as day_r
               from generate_series(p_from, p_to, interval '1 day') g),
       k as (select id, sport::text as sport from courts where club_id = p_club and active),
       w as (select tstzrange(min(lower(day_r)), max(upper(day_r))) as span from d),
       bx as materialized (select b.court_id, b.period, b.start_at, b.status, b.source from bookings b, w
                            where b.club_id = p_club and b.start_at < upper(w.span) + interval '1 day'
                              and b.start_at > lower(w.span) - interval '1 day' and b.period && w.span),
       bl as materialized (select b.court_id, b.period from blocks b join k on k.id = b.court_id, w where b.period && w.span)
  select d.day, k.id, k.sport, mr_minutes(d.open_r),
         coalesce((select sum(mr_minutes(tstzmultirange(b.period) * d.open_r)) from bl b where b.court_id = k.id and b.period && d.open_r), 0),
         coalesce(a.booked, 0), coalesce(a.held, 0),
         coalesce(a.n, 0), coalesce(a.cn, 0), coalesce(a.ns, 0), coalesce(a.wi, 0), coalesce(a.ap, 0)
    from d cross join k
    left join lateral (
      select sum(mr_minutes(tstzmultirange(x.period) * d.open_r)) filter (where x.status in ('confirmed', 'no_show') and x.period && d.open_r) as booked,
             sum(mr_minutes(tstzmultirange(x.period) * d.open_r)) filter (where x.status = 'pending' and x.period && d.open_r) as held,
             (count(*) filter (where x.start_at <@ d.day_r and x.status in ('confirmed', 'no_show')))::int as n,
             (count(*) filter (where x.start_at <@ d.day_r and x.status = 'cancelled'))::int as cn,
             (count(*) filter (where x.start_at <@ d.day_r and x.status = 'no_show'))::int as ns,
             (count(*) filter (where x.start_at <@ d.day_r and x.status in ('confirmed', 'no_show') and x.source = 'staff'))::int as wi,
             (count(*) filter (where x.start_at <@ d.day_r and x.status in ('confirmed', 'no_show') and x.source = 'app'))::int as ap
        from bx x where x.court_id = k.id and (x.period && d.open_r or x.start_at <@ d.day_r)) a on true
$$;
revoke all on function club_court_days(uuid, date, date) from public, anon, authenticated;

-- ------------------------------------------------------------------ the overview (receptionist and up)
-- Definitions (also in 13-CONTRACTS.md §2):
--   courts_active      active courts;
--   closed_now         active courts under a block at this moment;
--   occupied_now       active courts with a confirmed booking at this moment (not closed);
--   free_now           active − closed_now − occupied_now;
--   today.*            bookings whose START is on the club's local day (confirmed, being paid, cancelled; walk-in = staff);
--   occupancy_today    booked minutes ÷ (open minutes − closed minutes), active courts, inside the hours, whole day;
--   upcoming_7d        confirmed bookings starting from now to 7 days ahead;
--   attention          the desk's open items: bookings being paid now, bookings that ended today without a recorded
--                      outcome are NOT invented here (no such state exists); only facts that exist are listed;
--   money              manager and owner only (#366 F14: receptionists see none); from the club ledger only:
--                      'not_recorded' while the club has never recorded a payment in MatchSlot (decision RM0 open).
create or replace function club_overview(p_club uuid, p_day date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c clubs%rowtype; v_day date; v_now timestamptz := now(); r jsonb; v_rank int; open_r tstzmultirange; day_r tstzrange; m jsonb;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into c from clubs where id = p_club;
  if not found or not club_rank_at_least(p_club, 1) then raise exception 'forbidden'; end if;
  v_rank := club_rank(p_club);
  v_day := coalesce(p_day, (v_now at time zone c.timezone)::date);
  open_r := club_open_hours(p_club, v_day); day_r := club_day_range(p_club, v_day);
  select jsonb_build_object(
      'courts_active', count(*),
      'closed_now', count(*) filter (where exists (select 1 from blocks b where b.court_id = k.id and b.period @> v_now)),
      'occupied_now', count(*) filter (where not exists (select 1 from blocks b where b.court_id = k.id and b.period @> v_now)
                                         and exists (select 1 from bookings x where x.court_id = k.id and x.status = 'confirmed' and x.period @> v_now)))
    into r from courts k where k.club_id = p_club and k.active;
  r := r || jsonb_build_object('free_now', (r->>'courts_active')::int - (r->>'closed_now')::int - (r->>'occupied_now')::int);
  r := r || jsonb_build_object(
    'v', 1, 'club_id', c.id, 'name', c.name, 'timezone', c.timezone, 'day', v_day, 'as_of', v_now,
    'open_time', to_char(c.open_time, 'HH24:MI'), 'close_time', to_char(c.close_time, 'HH24:MI'),
    -- WS10 (10 Dec night): the day's own open hours, in order (empty on a closed date). open_time/close_time stay the
    -- club's single pair for older pages.
    'hours_today', (select coalesce(jsonb_agg(jsonb_build_object('open', to_char(lower(x) at time zone c.timezone, 'HH24:MI'),
                                   'close', case when upper(x) = (v_day + 1)::timestamp at time zone c.timezone then '24:00'
                                                 else to_char(upper(x) at time zone c.timezone, 'HH24:MI') end) order by lower(x)), '[]'::jsonb)
                      from unnest(open_r) x),
    'is_open_now', open_r @> v_now and v_day = (v_now at time zone c.timezone)::date,
    'rank', v_rank, 'role', (select role from club_staff where club_id = p_club and profile_id = auth.uid()),
    'today', (select jsonb_build_object(
                'confirmed', count(*) filter (where x.status in ('confirmed', 'no_show')),
                'walk_ins', count(*) filter (where x.status in ('confirmed', 'no_show') and x.source = 'staff'),
                'app', count(*) filter (where x.status in ('confirmed', 'no_show') and x.source = 'app'),
                'being_paid', count(*) filter (where x.status = 'pending'),
                'cancelled', count(*) filter (where x.status = 'cancelled'),
                'no_shows', count(*) filter (where x.status = 'no_show'),
                'still_to_come', count(*) filter (where x.status = 'confirmed' and x.start_at > v_now))
              from bookings x where x.club_id = p_club and x.start_at >= lower(day_r) and x.start_at < upper(day_r)),   -- WS17: index-bounded
    'closures_today', (select count(*) from blocks b join courts k on k.id = b.court_id
                        where k.club_id = p_club and b.period && open_r),
    'upcoming_7d', (select count(*) from bookings x where x.club_id = p_club and x.status = 'confirmed'
                     and x.start_at >= v_now and x.start_at < v_now + interval '7 days'),
    'occupancy_today', (select jsonb_build_object('booked_min', coalesce(sum(booked_min), 0),
                                                  'available_min', coalesce(sum(open_min - closed_min), 0),
                                                  'ratio', case when coalesce(sum(open_min - closed_min), 0) > 0
                                                                then round(sum(booked_min) / sum(open_min - closed_min), 4) end)
                          from club_court_days(p_club, v_day, v_day)),
    'recent', (select coalesce(jsonb_agg(t.e order by t.at desc), '[]'::jsonb) from (
                 select u.e, u.at from (
                   select jsonb_build_object('booking_id', x.id, 'event', 'booked', 'at', x.created_at, 'start_at', x.start_at,
                                             'court', k.name, 'source', x.source, 'status', x.status,
                                             'customer', coalesce(p.name, x.guest_name)) as e, x.created_at as at
                     from bookings x join courts k on k.id = x.court_id left join profiles p on p.id = x.player_id
                    where x.club_id = p_club and x.created_at > v_now - interval '2 days' and x.status <> 'expired'
                   union all
                   select jsonb_build_object('booking_id', x.id, 'event', 'cancelled', 'at', x.cancelled_at, 'start_at', x.start_at,
                                             'court', k.name, 'source', x.source, 'status', x.status,
                                             'customer', coalesce(p.name, x.guest_name)), x.cancelled_at
                     from bookings x join courts k on k.id = x.court_id left join profiles p on p.id = x.player_id
                    where x.club_id = p_club and x.cancelled_at > v_now - interval '2 days') u
                 order by u.at desc limit 12) t));
  -- money: manager (today) and owner; from the ledger only
  -- WS3 (review round 2): a manager asking for an old day got its money (p_day is the caller's): the D-M1 window applies
  if v_rank >= 2 and not club_money_day_visible(p_club, v_day) then
    r := r || jsonb_build_object('money', jsonb_build_object('state', 'outside_money_window'));
  elsif v_rank >= 2 then
    if not exists (select 1 from club_ledger l where l.club_id = p_club) then
      m := jsonb_build_object('state', 'not_recorded');
    else
      select jsonb_build_object('state', 'recorded', 'currency', 'USD',
               'cash_cents', coalesce(sum(case when l.method = 'cash' then l.amount_cents end) filter (where l.kind in ('payment', 'void')), 0),
               'card_cents', coalesce(sum(case when l.method = 'card' then l.amount_cents end) filter (where l.kind in ('payment', 'void')), 0),
               'refunded_cents', coalesce(sum(l.amount_cents) filter (where l.kind = 'refund'), 0))
        into m from club_ledger l
       where l.club_id = p_club and l.recorded_at >= v_day::timestamp at time zone c.timezone and l.recorded_at < (v_day + 1)::timestamp at time zone c.timezone;   -- WS17
      m := m || jsonb_build_object('outstanding_today_cents',
             (select coalesce(sum(bm.outstanding_cents), 0) from bookings x cross join lateral booking_money(x.id) bm
               where x.club_id = p_club and x.start_at >= lower(day_r) and x.start_at < upper(day_r) and x.end_at <= v_now and x.status in ('confirmed', 'no_show')));
    end if;
    r := r || jsonb_build_object('money', m);
  else
    r := r || jsonb_build_object('money', jsonb_build_object('state', 'not_permitted'));
  end if;
  return r;
end $$;
revoke all on function club_overview(uuid, date) from public, anon;
grant execute on function club_overview(uuid, date) to authenticated;

-- ------------------------------------------------------------------ usage report (manager and up), money separately
-- One row per day (and per court / sport / hour in the other sections). Occupancy = booked ÷ (open − closed), whole
-- days, active courts as they are today (a court made inactive since is not counted: stated in the contract). Days after
-- today are marked 'ahead': their bookings are reservations, not played time. No money here: money comes from
-- club_period_report (0141), which applies the owner/manager date ranges.
create or replace function club_usage_report(p_club uuid, p_from date, p_to date, p_court uuid default null, p_sport text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c clubs%rowtype; v_today date; r jsonb;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into c from clubs where id = p_club;
  if not found or not club_rank_at_least(p_club, 2) then raise exception 'forbidden'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'bad_range'; end if;
  if p_to - p_from > 92 then raise exception 'range_too_long'; end if;
  if p_court is not null and not exists (select 1 from courts where id = p_court and club_id = p_club) then raise exception 'forbidden'; end if;
  v_today := (now() at time zone c.timezone)::date;
  with cd as (select * from club_court_days(p_club, p_from, p_to) x
               where (p_court is null or x.court_id = p_court) and (p_sport is null or x.sport = p_sport))
  select jsonb_build_object(
    'v', 1, 'club_id', p_club, 'from', p_from, 'to', p_to, 'court', p_court, 'sport', p_sport, 'today', v_today,
    'totals', (select jsonb_build_object('bookings', coalesce(sum(bookings), 0), 'cancelled', coalesce(sum(cancelled), 0),
                 'no_shows', coalesce(sum(no_shows), 0), 'walk_ins', coalesce(sum(walk_ins), 0), 'app', coalesce(sum(app_bookings), 0),
                 'booked_min', coalesce(sum(booked_min), 0), 'available_min', coalesce(sum(open_min - closed_min), 0),
                 'closed_min', coalesce(sum(closed_min), 0),
                 'occupancy', case when sum(open_min - closed_min) > 0 then round(sum(booked_min) / sum(open_min - closed_min), 4) end)
               from cd),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'ahead', day > v_today, 'bookings', b, 'cancelled', cn,
               'booked_min', bm, 'available_min', am,
               'occupancy', case when am > 0 then round(bm / am, 4) end) order by day), '[]')
             from (select day, sum(bookings) b, sum(cancelled) cn, sum(booked_min) bm, sum(open_min - closed_min) am from cd group by day) t),
    'courts', (select coalesce(jsonb_agg(jsonb_build_object('court_id', court_id, 'name', k.name, 'sport', k.sport, 'bookings', b,
               'booked_min', bm, 'available_min', am, 'occupancy', case when am > 0 then round(bm / am, 4) end) order by k.sort, k.name), '[]')
             from (select court_id, sum(bookings) b, sum(booked_min) bm, sum(open_min - closed_min) am from cd group by court_id) t
             join courts k on k.id = t.court_id),
    'sports', (select coalesce(jsonb_agg(jsonb_build_object('sport', sport, 'bookings', b, 'booked_min', bm, 'available_min', am,
               'occupancy', case when am > 0 then round(bm / am, 4) end) order by sport), '[]')
             from (select sport, sum(bookings) b, sum(booked_min) bm, sum(open_min - closed_min) am from cd group by sport) t),
    'hours', (with ks as (select k.id from courts k where k.club_id = p_club and k.active and (p_court is null or k.id = p_court)
                               and (p_sport is null or k.sport::text = p_sport)),
                   dd as materialized (select g::date as day, club_open_hours(p_club, g::date) as open_r from generate_series(p_from, p_to, interval '1 day') g),
                   -- every open hour of every day and court (C6: pure arithmetic, no table read per hour)
                   hr as (select dd.day, h, ks.id as court_id,
                                 tstzmultirange(tstzrange((dd.day + make_time(h, 0, 0)) at time zone c.timezone,
                                           (dd.day + make_time(h, 0, 0) + interval '1 hour') at time zone c.timezone)) * dd.open_r as hr0
                            from dd cross join generate_series(0, 23) h cross join ks),
                   span as (select tstzrange(min(lower(hr0)), max(upper(hr0))) s from hr where not isempty(hr0)),
                   bx as materialized (select x.court_id, x.period from bookings x, span
                                        where x.club_id = p_club and x.court_id in (select id from ks)
                                          and x.status in ('confirmed', 'no_show') and x.period && span.s
                                          and x.start_at > lower(span.s) - interval '1 day' and x.start_at < upper(span.s)),
                   -- each booking cut into the local clock hours it touches (a booking is a few hours: a few rows each)
                   bh as (select extract(hour from hs)::int as h,
                                 mr_minutes(tstzmultirange(x.period * tstzrange(hs at time zone c.timezone, (hs + interval '1 hour') at time zone c.timezone))
                                               * dd.open_r) as m                -- the day's open hours, read once per day (dd)
                            from bx x
                           cross join lateral generate_series(date_trunc('hour', lower(x.period) at time zone c.timezone),
                                                              (upper(x.period) at time zone c.timezone) - interval '1 microsecond',
                                                              interval '1 hour') hs
                            join dd on dd.day = hs::date),
                   bl as materialized (select b.court_id, b.period from blocks b, span where b.court_id in (select id from ks) and b.period && span.s),
                   av as (select h, sum(mr_minutes(hr0) - coalesce((select sum(mr_minutes(tstzmultirange(b.period) * hr0)) from bl b
                                                                       where b.court_id = hr.court_id and b.period && hr0), 0)) am
                            from hr where not isempty(hr0) group by h)
              select coalesce(jsonb_agg(jsonb_build_object('hour', av.h, 'booked_min', coalesce(bk.bm, 0), 'available_min', av.am,
                       'occupancy', case when av.am > 0 then round(coalesce(bk.bm, 0) / av.am, 4) end) order by av.h), '[]')
                from av left join (select h, sum(m) bm from bh group by h) bk on bk.h = av.h)
  ) into r;
  return r;
end $$;
revoke all on function club_usage_report(uuid, date, date, uuid, text) from public, anon;
grant execute on function club_usage_report(uuid, date, date, uuid, text) to authenticated;

-- ------------------------------------------------------------------ customers (receptionist and up)
-- The club's own customers: players who booked at THIS club and walk-in names the desk entered here. Contact details
-- exactly as club_booking_contacts already gives the desk (the player's phone, or the walk-in's). Nothing about other
-- clubs. Search by name or phone; at most 200 rows.
create or replace function club_customers(p_club uuid, p_search text default null, p_limit int default 50)
returns table (customer_key text, kind text, name text, phone text, bookings int, upcoming int, cancelled int, no_shows int,
               last_visit timestamptz, next_visit timestamptz, booked_min numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not club_rank_at_least(p_club, 1) then raise exception 'forbidden'; end if;
  return query
  with x as (
    select b.*, case when b.player_id is not null then 'player:' || b.player_id
                     else 'guest:' || lower(btrim(coalesce(b.guest_name, ''))) || '|' || regexp_replace(coalesce(b.guest_phone, ''), '\D', '', 'g') end as k,
           case when b.player_id is not null then 'player' else 'walk_in' end as kd,
           coalesce(p.name, b.guest_name) as nm, coalesce(p.phone, b.guest_phone) as ph
      from bookings b left join profiles p on p.id = b.player_id
     where b.club_id = p_club and b.status in ('confirmed', 'no_show', 'cancelled')
       and (b.player_id is not null or b.guest_name is not null))
  select x.k, min(x.kd), max(x.nm), max(x.ph),
         (count(*) filter (where x.status in ('confirmed', 'no_show')))::int,
         (count(*) filter (where x.status = 'confirmed' and x.start_at > now()))::int,
         (count(*) filter (where x.status = 'cancelled'))::int,
         (count(*) filter (where x.status = 'no_show'))::int,
         max(x.start_at) filter (where x.status in ('confirmed', 'no_show') and x.start_at <= now()),
         min(x.start_at) filter (where x.status = 'confirmed' and x.start_at > now()),
         coalesce(sum(range_minutes(x.period)) filter (where x.status in ('confirmed', 'no_show')), 0)
    from x
   where p_search is null or btrim(p_search) = ''
      or x.nm ilike '%' || btrim(p_search) || '%'
      or (length(regexp_replace(p_search, '\D', '', 'g')) >= 3 and regexp_replace(coalesce(x.ph, ''), '\D', '', 'g') like '%' || regexp_replace(p_search, '\D', '', 'g') || '%')
   group by x.k
   order by max(x.start_at) desc nulls last
   limit least(greatest(coalesce(p_limit, 50), 1), 200);
end $$;
revoke all on function club_customers(uuid, text, int) from public, anon;
grant execute on function club_customers(uuid, text, int) to authenticated;

-- ------------------------------------------------------------------ the desk's money list for a day (receptionist and up)
-- Every booking that STARTS on the club's local day and could owe something at the club: confirmed, no-show, or
-- cancelled (a late cancellation may owe, RM6). The amounts are booking_money's (0141): one definition for the desk,
-- the report and the app. A receptionist needs the per-booking amounts to record what a customer pays; day totals and
-- reports stay manager and up (the page shows totals only to them).
drop function if exists club_money_day(uuid, date);   -- 10 Dec: + ledger_rev (a new answer column)
create or replace function club_money_day(p_club uuid, p_day date)
returns table (booking_id uuid, court text, start_at timestamptz, end_at timestamptz, status text, source text, customer text,
               phone text, price_cents bigint, due_cents bigint, paid_cents bigint, refunded_cents bigint, outstanding_cents bigint,
               refund_due_cents bigint, paid_online boolean, played boolean,
               ledger_rev int)   -- the booking's ledger revision: send it back with a payment (record_reception_payment)
language plpgsql stable security definer set search_path = public as $$
declare tz text; r tstzrange;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not club_member_rank_at_least(p_club, 1) then raise exception 'forbidden'; end if;   -- OD-3: members only
  if p_day is null then raise exception 'bad_range'; end if;
  if not club_money_day_visible(p_club, p_day) then raise exception 'outside_money_window'; end if;   -- WS3: D-M1 window
  select timezone into tz from clubs where id = p_club;
  r := tstzrange(p_day::timestamp at time zone tz, (p_day + 1)::timestamp at time zone tz, '[)');
  return query
  select b.id, k.name, b.start_at, b.end_at, b.status::text, b.source::text, coalesce(p.name, b.guest_name), coalesce(p.phone, b.guest_phone),
         m.price_cents, m.due_cents, m.paid_cents, m.refunded_cents, m.outstanding_cents, m.refund_due_cents, m.paid_online, b.end_at <= now(),
         (select count(*)::int from club_ledger l where l.booking_id = b.id)
    from bookings b join courts k on k.id = b.court_id left join profiles p on p.id = b.player_id
    cross join lateral booking_money(b.id) m
   -- Campaign IV (WS17): the bounds written out so bookings_club_start_idx bounds the scan (a range containment alone
   -- read every booking of the club: 260 ms at 63,000 bookings); the same rows
   where b.club_id = p_club and b.start_at >= lower(r) and b.start_at < upper(r) and b.status in ('confirmed', 'no_show', 'cancelled')
   order by b.start_at, k.sort, k.name;
end $$;
revoke all on function club_money_day(uuid, date) from public, anon;
grant execute on function club_money_day(uuid, date) to authenticated;

-- the caller's open cash drawer at this club, if any (receptionist and up)
create or replace function my_cash_session(p_club uuid)
returns table (session_id uuid, opened_at timestamptz, float_cents bigint, cash_in_cents bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not club_member_rank_at_least(p_club, 1) then raise exception 'forbidden'; end if;   -- OD-3: members only
  return query
  select s.id, s.opened_at, s.float_cents,
         -- net cash into the drawer: payments and voids, minus cash refunds paid from it (S3, cash_refund_source 'drawer')
         coalesce((select sum(case when l.kind = 'refund' then -l.amount_cents else l.amount_cents end) from club_ledger l
                    where l.session_id = s.id and l.method = 'cash' and l.kind in ('payment', 'void', 'refund')), 0)::bigint
    from cash_sessions s where s.club_id = p_club and s.opened_by = auth.uid() and s.closed_at is null;
end $$;
revoke all on function my_cash_session(uuid) from public, anon;
grant execute on function my_cash_session(uuid) to authenticated;

-- ------------------------------------------------------------------ B9: what players would be offered (managers, owners)
-- Before a club is published, the public availability (club_slots) refuses it. Set-up needs the same answer early: for
-- the next p_days club days, each active court's free start times on the grid (inside the hours, the shortest booking
-- fits, no booking or closure in the way, not in the past) and the price a player would be quoted for the shortest
-- booking, or the reason it cannot be quoted. Read only; the booking rules themselves stay the database's.
-- the price a player would be quoted, for a club that is not published yet: quote_price (0036) refuses an inactive club,
-- so set-up uses this copy of its loop with that one check left out. test.sh Q1 proves both give the same price for
-- every court, start and length of a published club.
create or replace function club_setup_price(p_court uuid, p_start timestamptz, p_end timestamptz) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare c clubs%rowtype; v_court courts%rowtype; t timestamptz := p_start; total numeric := 0; step_price numeric; l_time time; l_dow int;
begin
  if p_start is null or p_end is null or p_end <= p_start then raise exception 'bad_range'; end if;
  select * into v_court from courts where id = p_court and active;
  if not found then raise exception 'court_not_found'; end if;
  select * into c from clubs where id = v_court.club_id;                       -- the one difference: published or not
  if p_end - p_start > make_interval(mins => c.max_booking_minutes) then raise exception 'too_long'; end if;
  while t < p_end loop
    l_time := (t at time zone c.timezone)::time;
    l_dow  := extract(isodow from (t at time zone c.timezone))::int - 1;
    select pr.price_usd into step_price from price_rules pr
     where pr.club_id = c.id and (pr.court_id = p_court or pr.court_id is null) and (pr.weekday_mask & (1 << l_dow)) <> 0
       and pr.start_time <= l_time and l_time < pr.end_time
     order by pr.court_id nulls last limit 1;
    if step_price is null then raise exception 'no_price_rule'; end if;
    total := total + step_price * c.slot_minutes / 60.0;
    t := t + make_interval(mins => c.slot_minutes);
  end loop;
  return round(total, 2);
end $$;
revoke all on function club_setup_price(uuid, timestamptz, timestamptz) from public, anon, authenticated;

create or replace function club_setup_preview(p_club uuid, p_days int default 3)
returns table (day date, court_id uuid, court text, free_starts int, first_start timestamptz, first_price numeric, problem text)
language plpgsql stable security definer set search_path = public as $$
declare c clubs%rowtype; v_today date;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not club_rank_at_least(p_club, 2) then raise exception 'forbidden'; end if;
  select * into c from clubs where id = p_club;
  v_today := (now() at time zone c.timezone)::date;
  return query
  with d as (select (v_today + g)::date dy from generate_series(1, least(greatest(coalesce(p_days, 3), 1), 7)) g),
  k as (select id, name, sort from courts where club_id = p_club and active),
  s as (select d.dy, k.id kid, k.name kname, k.sort,
               ((d.dy + c.open_time) at time zone c.timezone) + make_interval(mins => m) st
          from d cross join k
          cross join generate_series(0, greatest((extract(epoch from (c.close_time - c.open_time)) / 60)::int - c.min_booking_minutes, -1), c.slot_minutes) m),
  f as (select s.* from s
         where s.st > now()
           and not exists (select 1 from bookings b where b.court_id = s.kid and b.status in ('confirmed', 'pending')
                             and b.period && tstzrange(s.st, s.st + make_interval(mins => c.min_booking_minutes)))
           and not exists (select 1 from blocks x where x.court_id = s.kid and x.period && tstzrange(s.st, s.st + make_interval(mins => c.min_booking_minutes))))
  select d.dy, k.id, k.name,
         (select count(*)::int from f where f.dy = d.dy and f.kid = k.id),
         (select min(f.st) from f where f.dy = d.dy and f.kid = k.id),
         x.price, x.problem
    from d cross join k
    left join lateral (
      select p.price, p.problem from (select min(f.st) st from f where f.dy = d.dy and f.kid = k.id) fs
      cross join lateral (
        select case when fs.st is null then null::numeric else club_setup_price(k.id, fs.st, fs.st + make_interval(mins => c.min_booking_minutes)) end as price, null::text as problem
      ) p) x on true
   order by d.dy, k.sort, k.name;
exception when raise_exception then
  if sqlerrm in ('no_price_rule', 'too_long', 'bad_range', 'court_not_found', 'club_not_found') then
    return query select null::date, null::uuid, null::text, 0, null::timestamptz, null::numeric, sqlerrm;
  else raise; end if;
end $$;
revoke all on function club_setup_preview(uuid, int) from public, anon;
grant execute on function club_setup_preview(uuid, int) to authenticated;

-- ------------------------------------------------------------------ R1 (S1, launch-essential): Find on every date
-- The desk's Find looked only at the day on screen. A customer who says "I booked, but I don't know which day" is found
-- here: name (2+ characters) or phone (3+ digits), over the club's last 93 days and everything ahead (or the dates
-- given), receptionist and up, this club only. Upcoming first (soonest first), then the past (most recent first).
-- Same contact rule as the desk's booking list (club_booking_contacts, 0048).
-- Never silently partial (10 Dec): every row carries total_matches (all matches, before paging); the caller pages
-- with p_offset (stable order: the booking id breaks ties) and says "x–y of total".
drop function if exists club_find_bookings(uuid, text, int);
create or replace function club_find_bookings(p_club uuid, p_search text, p_limit int default 30, p_offset int default 0,
                                              p_from date default null, p_to date default null)
returns table (booking_id uuid, court_id uuid, court_name text, start_at timestamptz, end_at timestamptz, status text, source text,
               name text, phone text, upcoming boolean, total_matches bigint)
language plpgsql stable security definer set search_path = public as $$
declare q text := btrim(coalesce(p_search, '')); qd text := regexp_replace(coalesce(p_search, ''), '\D', '', 'g');
        tz text; lo timestamptz; hi timestamptz;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not club_rank_at_least(p_club, 1) then raise exception 'forbidden'; end if;
  -- only digits and phone punctuation: a phone search, 3+ digits; anything else: a name, 2+ characters (or 3+ digits in it)
  if (q ~ '^[0-9 +().-]*$' and length(qd) < 3) or (length(q) < 2 and length(qd) < 3) then raise exception 'search_too_short'; end if;
  if q ~ '^[0-9 +().-]*$' then q := ''; end if;
  if p_from is not null and p_to is not null and p_to < p_from then raise exception 'bad_range'; end if;
  if coalesce(p_offset, 0) < 0 then raise exception 'bad_offset'; end if;
  select timezone into tz from clubs where id = p_club;
  -- the earliest date is never before the 93-day window (a desk search, not an archive)
  lo := greatest(now() - interval '93 days', case when p_from is not null then (p_from::timestamp at time zone tz) end);
  hi := case when p_to is not null then ((p_to + 1)::timestamp at time zone tz) end;
  return query
  with x as (
    select b.id, b.court_id, k.name kname, b.start_at, b.end_at, b.status::text st, b.source::text src,
           coalesce(p.name, b.guest_name) nm, coalesce(p.phone, b.guest_phone) ph, b.start_at > now() up
      from bookings b join courts k on k.id = b.court_id left join profiles p on p.id = b.player_id
     where b.club_id = p_club and b.status in ('confirmed', 'pending', 'no_show', 'cancelled')
       and b.start_at >= lo and (hi is null or b.start_at < hi)),
  m as (
    select x.* from x
     where (length(q) >= 2 and x.nm ilike '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%')
        or (length(qd) >= 3 and regexp_replace(coalesce(x.ph, ''), '\D', '', 'g') like '%' || qd || '%'))
  select m.id, m.court_id, m.kname, m.start_at, m.end_at, m.st, m.src, m.nm, m.ph, m.up, count(*) over ()
    from m
   order by m.up desc, case when m.up then m.start_at end asc, m.start_at desc, m.id
   offset coalesce(p_offset, 0)
   limit least(greatest(coalesce(p_limit, 30), 1), 100);
end $$;
revoke all on function club_find_bookings(uuid, text, int, int, date, date) from public, anon;
grant execute on function club_find_bookings(uuid, text, int, int, date, date) to authenticated;
