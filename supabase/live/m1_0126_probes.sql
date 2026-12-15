-- 0126 (M1 restrict) behavioural probes, run after the postcheck IN ONE TRANSACTION THAT IS ROLLED BACK (the workflow
-- wraps it in begin; ... rollback;). A temporary player, a temporary staff member of a club and the existing admin role
-- are impersonated; nothing is kept. Rows: item|detail|OK or STOP.
create temp table m1_probe (item text, detail text, verdict text) on commit drop;
do $$
declare
  v_club uuid; v_player uuid := gen_random_uuid(); v_staff uuid := gen_random_uuid(); v_other uuid;
  n_table int; n_desk int; msg text := 'no other booking at this club to try'; v_me text := current_user;
begin
  select c.id into v_club from clubs c where exists (select 1 from courts ct where ct.club_id = c.id and ct.active) order by c.id limit 1;
  select b.id into v_other from bookings b where b.club_id = v_club and b.player_id is not null limit 1;
  insert into auth.users (id, phone) values (v_player, '+96100' || floor(random() * 9000000 + 1000000)::text),
                                            (v_staff,  '+96100' || floor(random() * 9000000 + 1000000)::text);
  insert into club_staff (club_id, profile_id) values (v_club, v_staff);
  -- as the temporary staff member (results kept in variables: the probe table belongs to the migration role)
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  perform set_config('role', 'authenticated', true);
  select count(*) into n_table from bookings where club_id = v_club;
  select count(*) into n_desk from desk_bookings(v_club, now() - interval '1 day', now() + interval '6 day');
  if v_other is not null then
    begin perform cancel_booking(v_other, false); msg := 'cancelled'; exception when others then msg := sqlerrm; end;
  end if;
  perform set_config('role', v_me, true);           -- back to the migration role
  perform set_config('request.jwt.claim.sub', '', true);
  insert into m1_probe values
    ('staff reads only own bookings through the table', n_table || ' rows', case when n_table = 0 then 'OK' else 'STOP' end),
    ('staff still reads the club through desk_bookings (information)', n_desk || ' rows', 'OK'),
    ('staff cannot cancel another''s booking through cancel_booking', msg,
       case when msg in ('not_found', 'no other booking at this club to try') then 'OK' else 'STOP' end);
end $$;
select item, detail, verdict from m1_probe;
