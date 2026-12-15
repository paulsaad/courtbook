-- 0126 (M1 restrict) behavioural probes. The caller wraps this file IN ONE TRANSACTION THAT IS ROLLED BACK (the workflow
-- writes begin; ... rollback;): nothing here is kept. Rows: item|detail|OK or STOP; every row must be OK.
-- Rewritten 9 Dec (review of #389): the probes no longer pass on an empty dataset. Setup corrected 9 Dec after staging
-- run #331: the probes no longer depend on any existing club. On staging the demo club is "at the desk", so the payment the
-- probes need was refused (wrong_payment_mode, payments_no_money_at_desk) at every open hour, and the hour loop reported
-- only its last error (outside_opening_hours, 01:00 local). Now everything is made for the probes and kept in variables,
-- inside the caller's rolled-back transaction, with explicit settings and no loop:
--   a temporary demo club (simulated payments are only allowed for a demo club), time zone Asia/Beirut, open 08:00-22:00,
--   60-minute grid, 60-120 minute bookings, a 14-day window; one court; a price rule for every day 08:00-22:00;
--   a temporary player with a confirmed 60-minute booking two days ahead at 10:00 local (inside the window and the hours)
--   and its paid simulated payment; a temporary staff member of that club.
-- Each setup step reports its own error. Then, for THAT booking and THAT payment:
--   2  the owner reads both through the tables (the data exists and the owner policy admits it),
--   3  the staff member cannot read the booking through the table,  4  nor the payment,
--   5  the staff member sees the booking through desk_bookings,     6  and its payment state through desk_payment_states,
--   7  the staff member's cancel_booking gets not_found,            8  and the booking is unchanged afterwards.
-- If the data cannot be made (row 1), every other row is STOP "not tested": the probes never pass vacuously.
create temp table m1_probe (n int, item text, detail text, verdict text) on commit drop;
do $$
declare
  v_me text := current_user;
  v_tag text := substr(md5(random()::text), 1, 10);
  v_club uuid := gen_random_uuid(); v_court uuid := gen_random_uuid(); v_start timestamptz;
  v_player uuid := gen_random_uuid(); v_staff uuid := gen_random_uuid();
  v_booking uuid := gen_random_uuid(); v_payment uuid := gen_random_uuid();
  v_ok boolean := false; v_step text;
  own_b int; own_p int; st_b int; st_p int; desk_n int; desk_pay text; msg text; before_row text; after_row text;
begin
  -- 1 the data, as the migration role, one step at a time so a failure names its step
  begin
    v_step := 'club';
    insert into clubs (id, name, slug, timezone, slot_minutes, cancel_cutoff_hours, open_time, close_time,
                       min_booking_minutes, max_booking_minutes, booking_window_days, is_demo, payment_mode)
    values (v_club, 'zz m1 probe ' || v_tag, 'zz-m1-probe-' || v_tag, 'Asia/Beirut', 60, 6, '08:00', '22:00',
            60, 120, 14, true, 'simulated');
    v_step := 'court';
    insert into courts (id, club_id, name, sport, surface, sort) values (v_court, v_club, 'zz m1 probe', 'padel', 'test', 941);
    v_step := 'price rule';
    insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label)
    values (v_club, null, 127, '08:00', '22:00', 20, 'zz m1 probe');
    v_step := 'accounts';
    insert into auth.users (id, phone) values (v_player, '+96100' || floor(random() * 9000000 + 1000000)::text),
                                              (v_staff,  '+96100' || floor(random() * 9000000 + 1000000)::text);
    update profiles set name = 'zz m1 probe', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
     where id in (v_player, v_staff);
    v_step := 'staff';
    insert into club_staff (club_id, profile_id) values (v_club, v_staff);
    v_step := 'booking';
    v_start := ((now() at time zone 'Asia/Beirut')::date + 2 + time '10:00') at time zone 'Asia/Beirut';
    insert into bookings (id, club_id, court_id, player_id, start_at, end_at, status, source, created_by, price_usd, fee_usd)
    values (v_booking, v_club, v_court, v_player, v_start, v_start + interval '1 hour', 'confirmed', 'app', v_player, 20, 1);
    v_step := 'payment';
    insert into payments (id, booking_id, club_id, profile_id, provider, amount_usd, fee_usd, total_usd, status, paid_at)
    values (v_payment, v_booking, v_club, v_player, 'simulated', 20, 1, 21, 'paid', now());
    v_ok := true;
  exception when others then v_ok := false; msg := v_step || ': ' || sqlerrm;
  end;
  insert into m1_probe values (1, 'setup: a temporary club and court, a temporary player''s confirmed booking and paid payment, and a temporary staff member',
    case when v_ok then 'club zz-m1-probe-' || v_tag || ', ' || to_char(v_start at time zone 'Asia/Beirut', 'YYYY-MM-DD HH24:MI') || ' Beirut' else msg end,
    case when v_ok then 'OK' else 'STOP' end);
  if not v_ok then
    insert into m1_probe select n, item, 'not tested: no booking', 'STOP' from (values
      (2, 'the owner reads that booking and payment through the tables'), (3, 'staff cannot read that booking through the table'),
      (4, 'staff cannot read that payment through the table'), (5, 'staff sees that booking through desk_bookings'),
      (6, 'staff sees that payment''s state through desk_payment_states'), (7, 'staff cancel_booking on it gets not_found'),
      (8, 'the booking is unchanged after that attempt')) v(n, item);
    return;
  end if;
  before_row := (select row(b.*)::text from bookings b where b.id = v_booking);

  -- as the owner (results kept in variables: the probe table belongs to the migration role)
  perform set_config('request.jwt.claim.sub', v_player::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_player, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select count(*) into own_b from bookings where id = v_booking;
  select count(*) into own_p from payments where id = v_payment;
  perform set_config('role', v_me, true);

  -- as the staff member
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select count(*) into st_b from bookings where id = v_booking;
  select count(*) into st_p from payments where id = v_payment;
  begin
    select count(*) into desk_n from desk_bookings(v_club, v_start - interval '1 day', v_start + interval '1 day') d where d.id = v_booking;
  exception when others then desk_n := -1; msg := sqlerrm;
  end;
  begin
    select string_agg(d.status, ',') into desk_pay from desk_payment_states(array[v_booking]) d where d.booking_id = v_booking;
  exception when others then desk_pay := 'error: ' || sqlerrm;
  end;
  msg := null;
  begin perform cancel_booking(v_booking, false); msg := 'no error (cancelled?)'; exception when others then msg := sqlerrm; end;
  perform set_config('role', v_me, true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  after_row := (select row(b.*)::text from bookings b where b.id = v_booking);

  insert into m1_probe values
    (2, 'the owner reads that booking and payment through the tables', own_b || ' booking, ' || own_p || ' payment',
        case when own_b = 1 and own_p = 1 then 'OK' else 'STOP' end),
    (3, 'staff cannot read that booking through the table', st_b || ' rows', case when st_b = 0 then 'OK' else 'STOP' end),
    (4, 'staff cannot read that payment through the table', st_p || ' rows', case when st_p = 0 then 'OK' else 'STOP' end),
    (5, 'staff sees that booking through desk_bookings', desk_n || ' rows', case when desk_n = 1 then 'OK' else 'STOP' end),
    (6, 'staff sees that payment''s state through desk_payment_states', coalesce(desk_pay, 'none'),
        case when desk_pay = 'paid' then 'OK' else 'STOP' end),
    (7, 'staff cancel_booking on it gets not_found', msg, case when msg = 'not_found' then 'OK' else 'STOP' end),
    (8, 'the booking is unchanged after that attempt', case when after_row = before_row then 'unchanged' else 'CHANGED' end,
        case when after_row is not distinct from before_row and before_row is not null then 'OK' else 'STOP' end);
end $$;
select item, detail, verdict from m1_probe order by n;
