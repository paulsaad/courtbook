-- dfx-090-club.1: ONE generation of the 0.9.0 club-mode device fixture (Aux's corrected plan, DEVICE-ACCEPTANCE-090
-- §1, 11 Dec night). DRAFT. Synthetic accounts and memberships only; no real club, booking, customer or person.
--   psql -v gen=<N> -v t0=<session start T, club time, on the hour, e.g. '2026-12-12 10:00'> -f load.sql
-- One transaction: a load that fails or is interrupted leaves nothing (verify.sql then finds no generation).
-- Refuses: a target that is not the marked local scratch database (staging needs its own reviewed workflow and Paul's
-- authorization: not written here), a generation that exists, an older generation not yet retired, a T that is not on
-- the hour between 08:00 and 14:00 club time (Tripoli's 60-minute grid; T+540 must end by 23:00), a database without the 0.9.0 drafts, a fixture phone equal to any real phone.
-- Desk states are made through the database's own functions acting as the synthetic accounts (staff_book_req,
-- booking_quote → reserve_quoted, open_cash_session, record_reception_payment); only times already past (B1's start,
-- B4) are written directly, as the 0.8.0 device fixture did. Money is only ever recorded through the desk functions:
-- the ledger and the access log are never written or changed directly.
\set ON_ERROR_STOP 1
begin;
select set_config('dfx.gen', :'gen', true), set_config('dfx.t0', :'t0', true);
do $$
declare
  gen int := current_setting('dfx.gen')::int;
  tag text := 'dfx-090-club.1-g' || current_setting('dfx.gen');
  tz constant text := 'Asia/Beirut';
  t0 timestamptz := (current_setting('dfx.t0')::timestamp) at time zone 'Asia/Beirut';
  town uuid; ced uuid; tri uuid; k jsonb := '{}'; acc jsonb := '{}'; b jsonb := '{}'; r record; x record; r2 record; s uuid; who text;
  e text; i int; staging boolean;
begin
  -- 1. where, and when
  -- 12 Dec (Paul's priority 2): the staging mode, used only by the reviewed workflow (.github/scripts/club-fixture-090.sh):
  -- the staging marker, the workflow's target mark and Paul's exact phrase, all three. Anything else is refused.
  staging := coalesce(current_setting('courtbook.fixture_target', true), '') = 'staging-reviewed'
             and coalesce(current_setting('courtbook.fixture_authorized', true), '') = 'load club fixture dfx-090-club.1 on staging'
             and to_regclass('staging_meta.applied') is not null;
  if not (staging or (coalesce(current_setting('courtbook.fixture_target', true), '') = 'local-disposable' and current_database() like 'club090%')) then   -- coalesce: an unset mark is NULL, and "if not NULL" would not refuse
    raise exception 'refusing: dfx-090-club.1 loads only into a marked local scratch copy of club090, or into staging through the reviewed workflow with Paul''s phrase';
  end if;
  if to_regprocedure('club_money_day_visible(uuid,date)') is null or to_regprocedure('club_remove_guest_details(uuid,uuid[],text,text,uuid)') is null
     or not exists (select 1 from information_schema.columns where table_name = 'clubs' and column_name = 'fixture_generation') then
    raise exception 'refusing: the database lacks the 0.9.0 drafts this fixture needs (0141, 0151, 0153)';
  end if;
  if gen is null or gen < 1 or gen > 99 then raise exception 'refusing: generation must be 1..99'; end if;
  -- T on the hour (Tripoli's 60-minute grid takes T1 at T+60), between 08:00 and 14:00 (B1 starts at T−30; T+540 ends by 23:00)
  if extract(minute from (t0 at time zone tz))::int <> 0 or (t0 at time zone tz)::time < '08:00' or (t0 at time zone tz)::time > '14:00' then
    raise exception 'refusing: T must be on the hour between 08:00 and 14:00 club time; got %', t0 at time zone tz;
  end if;
  if exists (select 1 from clubs where fixture_generation = tag) then raise exception 'refusing: generation % exists (spent records are never reused: load the next one)', gen; end if;
  if exists (select 1 from clubs where fixture_generation like 'dfx-090-club.1-g%' and fixture_retired_at is null) then
    raise exception 'refusing: an earlier generation is not retired yet (retire it first: one live generation at a time)';
  end if;
  select id into town from towns order by name_en limit 1;
  -- 2. accounts (local: auth.users rows; staging would create them through Supabase Auth with the same e-mails)
  for r in select * from (values ('O', 'club.owner'), ('M', 'club.manager'), ('RA', 'club.reception.a'), ('RI', 'club.reception.i'),
                                 ('R2', 'club.reception2'), ('XA', 'club.revoked.a'), ('XI', 'club.revoked.i'),
                                 ('PA', 'club.player.a'), ('PI', 'club.player.i')) v(key, local) loop
    e := r.local || '.g' || gen || '@courtbook.test';
    if staging then
      -- staging: the workflow made the sign-in through Supabase Auth (fixed id df09GG00-…-0000000000KK, confirmed e-mail,
      -- password from the secret) just before this transaction; it must be that fresh account and nothing else
      select id into s from auth.users where lower(email) = e;
      if s is null then raise exception 'refusing: % has no sign-in (the workflow creates it first)', e; end if;
      if s::text !~ ('^df09' || lpad(gen::text, 2, '0') || '00-0000-4000-8000-0000000000[0-9]{2}$') then raise exception 'refusing: % is not a fixture sign-in (id %)', e, s; end if;
      if exists (select 1 from club_staff where profile_id = s) or exists (select 1 from bookings where player_id = s or created_by = s)
         or exists (select 1 from profiles where id = s and name is not null) then
        raise exception 'refusing: % is already in use', e;
      end if;
    else
      if exists (select 1 from auth.users where lower(email) = e) then raise exception 'refusing: % exists already', e; end if;
      insert into auth.users (id, email) values (gen_random_uuid(), e) returning id into s;
    end if;
    update profiles set name = 'Fixture ' || r.key || ' g' || gen, rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
     where id = s;
    acc := acc || jsonb_build_object(r.key, s);
  end loop;
  -- 3. the two clubs: real (not demo), approved by this script with the fixture reason, pay at the club, no contact phone
  insert into clubs (name, slug, timezone, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes,
                     booking_window_days, hold_minutes, max_upcoming_bookings, service_fee_usd, payment_mode, is_demo, active, town_id,
                     address, lat, lng, approval_reason, fixture_generation)
  values ('Fixture Cedars g' || gen, 'fx-cedars-g' || gen, tz, 30, 6, '07:00', '23:00', 60, 180, 14, 10, 20, 0, 'at_desk', false, true, town,
          'Fixture road (synthetic)', 34.25, 35.66, 'dfx-090-club.1 synthetic fixture', tag) returning id into ced;
  insert into clubs (name, slug, timezone, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes,
                     booking_window_days, hold_minutes, max_upcoming_bookings, service_fee_usd, payment_mode, is_demo, active, town_id,
                     address, lat, lng, approval_reason, fixture_generation)
  values ('Fixture Tripoli g' || gen, 'fx-tripoli-g' || gen, tz, 60, 6, '07:00', '23:00', 60, 120, 14, 10, 20, 0, 'at_desk', false, true, town,
          'Fixture road (synthetic)', 34.43, 35.84, 'dfx-090-club.1 synthetic fixture', tag) returning id into tri;
  for r in select * from (values ('PADEL1', 'Padel 1', 'padel', 1), ('PADEL2', 'Padel 2', 'padel', 2), ('PADEL3', 'Padel 3', 'padel', 3),
                                 ('PADEL4', 'Padel 4', 'padel', 4), ('TENNIS1', 'Tennis 1', 'tennis', 5), ('TENNIS2', 'Tennis 2', 'tennis', 6),
                                 ('SQUASH', 'Squash', 'squash', 7)) v(key, name, sport, sort) loop
    insert into courts (club_id, name, sport, active, sort) values (ced, r.name, r.sport::sport, true, r.sort) returning id into s;
    k := k || jsonb_build_object(r.key, s);
  end loop;
  insert into courts (club_id, name, sport, active, sort) values (tri, 'Tennis 1', 'tennis', true, 1) returning id into s;
  k := k || jsonb_build_object('TRI1', s);
  insert into courts (club_id, name, sport, active, sort) values (tri, 'Tennis 2', 'tennis', true, 2);
  insert into price_rules (club_id, weekday_mask, start_time, end_time, price_usd, label)
  values (ced, 127, '07:00', '23:00', 36, 'fixture'), (tri, 127, '07:00', '23:00', 36, 'fixture');
  -- 4. synthetic memberships (server work; these are NOT owner assignments for real clubs)
  insert into club_staff (club_id, profile_id, role) values
    (ced, (acc->>'O')::uuid, 'owner'), (ced, (acc->>'M')::uuid, 'manager'), (tri, (acc->>'M')::uuid, 'owner'),
    (ced, (acc->>'RA')::uuid, 'receptionist'), (ced, (acc->>'RI')::uuid, 'receptionist'), (tri, (acc->>'R2')::uuid, 'receptionist'),
    (ced, (acc->>'XA')::uuid, 'receptionist'), (ced, (acc->>'XI')::uuid, 'receptionist');
  -- 5. per lane (A: Padel 1, Padel 2, Tennis 1; I: Padel 3, Padel 4, Tennis 2), times relative to T, club time.
  -- Customer phones: Ofcom's TV/radio-drama mobile range +44 7700 900000–900999, which Ofcom does not allocate to anyone
  -- (non-dialable by construction); "+44 7700 900" + generation digit + lane digit + record digit
  for r in select * from (values ('A', 'RA', 'PA', 'PADEL1', 'PADEL2', 'TENNIS1', 0), ('I', 'RI', 'PI', 'PADEL3', 'PADEL4', 'TENNIS2', 1)) v(lane, rec, ply, p1, p2, t1, ld) loop
    for x in select * from (values
        ('B1', r.p1, -30, 30, 'Sami Test', 1), ('B3', r.t1, 120, 180, 'Rania Test', 3), ('B5', r.p2, 240, 360, 'Late Test', 5),
        ('B6', r.t1, 300, 360, 'Move Test', 6), ('B7', r.t1, 420, 480, 'Other Test', 7), ('B8', r.p1, 480, 540, 'Cancel Test', 8)) v(key, court, a, z, name, d) loop
      if t0 + make_interval(mins => x.a) > now() + interval '1 minute' then          -- a future time: the desk's own function
        execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', acc->>r.rec, true);
        select q.booking_id into s from staff_book_req(ced, (k->>x.court)::uuid, t0 + make_interval(mins => x.a), t0 + make_interval(mins => x.z),
                                                       x.name, '+44 7700 900' || (gen % 10) || r.ld || x.d, gen_random_uuid()) q;
        execute 'reset role';
      else                                                                             -- already started: written directly
        insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, guest_phone, created_by, price_usd, cancel_cutoff_hours)
        values (ced, (k->>x.court)::uuid, t0 + make_interval(mins => x.a), t0 + make_interval(mins => x.z), 'confirmed', 'staff', x.name,
                '+44 7700 900' || (gen % 10) || r.ld || x.d, (acc->>r.rec)::uuid, 36 * (x.z - x.a) / 60.0, 6) returning id into s;
      end if;
      b := b || jsonb_build_object(x.key || r.lane, s);
    end loop;
    -- B2: the lane's app player books 90 minutes through the app's own path (quote → reserve), pays at the desk
    execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', acc->>r.ply, true);
    select (reserve_quoted((k->>r.p2)::uuid, t0 + interval '60 minutes', t0 + interval '150 minutes', gen_random_uuid(),
                           booking_quote((k->>r.p2)::uuid, t0 + interval '60 minutes', t0 + interval '150 minutes')))->>'booking_id' into e;
    execute 'reset role';
    if e is null then raise exception 'fixture: B2% was not booked', r.lane; end if;
    b := b || jsonb_build_object('B2' || r.lane, e);
    -- B4: the day before T, 18:00–20:00 (120 min, $72), arrived (written directly: a past booking). Two $36 cash entries
    -- (F3 voids the second as "charged twice"). A literal double charge on a $36 booking cannot be made: the desk refuses
    -- a payment above what is owed (more_than_owed), so the fixture's B4 is 120 minutes and both entries are recordable.
    insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, guest_phone, created_by, price_usd, cancel_cutoff_hours, arrived_at, arrived_by)
    values (ced, (k->>r.p1)::uuid, ((t0 at time zone tz)::date - 1 + time '18:00') at time zone tz, ((t0 at time zone tz)::date - 1 + time '20:00') at time zone tz,
            'confirmed', 'staff', 'Karim Test', '+44 7700 900' || (gen % 10) || r.ld || 4, (acc->>r.rec)::uuid, 72, 6,
            ((t0 at time zone tz)::date - 1 + time '18:02') at time zone tz, (acc->>r.rec)::uuid) returning id into s;
    b := b || jsonb_build_object('B4' || r.lane, s);
    -- the lane's drawer (float $50) and the money at load, all through the desk functions as the lane's receptionist
    execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', acc->>r.rec, true);
    b := b || jsonb_build_object('D' || r.lane, open_cash_session(ced, 5000));
    execute 'reset role';
    -- each payment states what the desk saw (outstanding and ledger revision), as the desk screen does
    for x in select * from (values ('B2', 2000, 'card'), ('B4', 3600, 'cash'), ('B4', 3600, 'cash')) v(key, cents, method) loop   -- B4 twice (F3 voids the second)
      select mo.outstanding_cents, (select count(*)::int from club_ledger l where l.booking_id = mo.booking_id) into r2
        from booking_money((b->>(x.key || r.lane))::uuid) mo;
      execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', acc->>r.rec, true);
      perform record_reception_payment((b->>(x.key || r.lane))::uuid, x.cents, x.method, gen_random_uuid(), r2.outstanding_cents, r2.count);
      execute 'reset role';
    end loop;
  end loop;
  -- T1: Fixture Tripoli, its receptionist's walk-in (club switching, isolation)
  execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', acc->>'R2', true);
  select q.booking_id into s from staff_book_req(tri, (k->>'TRI1')::uuid, t0 + interval '60 minutes', t0 + interval '120 minutes', 'Tripoli Test',
                                                 '+44 7700 900' || (gen % 10) || '29', gen_random_uuid()) q;
  execute 'reset role';
  b := b || jsonb_build_object('T1', s);
  -- 6. no fixture phone equals a real person's, and the generation's map for verify.sql and the session record
  if exists (select 1 from profiles p where p.phone is not null and phone_digits(p.phone) like '447700900%') then
    raise exception 'refusing: a real profile holds a number in the fixture range';
  end if;
  perform set_config('dfx.map', jsonb_build_object('generation', tag, 't0', t0, 'cedars', ced, 'tripoli', tri, 'accounts', acc, 'courts', k, 'records', b)::text, true);
  raise notice 'dfx-090-club.1 g% loaded: Fixture Cedars %, Fixture Tripoli %, % accounts, % records', gen, ced, tri,
    (select count(*) from jsonb_object_keys(acc)), (select count(*) from jsonb_object_keys(b));
end $$;
select current_setting('dfx.map') as generation_map;
commit;
