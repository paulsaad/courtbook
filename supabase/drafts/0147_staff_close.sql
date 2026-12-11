-- 0147 (DRAFT, 10 Dec night) — per-staff daily close (Paul approved development, 10 Dec; NOT activated).
-- Never in supabase/migrations; local scratch databases only until Paul approves 0.9.0.
--
-- One row per person who recorded money at the club on one CLUB day (Asia/Beirut for the pilot), from the ledger and
-- the cash drawers only, plus one row for entries with no recorded person (none today; kept so the sum always holds).
-- The rows ADD UP to the club's own report for that day (club_period_report): cash, card, refunds at the club,
-- waivers and adjustments. club_staff_close_check says so for one day, field by field, and fails loudly otherwise.
-- Who: an owner, any past day (WS3: older history is the owner's); a manager, the days club_period_report allows them (D-M1); a receptionist,
-- their own row for today only. Staff who have since left are listed by name with current_member = false.

create or replace function club_staff_close(p_club uuid, p_day date)
returns table (profile_id uuid, name text, role text, current_member boolean,
               cash_cents bigint, card_cents bigint, voids_cents bigint, refunds_cents bigint, refunds_cash_cents bigint,
               waivers_cents bigint, adjustments_cents bigint, entries int,
               drawers int, drawers_open int, float_cents bigint, expected_cents bigint, counted_cents bigint,
               difference_cents bigint, difference_notes text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare tz text; r int; t0 timestamptz; t1 timestamptz; today date;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select timezone into tz from clubs where id = p_club;
  if not found then raise exception 'forbidden'; end if;
  r := club_rank(p_club); today := (now() at time zone tz)::date;
  -- WS3 (review round 2): the one visibility rule. An owner reads any past day (D-M1: older history is the owner's,
  -- one day here); a manager the last 93 club days; a receptionist their own row, today only; nobody else (OD-3).
  if r < 1 then raise exception 'forbidden'; end if;
  if p_day is null or p_day > today then raise exception 'bad_range'; end if;
  if r = 1 and p_day <> today then raise exception 'forbidden'; end if;
  if not club_money_day_visible(p_club, p_day) then raise exception 'outside_money_window'; end if;
  t0 := p_day::timestamp at time zone tz; t1 := (p_day + 1)::timestamp at time zone tz;
  return query
  with lg as (select * from club_ledger l where l.club_id = p_club and l.recorded_at >= t0 and l.recorded_at < t1),
       dr as (select * from cash_sessions s where s.club_id = p_club and s.opened_at >= t0 and s.opened_at < t1),
       who as (select recorded_by as pid from lg union select opened_by from dr)
  select w.pid, coalesce(p.name, case when w.pid is null then '(no staff recorded)' else '(closed account)' end), cs.role, cs.role is not null,
         coalesce((select sum(amount_cents) from lg where lg.recorded_by is not distinct from w.pid and kind in ('payment', 'void') and method = 'cash'), 0)::bigint,
         coalesce((select sum(amount_cents) from lg where lg.recorded_by is not distinct from w.pid and kind in ('payment', 'void') and method = 'card'), 0)::bigint,
         coalesce((select sum(amount_cents) from lg where lg.recorded_by is not distinct from w.pid and kind = 'void'), 0)::bigint,
         coalesce((select sum(amount_cents) from lg where lg.recorded_by is not distinct from w.pid and kind = 'refund'), 0)::bigint,
         coalesce((select sum(amount_cents) from lg where lg.recorded_by is not distinct from w.pid and kind = 'refund' and method = 'cash'), 0)::bigint,
         coalesce((select sum(amount_cents) from lg where lg.recorded_by is not distinct from w.pid and kind = 'waiver'), 0)::bigint,
         coalesce((select sum(amount_cents) from lg where lg.recorded_by is not distinct from w.pid and kind = 'adjustment'), 0)::bigint,
         (select count(*)::int from lg where lg.recorded_by is not distinct from w.pid),
         (select count(*)::int from dr where dr.opened_by is not distinct from w.pid),
         (select count(*)::int from dr where dr.opened_by is not distinct from w.pid and dr.closed_at is null),
         coalesce((select sum(float_cents) from dr where dr.opened_by is not distinct from w.pid), 0)::bigint,
         (select sum(expected_cents)::bigint from dr where dr.opened_by is not distinct from w.pid and dr.closed_at is not null),
         (select sum(counted_cents)::bigint from dr where dr.opened_by is not distinct from w.pid and dr.closed_at is not null),
         (select sum(counted_cents - expected_cents)::bigint from dr where dr.opened_by is not distinct from w.pid and dr.closed_at is not null),
         (select string_agg(difference_note, ' · ' order by closed_at) from dr where dr.opened_by is not distinct from w.pid and dr.difference_note is not null)
    from who w left join profiles p on p.id = w.pid left join club_staff cs on cs.club_id = p_club and cs.profile_id = w.pid
   where r >= 2 or w.pid = auth.uid()                                         -- a receptionist: their own row only
   order by 2;
end $$;

-- the day's staff rows against the club's own report: every field must be equal (owner or manager, as the report)
create or replace function club_staff_close_check(p_club uuid, p_day date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s record; c record; ok boolean;
begin
  if club_rank(p_club) < 2 then raise exception 'forbidden'; end if;   -- OD-3: members only (managers and owners)
  select coalesce(sum(cash_cents), 0) cash, coalesce(sum(card_cents), 0) card, coalesce(sum(refunds_cents), 0) refunds,
         coalesce(sum(waivers_cents), 0) waivers, coalesce(sum(adjustments_cents), 0) adjustments, count(*) people
    into s from club_staff_close(p_club, p_day);
  select cash_received_cents cash, card_received_cents card, refunds_at_club_cents refunds, waived_cents waivers, adjustments_cents adjustments
    into c from club_period_report(p_club, p_day, p_day);
  ok := s.cash = c.cash and s.card = c.card and s.refunds = c.refunds and s.waivers = c.waivers and s.adjustments = c.adjustments;
  return jsonb_build_object('v', 1, 'day', p_day, 'reconciled', ok, 'people', s.people,
    'staff', jsonb_build_object('cash_cents', s.cash, 'card_cents', s.card, 'refunds_cents', s.refunds, 'waivers_cents', s.waivers, 'adjustments_cents', s.adjustments),
    'club', jsonb_build_object('cash_cents', c.cash, 'card_cents', c.card, 'refunds_cents', c.refunds, 'waivers_cents', c.waivers, 'adjustments_cents', c.adjustments));
end $$;

revoke all on function club_staff_close(uuid, date), club_staff_close_check(uuid, date) from public, anon, authenticated;
grant execute on function club_staff_close(uuid, date), club_staff_close_check(uuid, date) to authenticated;
