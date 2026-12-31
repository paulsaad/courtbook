-- FIXTURE, never run on staging: the probes as merged in 8bb968f8 (#389), kept to reproduce staging run #331 in
-- m1_0126_verify_cases.sh (K0). The live file is supabase/live/m1_0126_probes.sql.
-- 0126 (M1 restrict) behavioural probes. The caller wraps this file IN ONE TRANSACTION THAT IS ROLLED BACK (the workflow
-- writes begin; ... rollback;): nothing here is kept. Rows: item|detail|OK or STOP; every row must be OK.
-- Rewritten 9 Dec (review of #389): the probes no longer pass on an empty dataset. They create their own data: a
-- temporary player with a confirmed booking at a free hour 60 days ahead and its paid payment, and a temporary staff member
-- of that club. Then, for THAT booking and THAT payment:
--   2  the owner reads both through the tables (the data exists and the owner policy admits it),
--   3  the staff member cannot read the booking through the table,  4  nor the payment,
--   5  the staff member sees the booking through desk_bookings,     6  and its payment state through desk_payment_states,
--   7  the staff member's cancel_booking gets not_found,            8  and the booking is unchanged afterwards.
-- If the data cannot be made (row 1), every other row is STOP "not tested": the probes never pass vacuously.
create temp table m1_probe (n int, item text, detail text, verdict text) on commit drop;
do $$
declare
  v_me text := current_user;
  v_club uuid; v_court uuid; v_start timestamptz;
  v_player uuid := gen_random_uuid(); v_staff uuid := gen_random_uuid();
  v_booking uuid := gen_random_uuid(); v_payment uuid := gen_random_uuid();
  v_ok boolean := false; v_err text := 'no active court to book';
  own_b int; own_p int; st_b int; st_p int; desk_n int; desk_pay text; msg text; before_row text; after_row text;
  i int;
begin
  -- 1 the data, as the migration role
  select ct.club_id, ct.id into v_club, v_court from courts ct where ct.active order by ct.club_id, ct.id limit 1;
  if v_court is not null then
    begin
      insert into auth.users (id, phone) values (v_player, '+96100' || floor(random() * 9000000 + 1000000)::text),
                                                (v_staff,  '+96100' || floor(random() * 9000000 + 1000000)::text);
      update profiles set name = 'zz m1 probe', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
       where id in (v_player, v_staff);
      insert into club_staff (club_id, profile_id) values (v_club, v_staff);
    exception when others then v_err := 'accounts: ' || sqlerrm; v_court := null;
    end;
  end if;
  if v_court is not null then
    for i in 0..47 loop
      v_start := date_trunc('day', now()) + interval '60 days' + make_interval(hours => i);
      begin
        insert into bookings (id, club_id, court_id, player_id, start_at, end_at, status, source, created_by, price_usd, fee_usd)
        values (v_booking, v_club, v_court, v_player, v_start, v_start + interval '1 hour', 'confirmed', 'app', v_player, 20, 1);
        insert into payments (id, booking_id, club_id, profile_id, provider, amount_usd, fee_usd, total_usd, status, paid_at)
        values (v_payment, v_booking, v_club, v_player, 'simulated', 20, 1, 21, 'paid', now());
        v_ok := true;
        exit;
      exception when others then v_err := 'booking: ' || sqlerrm;   -- that hour is taken or refused: try the next one
      end;
    end loop;
  end if;
  insert into m1_probe values (1, 'setup: a temporary player''s confirmed booking and paid payment, and a temporary staff member of that club',
    case when v_ok then 'court ' || left(v_court::text, 8) || ' at ' || to_char(v_start at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC' else v_err end,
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
