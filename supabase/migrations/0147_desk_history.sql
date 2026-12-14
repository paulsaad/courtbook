-- 0152 (DRAFT, 11 Dec, campaign III WS9 + WS11) — two desk reads the native app needs (Aux's open items): a booking's
-- money entries, and who registered its arrival or no-show. Reads only: no table, no write, no new policy.
-- NOT in supabase/migrations; local databases only. Depends on 0140 (ranks), 0141 (club_ledger, cash_sessions),
-- 0143 (arrived_by, no_show_by), 0146 (booking_desk_events).
--
-- Visibility (no new policy; the same people who see the booking's money at the desk today):
-- * club staff of the booking's club, receptionist and up, and a platform admin (reads, as club_money_day: D-A1 covers
--   reads; OD-3 may narrow it). Players never: their own money is in their booking screen, not the club's ledger.
-- * Not the booking's club (or no such booking): 'not_found' for both, so a caller cannot learn that a booking id exists
--   at another club (WS12).
-- * Who recorded an entry: managers and owners see every name; a receptionist sees their own entries as theirs and the
--   others as recorded by "another staff member" (actor_name null). A reason (void, waiver, adjustment) follows the same
--   rule: it may name a customer's situation and is the recorder's or management's to read.
-- * Arrival and no-show: every desk role sees who registered it (the desk works as a team on the day: "Rana marked them
--   arrived at 18:04"). Actor identity always comes from the server's own columns (arrived_by, no_show_by,
--   booking_desk_events.by_profile), which the writing functions fill from auth.uid(); no caller-supplied name exists.

create or replace function staff_display_name(p_profile uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when p_profile is null then null
              else coalesce((select nullif(btrim(name), '') from profiles where id = p_profile), '(closed account)') end
$$;
revoke all on function staff_display_name(uuid) from public, anon, authenticated;

-- The booking's money entries, newest first, paged. ledger_rev is the booking's revision as record_reception_payment
-- expects it (p_seen_ledger_rev = number of entries); entry_rev is the revision just after that entry.
-- can_void is a HINT for the screen (the caller's own payment, under 24 h, drawer open, not voided, nothing refunded
-- against it); void_reception_payment decides.
create or replace function club_booking_ledger(p_booking uuid, p_limit int default 50, p_offset int default 0)
returns table (entry_id bigint, booking_id uuid, kind text, method text, amount_cents bigint, recorded_at timestamptz,
               actor_is_me boolean, actor_name text, reason text, reverses_entry bigint, reversed_by_entry bigint,
               session_id uuid, session_open boolean, entry_rev int, ledger_rev int, can_void boolean, total_matches bigint)
language plpgsql stable security definer set search_path = public as $$
declare c uuid; r int; me uuid := auth.uid(); rev int;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if coalesce(p_offset, 0) < 0 then raise exception 'bad_offset'; end if;
  select b.club_id into c from bookings b where b.id = p_booking;
  -- OD-3 (decided 11 Dec): a booking's money entries are the club's internal money: members only
  if c is null or not club_member_rank_at_least(c, 1) then raise exception 'not_found'; end if;
  r := club_rank(c);
  -- WS3 (review round 2): the D-M1 window, on the booking's club day (club_money_day_visible; the owner any day)
  if not club_money_day_visible(c, (select (b.start_at at time zone k.timezone)::date from bookings b join clubs k on k.id = b.club_id
                                     where b.id = p_booking)) then raise exception 'outside_money_window'; end if;
  select count(*)::int into rev from club_ledger l where l.booking_id = p_booking;
  return query
  with e as (
    select l.*, row_number() over (order by l.id)::int as n from club_ledger l where l.booking_id = p_booking),
  v as (select x.voids_id, x.id from club_ledger x where x.booking_id = p_booking and x.kind = 'void')
  select e.id, e.booking_id, e.kind, e.method, e.amount_cents, e.recorded_at,
         e.recorded_by = me,
         case when r >= 2 or e.recorded_by = me then staff_display_name(e.recorded_by) end,
         case when r >= 2 or e.recorded_by = me then e.reason end,
         e.voids_id, (select v.id from v where v.voids_id = e.id),
         e.session_id, case when e.session_id is null then null else exists (select 1 from cash_sessions s where s.id = e.session_id and s.closed_at is null) end,
         e.n, rev,
         e.kind = 'payment' and e.recorded_by = me and e.recorded_at >= now() - interval '24 hours'
           and not exists (select 1 from v where v.voids_id = e.id)
           and (e.session_id is null or exists (select 1 from cash_sessions s where s.id = e.session_id and s.closed_at is null))
           and (select y.paid_cents - e.amount_cents >= y.refunded_cents from booking_money(e.booking_id) y),
         count(*) over ()
    from e
   order by e.id desc
   offset coalesce(p_offset, 0)
   limit least(greatest(coalesce(p_limit, 50), 1), 200);
end $$;
revoke all on function club_booking_ledger(uuid, int, int) from public, anon;
grant execute on function club_booking_ledger(uuid, int, int) to authenticated;

-- Who registered arrival or no-show, and when: the current state (current = true) and every late registration
-- (booking_desk_events, 0146), oldest first. late_minutes: minutes after the booking's start (0 when on time).
-- mark_arrived / undo_arrived / mark_no_show / undo_no_show keep only the current state on the booking (0143); a later
-- undo erases the earlier actor there. That is 0143's design, not changed here: the late-arrival audit rows stay.
create or replace function club_booking_attendance(p_booking uuid)
returns table (kind text, at timestamptz, actor_is_me boolean, actor_name text, late_minutes int, current boolean)
language plpgsql stable security definer set search_path = public as $$
declare b bookings%rowtype; me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select * into b from bookings where id = p_booking;
  if not found or not club_rank_at_least(b.club_id, 1) then raise exception 'not_found'; end if;
  return query
  select x.kind, x.at, x.by = me, staff_display_name(x.by), x.late, x.cur from (
    select 'arrived'::text kind, b.arrived_at at, b.arrived_by by,
           greatest(0, floor(extract(epoch from (b.arrived_at - b.start_at)) / 60))::int late, true cur
     where b.arrived_at is not null
    union all
    select 'no_show', b.no_show_at, b.no_show_by, null::int, true where b.status = 'no_show'
    union all
    select e.kind, e.at, e.by_profile, e.late_minutes, false from booking_desk_events e where e.booking_id = p_booking
  ) x
  order by x.cur, x.at;
end $$;
revoke all on function club_booking_attendance(uuid) from public, anon;
grant execute on function club_booking_attendance(uuid) to authenticated;
