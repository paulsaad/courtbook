-- 0143 (DRAFT, 0.9.0 S1, 10 Dec) — the desk: opening hours by weekday with date exceptions and several intervals a day,
-- holiday and exceptional closures, recurring court blocks, check-in, no-show undo. Never in supabase/migrations;
-- applied only to local scratch databases (supabase/tests/club090/build.sh) until Paul approves 0.9.0.
--
-- Principles:
-- * Ordinary configuration stays simple: a club with no schedule behaves exactly as today (clubs.open_time/close_time,
--   0084's rules, byte for byte). A schedule is opt-in, per club.
-- * Existing reservations are NEVER changed or invalidated by any of this. A change that would leave future bookings
--   outside the new hours is refused unless the caller acknowledges exactly how many (the dry run lists them); the
--   bookings stay as they are, payable and cancellable, and the desk sees them flagged. A recurring block never
--   overlaps a booking: the series is refused whole and names the bookings in the way.
-- * The database decides. The same hours check serves bookings, moves, walk-ins and blocks (assert_valid_court_slot).

-- ======================================================================================== A. opening hours
-- minutes after local midnight; close 1440 = 24:00. Intervals of one weekday (or one date) never overlap.
create table if not exists club_weekly_hours (
  club_id   uuid not null references clubs(id) on delete cascade,
  isodow    smallint not null check (isodow between 1 and 7),           -- 1 Monday … 7 Sunday
  open_min  int not null check (open_min between 0 and 1439),
  close_min int not null check (close_min between 1 and 1440),
  check (open_min < close_min),
  constraint club_weekly_hours_no_overlap exclude using gist (club_id with =, isodow with =, int4range(open_min, close_min) with &&)
);
-- a date's own hours replace the weekday's: one row with no minutes = closed all day (it overlaps everything, so it is
-- alone); otherwise one row per interval
create table if not exists club_date_hours (
  club_id   uuid not null references clubs(id) on delete cascade,
  on_date   date not null,
  open_min  int check (open_min between 0 and 1439),
  close_min int check (close_min between 1 and 1440),
  note      text check (note is null or length(note) <= 120),
  created_by uuid, created_at timestamptz not null default now(),
  check ((open_min is null) = (close_min is null)),
  check (open_min is null or open_min < close_min),
  constraint club_date_hours_no_overlap exclude using gist (club_id with =, on_date with =, int4range(coalesce(open_min, 0), coalesce(close_min, 1440)) with &&)
);
alter table club_weekly_hours enable row level security;
alter table club_date_hours enable row level security;
revoke all on club_weekly_hours, club_date_hours from public, anon, authenticated;   -- reads and writes through the functions below

-- the intervals in force on a local date: the date's own rows; else the weekday's (a club with a schedule and no row
-- for that weekday is closed that day); else, with no schedule at all, the club's single pair as today
create or replace function club_intervals_on(p_club uuid, p_date date)
returns table (open_min int, close_min int, source text)
language sql stable security definer set search_path = public as $$
  select d.open_min, d.close_min, 'date' from club_date_hours d where d.club_id = p_club and d.on_date = p_date and d.open_min is not null
  union all
  select w.open_min, w.close_min, 'week' from club_weekly_hours w
   where w.club_id = p_club and w.isodow = extract(isodow from p_date)::int
     and not exists (select 1 from club_date_hours d where d.club_id = p_club and d.on_date = p_date)
  union all
  select (extract(epoch from c.open_time) / 60)::int, (extract(epoch from c.close_time) / 60)::int, 'club' from clubs c
   where c.id = p_club
     and not exists (select 1 from club_date_hours d where d.club_id = p_club and d.on_date = p_date)
     and not exists (select 1 from club_weekly_hours w where w.club_id = p_club)
$$;
revoke all on function club_intervals_on(uuid, date) from public, anon, authenticated;

-- the hours part of the slot check, shared: 'ok' | 'outside_opening_hours' | 'not_on_grid'
create or replace function slot_hours_verdict(p_club uuid, p_start timestamptz, p_end timestamptz)
returns text language plpgsql stable security definer set search_path = public as $$
declare c clubs%rowtype; l_start timestamp; l_end timestamp; day0 timestamp; start_min int; end_min int; iv record;
begin
  select * into c from clubs where id = p_club;
  l_start := p_start at time zone c.timezone; l_end := p_end at time zone c.timezone;
  day0 := date_trunc('day', l_start);
  start_min := (extract(epoch from (l_start - day0)) / 60)::int;
  end_min   := (extract(epoch from (l_end   - day0)) / 60)::int;
  if p_end = ((day0 + interval '1 day') at time zone c.timezone) then end_min := 1440; end if;   -- 0084
  -- inside ONE interval of that day; the grid starts at that interval's opening (as 0084 counted from open_time)
  select i.* into iv from club_intervals_on(p_club, day0::date) i where start_min >= i.open_min and end_min <= i.close_min limit 1;
  if not found then return 'outside_opening_hours'; end if;
  if (start_min - iv.open_min) % c.slot_minutes <> 0 then return 'not_on_grid'; end if;
  return 'ok';
end $$;
revoke all on function slot_hours_verdict(uuid, timestamptz, timestamptz) from public, anon, authenticated;

-- 0084's function with its hours lines replaced by the shared verdict. With no schedule, club_intervals_on gives the
-- club's own pair, so the outcome is 0084's for every club that has not opted in (proved by hours.sh H1 against 0084).
CREATE OR REPLACE FUNCTION public.assert_valid_court_slot(p_club uuid, p_court uuid, p_start timestamp with time zone, p_end timestamp with time zone)
 RETURNS void LANGUAGE plpgsql STABLE SET search_path TO 'public'
AS $function$
declare c clubs%rowtype; l_start timestamp; dur_s numeric; v text;
begin
  select * into c from clubs where id = p_club;
  if not found then raise exception 'club_not_found'; end if;
  if c.is_demo and auth.uid() is not null and not club_visible_to_me(p_club, (select is_demo from clubs where id = p_club)) then raise exception 'club_not_found'; end if;   -- 0078
  if not exists (select 1 from courts where id = p_court and club_id = p_club) then raise exception 'court_not_found'; end if;
  dur_s := extract(epoch from (p_end - p_start));
  if dur_s <= 0 or dur_s % (c.slot_minutes * 60) <> 0 then raise exception 'bad_duration'; end if;
  l_start := p_start at time zone c.timezone;
  if l_start <> date_trunc('minute', l_start) then raise exception 'not_on_grid'; end if;
  v := slot_hours_verdict(p_club, p_start, p_end);
  if v <> 'ok' then raise exception '%', v; end if;
end $function$;

-- WS4 H1 (10 Dec night, hours_races.sh): a change of hours and the hours check of a write must not interleave. Before
-- this, club_set_hours held the club row FOR UPDATE, but the desk's writes (staff_book, staff_book_req, moves,
-- staff_block, staff_block_series) checked the hours BEFORE touching the club row: with the closure uncommitted they
-- passed the check against the old hours, waited at the insert (foreign key), and landed inside the newly closed time,
-- never counted in p_ack_bookings. Moves did not even wait (an update keeps club_id). The player path (hold_slot_core)
-- was already right: it holds the club row FOR SHARE first.
-- The fix: every hours check that guards a write holds the club row FOR SHARE first, then reads the hours afresh.
-- * bookings: the slot trigger (every insert, and every move: update of court, start or end) — one place for all paths
-- * blocks: assert_valid_block (staff_block and the direct-write rules), now VOLATILE so its reads follow the lock
-- * staff_block_series: the club row before the court locks (below)
-- Lock order: club → court → booking (0054), or court → club where the club row was already reached by the foreign key
-- at the insert; no function that holds the club row FOR UPDATE / NO KEY UPDATE then waits for a court or a booking
-- (checked on club090: club_set_hours, set_club_* , update_club_settings, record_club_payout, price_rules_no_overlap,
-- the gallery functions), so the extra SHARE lock adds no cycle. The lock is taken through a definer helper: the
-- trigger also runs where current_user has no UPDATE right on clubs.
create or replace function lock_club_hours_share(p_club uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  perform 1 from clubs where id = p_club for share;
end $$;
revoke all on function lock_club_hours_share(uuid) from public, anon, authenticated;

create or replace function bookings_validate_slot() returns trigger language plpgsql as $$
begin
  if new.court_id is not null and new.status in ('confirmed', 'pending') then
    perform lock_club_hours_share(new.club_id);                                   -- WS4 H1: wait for a change of hours
    perform assert_valid_court_slot(new.club_id, new.court_id, new.start_at, new.end_at);   -- then read them afresh
  end if;
  return new;
end $$;

CREATE OR REPLACE FUNCTION public.assert_valid_block(p_club uuid, p_court uuid, p_start timestamp with time zone, p_end timestamp with time zone)
 RETURNS void LANGUAGE plpgsql VOLATILE SET search_path TO 'public'
AS $function$
begin
  if p_start is null or p_end is null or p_start >= p_end then raise exception 'bad_duration'; end if;
  perform lock_club_hours_share(p_club);                                        -- WS4 H1 (VOLATILE: the reads below follow it)
  if not exists (select 1 from courts where id = p_court and club_id = p_club and active) then
    raise exception 'court_not_found';
  end if;
  if p_end <= now() then raise exception 'slot_in_past'; end if;          -- started-and-ongoing is allowed
  perform assert_valid_court_slot(p_club, p_court, p_start, p_end);        -- grid, whole slots, hours, club time zone
end $function$;

-- reads. Anyone who can see the club (players included: availability) reads its hours for up to 62 days at a time.
create or replace function club_hours_on(p_club uuid, p_from date, p_to date)
returns table (on_date date, open_min int, close_min int, source text, note text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from clubs where id = p_club) or not club_visible_to_me(p_club, (select is_demo from clubs where id = p_club)) then raise exception 'club_not_found'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'bad_range'; end if;
  if p_to - p_from > 61 then raise exception 'range_too_long'; end if;
  return query
  select d::date, i.open_min, i.close_min, i.source, (select x.note from club_date_hours x where x.club_id = p_club and x.on_date = d::date and x.note is not null limit 1)
    from generate_series(p_from, p_to, interval '1 day') d
    left join lateral club_intervals_on(p_club, d::date) i on true
   order by 1, 2;
end $$;
revoke all on function club_hours_on(uuid, date, date) from public;
grant execute on function club_hours_on(uuid, date, date) to anon, authenticated;
-- the weekly schedule as set (source 'week'), or the club's single pair (source 'club', every weekday)
create or replace function club_hours_week(p_club uuid)
returns table (isodow int, open_min int, close_min int, source text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from clubs where id = p_club) or not club_visible_to_me(p_club, (select is_demo from clubs where id = p_club)) then raise exception 'club_not_found'; end if;
  if exists (select 1 from club_weekly_hours w where w.club_id = p_club) then
    return query select w.isodow::int, w.open_min, w.close_min, 'week'::text from club_weekly_hours w where w.club_id = p_club order by 1, 2;
  else
    return query select g::int, (extract(epoch from c.open_time) / 60)::int, (extract(epoch from c.close_time) / 60)::int, 'club'::text
                   from clubs c, generate_series(1, 7) g where c.id = p_club order by 1;
  end if;
end $$;
revoke all on function club_hours_week(uuid) from public;
grant execute on function club_hours_week(uuid) to anon, authenticated;

-- "HH:MM" → minutes; 24:00 allowed as a closing time only
create or replace function hhmm_minutes(p text, p_closing boolean) returns int language plpgsql immutable as $$
declare h int; m int;
begin
  if p is null or p !~ '^\d{2}:\d{2}$' then raise exception 'bad_time'; end if;
  h := substr(p, 1, 2)::int; m := substr(p, 4, 2)::int;
  if m > 59 or h > 24 or (h = 24 and (m <> 0 or not p_closing)) then raise exception 'bad_time'; end if;
  return h * 60 + m;
end $$;

-- future bookings of the club whose slot the hours check refuses (as things stand in this transaction)
create or replace function club_bookings_outside_hours(p_club uuid)
returns table (booking_id uuid, court_name text, start_at timestamptz, end_at timestamptz, status text, name text, verdict text)
language sql stable security definer set search_path = public as $$
  select b.id, k.name, b.start_at, b.end_at, b.status::text, coalesce(p.name, b.guest_name), v.v
    from bookings b join courts k on k.id = b.court_id left join profiles p on p.id = b.player_id
    cross join lateral (select slot_hours_verdict(b.club_id, b.start_at, b.end_at) v) v
   where b.club_id = p_club and b.status in ('confirmed', 'pending') and b.end_at > now() and v.v <> 'ok'
$$;
revoke all on function club_bookings_outside_hours(uuid) from public, anon, authenticated;

-- One call changes the weekly schedule and/or dates, atomically, manager and up (or an admin under D-A1).
--   p_weekly: null = unchanged; [] = no schedule (back to the club's single pair); else every interval of the week:
--             [{"isodow":1,"open":"07:00","close":"13:00"}, {"isodow":1,"open":"16:00","close":"23:00"}, …]
--   p_dates:  null = unchanged; else per date: {"date":"2026-12-25","closed":true,"note":"Christmas"} |
--             {"date":…,"intervals":[{"open":"10:00","close":"18:00"}],"note":…} | {"date":…,"clear":true}
--   p_dry_run: true → nothing is kept; the rows are the bookings the change would leave outside the hours.
--   p_ack_bookings: when not a dry run, must equal the number of such NEW bookings (0 for most changes); otherwise
--                   refused 'bookings_outside_new_hours' and nothing changes. The bookings themselves are never touched.
-- Returns the bookings left outside by this change (newly), flagged for the desk.
create or replace function club_set_hours(p_club uuid, p_weekly jsonb, p_dates jsonb, p_dry_run boolean, p_ack_bookings int default 0)
returns table (booking_id uuid, court_name text, start_at timestamptz, end_at timestamptz, status text, name text, verdict text)
language plpgsql security definer set search_path = public as $$
declare e jsonb; iv jsonb; d date; n int; before_ids uuid[]; c clubs%rowtype; today date; newly jsonb := '[]';
begin
  perform require_club_rank(p_club, 2);
  select * into c from clubs where id = p_club for update;              -- one schedule change at a time per club
  today := (now() at time zone c.timezone)::date;
  if p_weekly is not null and jsonb_typeof(p_weekly) <> 'array' then raise exception 'bad_hours'; end if;
  if p_dates is not null and jsonb_typeof(p_dates) <> 'array' then raise exception 'bad_hours'; end if;
  if coalesce(jsonb_array_length(p_weekly), 0) > 42 or coalesce(jsonb_array_length(p_dates), 0) > 400 then raise exception 'too_many'; end if;
  select coalesce(array_agg(x.booking_id), '{}') into before_ids from club_bookings_outside_hours(p_club) x;
  begin
    if p_weekly is not null then
      delete from club_weekly_hours where club_id = p_club;
      for e in select * from jsonb_array_elements(p_weekly) loop
        if (e ->> 'isodow') is null or (e ->> 'isodow') !~ '^[1-7]$' then raise exception 'bad_hours'; end if;
        insert into club_weekly_hours values (p_club, (e ->> 'isodow')::smallint, hhmm_minutes(e ->> 'open', false), hhmm_minutes(e ->> 'close', true));
      end loop;
      -- old clients draw a single pair: keep it as the envelope of the schedule (the database still decides)
      if exists (select 1 from club_weekly_hours where club_id = p_club) then
        update clubs set open_time = make_time(min_o / 60, min_o % 60, 0),
                         close_time = case when max_c = 1440 then time '24:00' else make_time(max_c / 60, max_c % 60, 0) end
          from (select min(open_min) min_o, max(close_min) max_c from club_weekly_hours where club_id = p_club) s
         where id = p_club;
      end if;
    end if;
    for e in select * from jsonb_array_elements(coalesce(p_dates, '[]')) loop
      begin d := (e ->> 'date')::date; exception when others then raise exception 'bad_hours'; end;
      if d < today then raise exception 'date_in_past'; end if;
      if d > today + 400 then raise exception 'date_too_far'; end if;
      delete from club_date_hours where club_id = p_club and on_date = d;
      if coalesce((e ->> 'clear')::boolean, false) then continue; end if;
      if coalesce((e ->> 'closed')::boolean, false) then
        insert into club_date_hours (club_id, on_date, note, created_by) values (p_club, d, nullif(btrim(e ->> 'note'), ''), auth.uid());
      else
        if jsonb_typeof(e -> 'intervals') <> 'array' or jsonb_array_length(e -> 'intervals') = 0 then raise exception 'bad_hours'; end if;
        for iv in select * from jsonb_array_elements(e -> 'intervals') loop
          insert into club_date_hours (club_id, on_date, open_min, close_min, note, created_by)
          values (p_club, d, hhmm_minutes(iv ->> 'open', false), hhmm_minutes(iv ->> 'close', true), nullif(btrim(e ->> 'note'), ''), auth.uid());
        end loop;
      end if;
    end loop;
    -- kept in a variable: the dry run's rollback below undoes every row written in this block, not variables
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into newly from club_bookings_outside_hours(p_club) x where not (x.booking_id = any(before_ids));
    n := jsonb_array_length(newly);
    if p_dry_run then raise exception 'hours_dry_run'; end if;
    if n <> coalesce(p_ack_bookings, 0) then raise exception 'bookings_outside_new_hours' using detail = n::text; end if;
  exception
    when exclusion_violation then raise exception 'hours_overlap';
    when raise_exception then
      if sqlerrm <> 'hours_dry_run' then raise; end if;             -- the dry run: everything above is undone, the list kept
  end;
  return query select r.* from jsonb_to_recordset(newly) as r(booking_id uuid, court_name text, start_at timestamptz, end_at timestamptz, status text, name text, verdict text)
                order by r.start_at;
end $$;
revoke all on function club_set_hours(uuid, jsonb, jsonb, boolean, int) from public, anon;
grant execute on function club_set_hours(uuid, jsonb, jsonb, boolean, int) to authenticated;
-- WS3 O1 (10 Dec night): the reports' open hours follow this schedule (0142's club_open_hours read only the single
-- pair: a closed holiday counted as a full open day, the gap of a split day as available time). Same signature.
create or replace function club_open_hours(p_club uuid, p_day date) returns tstzmultirange
language sql stable security definer set search_path = public as $$
  select coalesce(range_agg(tstzrange((p_day + make_interval(mins => i.open_min))::timestamp at time zone c.timezone,
                                      (p_day + make_interval(mins => i.close_min))::timestamp at time zone c.timezone, '[)'))
                    filter (where i.open_min is not null),        -- no interval (a closed date): empty, never unbounded
                  '{}'::tstzmultirange)
    from clubs c left join lateral club_intervals_on(p_club, p_day) i on true where c.id = p_club
$$;
revoke all on function club_open_hours(uuid, date) from public, anon, authenticated;

-- the desk's flag: future bookings at this club outside today's rules (kept, never cancelled by the hours)
create or replace function club_bookings_outside_hours_list(p_club uuid)
returns table (booking_id uuid, court_name text, start_at timestamptz, end_at timestamptz, status text, name text, verdict text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not club_rank_at_least(p_club, 1) then raise exception 'forbidden'; end if;
  return query select * from club_bookings_outside_hours(p_club) order by 3;
end $$;
revoke all on function club_bookings_outside_hours_list(uuid) from public, anon;
grant execute on function club_bookings_outside_hours_list(uuid) to authenticated;

-- ======================================================================================== B. recurring court blocks (R6)
create table if not exists block_series (
  id         uuid primary key default gen_random_uuid(),
  club_id    uuid not null references clubs(id),
  court_ids  uuid[] not null check (cardinality(court_ids) between 1 and 20),
  isodow     smallint not null check (isodow between 1 and 7),
  start_min  int not null, end_min int not null, check (start_min < end_min and start_min >= 0 and end_min <= 1440),
  from_date  date not null, until_date date not null, check (from_date <= until_date and until_date - from_date <= 7 * 26),
  reason     text not null check (length(reason) between 1 and 80),
  created_by uuid not null, created_at timestamptz not null default now(),
  ended_from date                                              -- set when the rest of the series was removed
);
alter table block_series enable row level security;
revoke all on block_series from public, anon, authenticated;
drop policy if exists block_series_read on block_series;
create policy block_series_read on block_series for select to authenticated using (club_rank_at_least(club_id, 1));
grant select on block_series to authenticated;
alter table blocks add column if not exists series_id uuid references block_series(id);
create index if not exists blocks_series on blocks (series_id) where series_id is not null;

-- every occurrence of a weekly block from p_from to p_until on the given courts. Dry run: what would be created and
-- what is in the way. Otherwise: all or nothing; anything in the way (a booking, a block, closed hours) refuses the
-- whole series ('series_conflicts') and nothing is created. Occurrences already over are left out and reported.
create or replace function staff_block_series(p_club uuid, p_courts uuid[], p_isodow int, p_start text, p_end text,
                                              p_from date, p_until date, p_reason text, p_dry_run boolean)
returns table (on_date date, court_id uuid, start_at timestamptz, end_at timestamptz, outcome text, booking_id uuid, series_id uuid)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare c clubs%rowtype; s_min int; e_min int; sid uuid; d date; k uuid; st timestamptz; en timestamptz; v text; bad int := 0; bk uuid;
begin
  perform require_club_rank(p_club, 2);
  select * into c from clubs where id = p_club;
  if p_isodow is null or p_isodow not between 1 and 7 then raise exception 'bad_series'; end if;
  if p_from is null or p_until is null or p_until < p_from or p_until - p_from > 7 * 26 then raise exception 'bad_series'; end if;
  if p_courts is null or cardinality(p_courts) not between 1 and 20 then raise exception 'bad_series'; end if;
  if (select count(*) from courts where id = any(p_courts) and club_id = p_club and active) <> cardinality(array(select distinct unnest(p_courts))) then
    raise exception 'court_not_found';
  end if;
  if nullif(btrim(p_reason), '') is null then raise exception 'reason_required'; end if;
  s_min := hhmm_minutes(p_start, false); e_min := hhmm_minutes(p_end, true);
  if s_min >= e_min then raise exception 'bad_series'; end if;
  perform lock_club_hours_share(p_club);                                     -- WS4 H1: club, then courts; hours read afresh
  perform lock_courts(array(select distinct unnest(p_courts) order by 1));   -- the court locks, in order, as for bookings
  create temp table if not exists series_rows (on_date date, court_id uuid, start_at timestamptz, end_at timestamptz, outcome text, booking_id uuid) on commit drop;
  truncate series_rows;
  for d in select g::date from generate_series(p_from, p_until, interval '1 day') g where extract(isodow from g)::int = p_isodow loop
    st := (d + make_interval(mins => s_min))::timestamp at time zone c.timezone;
    en := (d + make_interval(mins => e_min))::timestamp at time zone c.timezone;
    foreach k in array array(select distinct unnest(p_courts) order by 1) loop
      bk := null;
      if en <= now() then v := 'past';
      else
        v := 'ok';
        begin perform assert_valid_court_slot(p_club, k, st, en);       -- duration, grid and hours, as any block
        exception when raise_exception then v := sqlerrm; end;
        if v = 'ok' then
          select b.id into bk from bookings b where b.court_id = k and b.status in ('confirmed', 'pending')
             and tstzrange(b.start_at, b.end_at, '[)') && tstzrange(st, en, '[)') order by b.start_at limit 1;
          if found then v := 'booking'; end if;
        end if;
        if v = 'ok' and exists (select 1 from blocks x where x.court_id = k and tstzrange(x.start_at, x.end_at, '[)') && tstzrange(st, en, '[)')) then v := 'block'; end if;
      end if;
      insert into series_rows values (d, k, st, en, v, bk);
      if v not in ('ok', 'past') then bad := bad + 1; end if;
    end loop;
  end loop;
  if (select count(*) from series_rows where outcome = 'ok') = 0 and not p_dry_run then raise exception 'series_empty'; end if;
  if not p_dry_run then
    if bad > 0 then raise exception 'series_conflicts' using detail = bad::text; end if;
    insert into block_series (club_id, court_ids, isodow, start_min, end_min, from_date, until_date, reason, created_by)
    values (p_club, array(select distinct unnest(p_courts) order by 1), p_isodow, s_min, e_min, p_from, p_until, btrim(p_reason), auth.uid())
    returning id into sid;
    insert into blocks (club_id, court_id, start_at, end_at, reason, created_by, series_id)
    select p_club, r.court_id, r.start_at, r.end_at, btrim(p_reason), auth.uid(), sid from series_rows r where r.outcome = 'ok';
  end if;
  return query select r.on_date, r.court_id, r.start_at, r.end_at, case when r.outcome = 'ok' and not p_dry_run then 'created' else r.outcome end, r.booking_id, sid
                 from series_rows r order by 1, 2;
exception
  when exclusion_violation then raise exception 'series_conflicts';                     -- a race lost to a booking or block
end $$;
revoke all on function staff_block_series(uuid, uuid[], int, text, text, date, date, text, boolean) from public, anon;
grant execute on function staff_block_series(uuid, uuid[], int, text, text, date, date, text, boolean) to authenticated;

-- remove the rest of a series from a date (future occurrences only; what is over stays as the record)
create or replace function staff_end_block_series(p_series uuid, p_from date)
returns int language plpgsql security definer set search_path = public as $$
declare s block_series%rowtype; n int;
begin
  select * into s from block_series where id = p_series for update;
  if not found then raise exception 'not_found'; end if;
  perform require_club_rank(s.club_id, 2);
  delete from blocks b where b.series_id = p_series and b.start_at >= greatest(now(), (p_from::timestamp at time zone (select timezone from clubs where id = s.club_id)));
  get diagnostics n = row_count;
  update block_series set ended_from = coalesce(least(ended_from, p_from), p_from) where id = p_series;
  return n;
end $$;
revoke all on function staff_end_block_series(uuid, date) from public, anon;
grant execute on function staff_end_block_series(uuid, date) to authenticated;

-- ======================================================================================== C. check-in and no-show (R4)
alter table bookings add column if not exists arrived_at timestamptz, add column if not exists arrived_by uuid,
                     add column if not exists no_show_at timestamptz, add column if not exists no_show_by uuid;
insert into app_settings (key, value) values ('club090.no_show_undo_hours', '24') on conflict (key) do nothing;   -- proposed (D-N1)

-- arrived: receptionist and up at the booking's club, a confirmed booking of TODAY (club time), idempotent (the first
-- arrival time is kept). An arrived booking cannot be marked a no-show.
create or replace function mark_arrived(p_booking uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare b bookings%rowtype; tz text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  perform 1 from courts where id = (select court_id from bookings where id = p_booking) for update;   -- court, then booking
  select * into b from bookings where id = p_booking for update;
  if not found then raise exception 'not_found'; end if;
  perform require_club_rank(b.club_id, 1);
  if b.status = 'no_show' then raise exception 'is_no_show'; end if;
  if b.status <> 'confirmed' then raise exception 'not_confirmed'; end if;
  select timezone into tz from clubs where id = b.club_id;
  if (b.start_at at time zone tz)::date <> (now() at time zone tz)::date then raise exception 'not_today'; end if;
  if b.arrived_at is not null then return b.arrived_at; end if;
  update bookings set arrived_at = now(), arrived_by = auth.uid() where id = p_booking;
  return now();
end $$;
create or replace function undo_arrived(p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
declare b bookings%rowtype; tz text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into b from bookings where id = p_booking for update;
  if not found then raise exception 'not_found'; end if;
  perform require_club_rank(b.club_id, 1);
  select timezone into tz from clubs where id = b.club_id;
  if (b.start_at at time zone tz)::date <> (now() at time zone tz)::date then raise exception 'not_today'; end if;
  update bookings set arrived_at = null, arrived_by = null where id = p_booking;
end $$;
-- 0014's mark_no_show + rank (0140) + refused after arrival + who and when
create or replace function mark_no_show(p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_court uuid; b bookings%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select court_id into v_court from bookings where id = p_booking;
  if not found then raise exception 'not_found'; end if;
  if v_court is not null then perform 1 from courts where id = v_court for update; end if;
  select * into b from bookings where id = p_booking for update;
  perform require_club_rank(b.club_id, 1);
  if b.status <> 'confirmed' then raise exception 'not_confirmed'; end if;
  if b.arrived_at is not null then raise exception 'arrived'; end if;           -- the more specific answer first: it never
  if b.start_at > now() then raise exception 'not_started'; end if;             -- depends on the hour (WS11: K4 at 00:00–07:00)
  update bookings set status = 'no_show', no_show_at = now(), no_show_by = auth.uid() where id = p_booking;
end $$;
-- undo a no-show (a late arrival, a wrong tap): receptionist and up, within club090.no_show_undo_hours of marking it
-- WS11 (11 Dec, campaign III): a no-show frees the court (the exclusion constraint only counts confirmed and pending
-- bookings), so someone may have booked that time since. Putting the no-show back to confirmed then hit the constraint
-- and the desk saw Postgres' raw exclusion error. The caller holds the court lock (court, then booking), so this check
-- is exact: it names what happened instead. The constraint stays the guarantee (the update below would still fail).
create or replace function assert_no_rebooking(p_booking uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare b bookings%rowtype;
begin
  select * into b from bookings where id = p_booking;
  if b.court_id is not null and exists (select 1 from bookings o where o.court_id = b.court_id and o.id <> b.id
       and o.status in ('confirmed', 'pending') and o.period && b.period) then
    raise exception 'court_rebooked' using hint = 'Another booking took this court after the no-show.';
  end if;
  if b.coach_id is not null and exists (select 1 from bookings o where o.coach_id = b.coach_id and o.id <> b.id
       and o.status in ('confirmed', 'pending') and o.period && b.period) then
    raise exception 'coach_rebooked';
  end if;
end $$;
revoke all on function assert_no_rebooking(uuid) from public, anon, authenticated;

create or replace function undo_no_show(p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_court uuid; b bookings%rowtype; hrs int;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select court_id into v_court from bookings where id = p_booking;
  if not found then raise exception 'not_found'; end if;
  if v_court is not null then perform 1 from courts where id = v_court for update; end if;
  select * into b from bookings where id = p_booking for update;
  perform require_club_rank(b.club_id, 1);
  if b.status <> 'no_show' then raise exception 'not_no_show'; end if;
  hrs := coalesce((select value::int from app_settings where key = 'club090.no_show_undo_hours'), 24);
  if b.no_show_at is null or b.no_show_at < now() - make_interval(hours => hrs) then raise exception 'too_late_to_undo'; end if;
  perform assert_no_rebooking(p_booking);
  update bookings set status = 'confirmed', no_show_at = null, no_show_by = null where id = p_booking;
end $$;
revoke all on function mark_arrived(uuid), undo_arrived(uuid), mark_no_show(uuid), undo_no_show(uuid) from public, anon;
grant execute on function mark_arrived(uuid), undo_arrived(uuid), mark_no_show(uuid), undo_no_show(uuid) to authenticated;

-- ======================================================================================== D. live desk (R2)
-- A cheap fingerprint of what the desk shows for a time range: bookings (any status; arrival and no-show marks
-- included), holds, blocks, and the club's latest money entry. A desk polls it every few seconds while visible and
-- re-reads the day only when it changes (a hint: correctness stays with the functions; the 60-second re-read stays).
-- Receptionist and up; the range is at most 8 days (the week view).
create or replace function desk_day_version(p_club uuid, p_from timestamptz, p_to timestamptz)
returns text language plpgsql stable security definer set search_path = public as $$
begin
  if not club_rank_at_least(p_club, 1) then raise exception 'forbidden'; end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '8 days' then raise exception 'bad_range'; end if;
  return md5(
    coalesce((select string_agg(b.id::text || b.status::text || coalesce(b.court_id::text, '') || b.start_at::text || b.end_at::text
                                || coalesce(b.arrived_at::text, '') || coalesce(b.hold_expires_at::text, '') || coalesce(b.guest_name, ''), ',' order by b.id)
                from bookings b where b.club_id = p_club and b.start_at < p_to and b.end_at > p_from), '')
    || '|' || coalesce((select string_agg(k.id::text || k.court_id::text || k.start_at::text || k.end_at::text || coalesce(k.reason, ''), ',' order by k.id)
                          from blocks k where k.club_id = p_club and k.start_at < p_to and k.end_at > p_from), '')
    || '|' || coalesce((select max(l.id)::text from club_ledger l where l.club_id = p_club), ''));
end $$;
revoke all on function desk_day_version(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function desk_day_version(uuid, timestamptz, timestamptz) to authenticated;

-- the desk's marks for a range (arrival, no-show, whether the no-show can still be undone); 0.8.0's desk_bookings is
-- unchanged. Receptionist and up; at most 8 days.
create or replace function desk_marks(p_club uuid, p_from timestamptz, p_to timestamptz)
returns table (booking_id uuid, arrived_at timestamptz, no_show_at timestamptz, no_show_undo_until timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare hrs int := coalesce((select value::int from app_settings where key = 'club090.no_show_undo_hours'), 24);
begin
  if not club_rank_at_least(p_club, 1) then raise exception 'forbidden'; end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '8 days' then raise exception 'bad_range'; end if;
  return query select b.id, b.arrived_at, b.no_show_at, b.no_show_at + make_interval(hours => hrs)
                 from bookings b where b.club_id = p_club and b.start_at < p_to and b.end_at > p_from
                  and (b.arrived_at is not null or b.status = 'no_show');
end $$;
revoke all on function desk_marks(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function desk_marks(uuid, timestamptz, timestamptz) to authenticated;

-- the club's own date exceptions from today on (special days, closures), for the settings screen and the desk
create or replace function club_date_exceptions(p_club uuid)
returns table (on_date date, open_min int, close_min int, note text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not club_rank_at_least(p_club, 1) then raise exception 'forbidden'; end if;
  return query select d.on_date, d.open_min, d.close_min, d.note from club_date_hours d
                where d.club_id = p_club and d.on_date >= (now() at time zone (select timezone from clubs where id = p_club))::date
                order by 1, 2 nulls first;
end $$;
revoke all on function club_date_exceptions(uuid) from public, anon;
grant execute on function club_date_exceptions(uuid) to authenticated;
