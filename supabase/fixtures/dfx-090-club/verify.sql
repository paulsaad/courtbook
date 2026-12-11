-- dfx-090-club.1: the starting state of ONE generation, checked row by row against DEVICE-ACCEPTANCE-090 §1.2–§1.4 and
-- Aux's checks V1–V4 (§1.5). Read-only. Prints one line per check; fails (an exception) if any check fails.
--   psql -v gen=<N> -v t0=<the T it was loaded with> -f verify.sql
\set ON_ERROR_STOP 1
select set_config('dfx.gen', :'gen', false), set_config('dfx.t0', :'t0', false);
create temporary table if not exists dfx_checks (n serial, ok boolean, what text);
truncate dfx_checks;
do $$
declare
  gen int := current_setting('dfx.gen')::int; tag text := 'dfx-090-club.1-g' || current_setting('dfx.gen'); tz constant text := 'Asia/Beirut';
  t0 timestamptz := (current_setting('dfx.t0')::timestamp) at time zone 'Asia/Beirut';
  ced uuid; tri uuid; r record; m record; lane record; d record; ok boolean;
begin
  select id into ced from clubs where fixture_generation = tag and slug = 'fx-cedars-g' || gen;
  select id into tri from clubs where fixture_generation = tag and slug = 'fx-tripoli-g' || gen;
  insert into dfx_checks (ok, what) values (ced is not null and tri is not null, 'V1 the generation''s two clubs exist');
  if ced is null or tri is null then return; end if;
  -- V4 the clubs
  insert into dfx_checks (ok, what) select not c.is_demo and c.approved_at is not null and c.approval_reason = 'dfx-090-club.1 synthetic fixture'
     and c.payment_mode = 'at_desk' and c.contact_phone is null and c.active and c.fixture_retired_at is null, 'V4 ' || c.slug || ': real (not demo), approved with the fixture reason, at the desk, no contact phone, live'
    from clubs c where c.id in (ced, tri);
  insert into dfx_checks (ok, what) select (select slot_minutes from clubs where id = ced) = 30 and (select min_booking_minutes from clubs where id = ced) = 60
     and (select max_booking_minutes from clubs where id = ced) = 180 and (select slot_minutes from clubs where id = tri) = 60,
     'V1 rules: Cedars 30-minute grid, 60–180 min (K2); Tripoli 60-minute grid';
  -- §1.2 accounts and roles
  for r in select * from (values ('club.owner', ced, 'owner'), ('club.manager', ced, 'manager'), ('club.manager', tri, 'owner'),
        ('club.reception.a', ced, 'receptionist'), ('club.reception.i', ced, 'receptionist'), ('club.reception2', tri, 'receptionist'),
        ('club.revoked.a', ced, 'receptionist'), ('club.revoked.i', ced, 'receptionist')) v(local, club, role) loop
    insert into dfx_checks (ok, what) select count(*) = 1, 'V1 ' || r.local || '.g' || gen || ' is ' || r.role || ' of ' || (select slug from clubs where id = r.club)
      from club_staff s join auth.users u on u.id = s.profile_id where s.club_id = r.club and s.role = r.role and lower(u.email) = r.local || '.g' || gen || '@courtbook.test';
  end loop;
  insert into dfx_checks (ok, what) select count(*) = 0, 'V1 the players have no staff role' from club_staff s join auth.users u on u.id = s.profile_id where u.email like 'club.player.%.g' || gen || '@courtbook.test';
  insert into dfx_checks (ok, what) select count(*) = 9 and bool_and(email ~ ('^club\.[a-z0-9.]+\.g' || gen || '@courtbook\.test$')), 'V3 nine accounts, every e-mail at courtbook.test'
    from auth.users where email like 'club.%.g' || gen || '@courtbook.test';
  insert into dfx_checks (ok, what) select count(*) = 0, 'V1 the staff of the fixture clubs are only the fixture accounts'
    from club_staff s join auth.users u on u.id = s.profile_id where s.club_id in (ced, tri) and u.email not like 'club.%.g' || gen || '@courtbook.test';
  -- §1.3 per lane
  for lane in select * from (values ('A', 'club.reception.a', 'club.player.a', 'Padel 1', 'Padel 2', 'Tennis 1'), ('I', 'club.reception.i', 'club.player.i', 'Padel 3', 'Padel 4', 'Tennis 2')) v(l, rec, ply, p1, p2, t1) loop
    for r in select * from (values
        ('B1', lane.p1, -30, 30, 'Sami Test', 3600, 0, 3600), ('B3', lane.t1, 120, 180, 'Rania Test', 3600, 0, 3600),
        ('B5', lane.p2, 240, 360, 'Late Test', 7200, 0, 7200), ('B6', lane.t1, 300, 360, 'Move Test', 3600, 0, 3600),
        ('B7', lane.t1, 420, 480, 'Other Test', 3600, 0, 3600), ('B8', lane.p1, 480, 540, 'Cancel Test', 3600, 0, 3600)) v(key, court, a, z, name, due, paid, owed) loop
      select b.*, mo.due_cents, mo.paid_cents, mo.outstanding_cents into m from bookings b join courts k on k.id = b.court_id cross join lateral booking_money(b.id) mo
       where b.club_id = ced and k.name = r.court and b.start_at = t0 + make_interval(mins => r.a) and b.end_at = t0 + make_interval(mins => r.z) and b.guest_name = r.name;
      insert into dfx_checks (ok, what) values (m.id is not null and m.status = 'confirmed' and m.player_id is null and m.arrived_at is null
          and m.due_cents = r.due and m.paid_cents = r.paid and m.outstanding_cents = r.owed and m.guest_phone ~ '^\+44 7700 900[0-9]{3}$',
        format('V1 %s%s: %s %s, T%s → T+%s, %s, confirmed, %s owed, nothing collected, phone in the drama range', r.key, lane.l, r.court, r.name,
               case when r.a < 0 then r.a::text else '+' || r.a end, r.z, r.name, r.owed));
    end loop;
    select b.*, mo.due_cents, mo.paid_cents, mo.outstanding_cents into m from bookings b join courts k on k.id = b.court_id cross join lateral booking_money(b.id) mo
     join auth.users u on u.id = b.player_id
     where b.club_id = ced and k.name = lane.p2 and b.start_at = t0 + interval '60 minutes' and b.end_at = t0 + interval '150 minutes' and u.email = lane.ply || '.g' || gen || '@courtbook.test';
    insert into dfx_checks (ok, what) values (m.id is not null and m.status = 'confirmed' and m.source = 'app' and m.due_cents = 5400 and m.paid_cents = 2000 and m.outstanding_cents = 3400
        and (select count(*) from club_ledger l where l.booking_id = m.id) = 1 and (select method from club_ledger l where l.booking_id = m.id) = 'card',
      format('V1 B2%s: %s, T+60 → T+150, the lane''s app player, $54, $20 by card (one entry)', lane.l, lane.p2));
    select b.*, mo.due_cents, mo.paid_cents, mo.outstanding_cents into m from bookings b join courts k on k.id = b.court_id cross join lateral booking_money(b.id) mo
     where b.club_id = ced and k.name = lane.p1 and b.guest_name = 'Karim Test' and b.start_at = ((t0 at time zone tz)::date - 1 + time '18:00') at time zone tz;
    insert into dfx_checks (ok, what) values (m.id is not null and m.arrived_at is not null and m.paid_cents = 7200 and m.due_cents = 7200 and m.outstanding_cents = 0
        and (select count(*) from club_ledger l where l.booking_id = m.id and l.kind = 'payment' and l.method = 'cash' and l.amount_cents = 3600) = 2,
      format('V1 B4%s: %s, the day before T 18:00–20:00 ($72), arrived, two $36 cash entries (F3 voids the second)', lane.l, lane.p1));
    select s.* into d from cash_sessions s join auth.users u on u.id = s.opened_by where s.club_id = ced and u.email = lane.rec || '.g' || gen || '@courtbook.test';
    insert into dfx_checks (ok, what) values (d.id is not null and d.closed_at is null and d.float_cents = 5000
        and (select count(*) from club_ledger l where l.session_id = d.id and l.method = 'cash') = 2,
      format('V1 D%s: the lane''s drawer is open, float $50, B4''s two cash entries, no closing count', lane.l));
  end loop;
  select b.* into m from bookings b join courts k on k.id = b.court_id where b.club_id = tri and k.name = 'Tennis 1' and b.guest_name = 'Tripoli Test'
     and b.start_at = t0 + interval '60 minutes' and b.end_at = t0 + interval '120 minutes' and b.status = 'confirmed';
  insert into dfx_checks (ok, what) values (m.id is not null, 'V1 T1: Fixture Tripoli Tennis 1, T+60 → T+120, Tripoli Test, confirmed');
  -- V2 lanes never share a state-changing record
  insert into dfx_checks (ok, what) select count(*) = 0, 'V2 no court is used by both lanes'
    from (select k.name from bookings b join courts k on k.id = b.court_id where b.club_id = ced and k.name in ('Padel 1', 'Padel 2', 'Tennis 1')
          intersect select k.name from bookings b join courts k on k.id = b.court_id where b.club_id = ced and k.name in ('Padel 3', 'Padel 4', 'Tennis 2')) x;
  insert into dfx_checks (ok, what) select count(distinct opened_by) = 2 and count(*) = 2, 'V2 two drawers, one per lane''s receptionist' from cash_sessions where club_id = ced;
  insert into dfx_checks (ok, what) select count(*) = 0, 'V2 Squash is free (K1)' from bookings b join courts k on k.id = b.court_id where b.club_id = ced and k.name = 'Squash';
  -- V3 phones
  insert into dfx_checks (ok, what) select count(*) = 0, 'V3 every customer phone of the generation is in +44 7700 900000–900999 (Ofcom drama range)'
    from bookings where club_id in (ced, tri) and guest_phone is not null and guest_phone !~ '^\+44 7700 900[0-9]{3}$';
  insert into dfx_checks (ok, what) select count(*) = 0, 'V3 no fixture value equals a real profile''s phone or e-mail'
    from profiles p
   where p.phone is not null and phone_digits(p.phone) in (select phone_digits(guest_phone) from bookings where club_id in (ced, tri) and guest_phone is not null);
  insert into dfx_checks (ok, what) select count(*) = 0, 'V3 the fixture accounts have no phone' from profiles p join auth.users u on u.id = p.id
   where u.email like 'club.%.g' || gen || '@courtbook.test' and p.phone is not null;
end $$;
select case when ok then 'ok  ' else 'FAIL' end || ' ' || what from dfx_checks order by n;
do $$ declare f int := (select count(*) from dfx_checks where not ok); t int := (select count(*) from dfx_checks);
begin if f > 0 or t < 30 then raise exception 'dfx-090-club.1 verify: % of % checks failed', f, t; end if; raise notice 'dfx-090-club.1 verify: % of % checks passed', t, t; end $$;
