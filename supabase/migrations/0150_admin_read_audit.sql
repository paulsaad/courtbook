-- 0150 (PROPOSAL, overnight 16 Dec, WS3 finding A-1; NOT applied anywhere but local scratch databases): two 0.9.0 reads
-- answer a platform admin who is not a member WITHOUT recording it, contrary to D-A1 and to 0141's own header ("A platform
-- admin reads them only under D-A1 (club_can), audited like every admin access"):
--   booking_notes_list  the desk's private notes on a booking (club_rank_at_least lets an admin through silently)
--   club_overview       today's activity with customer names
-- Both now record the admin's read in admin_support_access (m1_admin_support, 0125: only for an admin who is not a member
-- of that club, exactly as the desk reads do). Nothing else changes: same checks, same answers, same grants; the two
-- functions become VOLATILE because they may write that row. The function bodies below are the current definitions
-- (pg_get_functiondef at 0149) with ONE added line each (marked 0150).
alter table admin_support_access drop constraint if exists admin_support_access_action_check;
alter table admin_support_access add constraint admin_support_access_action_check check (action = any (array['admin_booking_summary'::text, 'desk_bookings'::text,
  'desk_cancelled_bookings'::text, 'desk_occupancy'::text, 'desk_booking'::text, 'desk_payment_states'::text, 'club_cancel_booking'::text, 'club_customers'::text,
  'club_find_bookings'::text, 'club_booking_contacts'::text, 'club_recent_guests'::text, 'club_overview'::text, 'booking_notes_list'::text]));

CREATE OR REPLACE FUNCTION public.club_overview(p_club uuid, p_day date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  c clubs%rowtype; v_day date; v_now timestamptz := now(); r jsonb; v_rank int; open_r tstzmultirange; day_r tstzrange; m jsonb;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into c from clubs where id = p_club;
  if not found or not club_rank_at_least(p_club, 1) then raise exception 'forbidden'; end if;
  perform m1_admin_support('club_overview', p_club);   -- 0150: a platform admin's read is recorded (D-A1)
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
end $function$;

CREATE OR REPLACE FUNCTION public.booking_notes_list(p_booking uuid)
 RETURNS TABLE(note_id bigint, body text, created_at timestamp with time zone, created_by_name text, mine boolean, withdrawn_at timestamp with time zone, withdrawn_by_name text, purged boolean, can_withdraw boolean)
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select club_id into c from bookings where id = p_booking;
  if not found or not club_rank_at_least(c, 1) then raise exception 'forbidden'; end if;
  perform m1_admin_support('booking_notes_list', c, p_booking);   -- 0150: as 0141's header promised (audited admin read)
  return query
  select n.id, n.body, n.created_at, coalesce(p.name, '(closed account)'), n.created_by = auth.uid(),
         n.withdrawn_at, w.name, n.purged_at is not null,
         n.body is not null and ((n.created_by = auth.uid() and n.created_at > now() - interval '24 hours') or club_rank_at_least(c, 3))
    from booking_notes n left join profiles p on p.id = n.created_by left join profiles w on w.id = n.withdrawn_by
   where n.booking_id = p_booking order by n.created_at, n.id;
end $function$;
