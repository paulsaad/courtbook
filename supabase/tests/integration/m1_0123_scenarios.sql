-- Review item 10.10 (7 Dec): the same cancellation scenarios, run unchanged on two databases (m1_0123.sh):
--   OLD  migrations through 0124, before M1: the desk cancels with cancel_booking (its staff path, 0105)
--   NEW  the final chain through 0126: the desk cancels with club_cancel_booking (0125), the only staff path
-- psql variable :cancel_fn names the staff function. Autocommit: every statement commits, so commit-time
-- notices fire as in production. Output: one normalized line per scenario; the two outputs must be identical.
\set ON_ERROR_STOP 1
\pset format unaligned
\pset tuples_only on
set client_min_messages = warning;
create temp table kept (k text primary key, v text);
create function pg_temp.r(who uuid, q text) returns text language plpgsql as $f$
declare res text;
begin
  perform set_config('request.jwt.claim.sub', coalesce(who::text, ''), true);
  execute 'set local role authenticated';
  begin
    if q ~* '^\s*select' then execute q into res; else execute q; end if;
    res := coalesce(nullif(res, ''), 'ok');
  exception when others then res := 'ERR ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', true);
  return res;
end $f$;
create function pg_temp.s(q text) returns text language plpgsql as $f$
declare res text;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role service_role';
  begin
    if q ~* '^\s*select' then execute q into res; else execute q; end if;
    res := coalesce(nullif(res, ''), 'ok');
  exception when others then res := 'ERR ' || sqlerrm;
  end;
  execute 'reset role';
  return res;
end $f$;
create function pg_temp.u(n int) returns uuid language sql as $$ select ('e1000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql as $$ select ('e1000000-0000-4000-8000-0000000000c' || n)::uuid $$;
create function pg_temp.club() returns uuid language sql as $$ select id from clubs where slug = 'batroun' $$;
create function pg_temp.at(d int, hhmm text) returns timestamptz language sql as $$ select ((current_date + d)::timestamp + hhmm::time) at time zone 'Asia/Beirut' $$;
create function pg_temp.keep(k text, v text) returns void language sql as $$ insert into kept values (k, v) on conflict (k) do update set v = excluded.v $$;
create function pg_temp.got(k text) returns text language sql as $$ select v from kept where kept.k = got.k $$;
create function pg_temp.uid(x text) returns uuid language sql as $$ select case when x ~ '^[0-9a-f-]{36}' then left(x, 36)::uuid end $$;

insert into auth.users (id, phone) select pg_temp.u(n), '+9617662000' || lpad(n::text, 2, '0') from generate_series(1, 12) n;
update profiles set name = 'zz m ' || right(id::text, 2), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id in (select pg_temp.u(n) from generate_series(1, 12) n);
insert into club_staff (club_id, profile_id) values (pg_temp.club(), pg_temp.u(11));   -- u11: the club's desk
update clubs set max_upcoming_bookings = 20, cancel_cutoff_hours = 6 where id = pg_temp.club();
insert into courts (id, club_id, name, sport, sort) select pg_temp.c(n), pg_temp.club(), 'zz-m1-' || n, 'padel', 940 + n from generate_series(1, 6) n;
insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label)
select pg_temp.club(), pg_temp.c(n), 127, '00:00', '23:59', 25, 'test' from generate_series(1, 6) n;

-- Each group is created AND cancelled while the club is in that group's payment mode (as in real use). The staff
-- cancellation of each case is its own transaction; the cutoff is set per case (0 h: before it, 1000 h: after it).
create function pg_temp.cancel(k text, cc boolean) returns void language sql as $$
  select pg_temp.keep('x_' || k, pg_temp.r(pg_temp.u(11), format('select %s(%L, %s)::text', current_setting('zz.cancel_fn'), pg_temp.uid(pg_temp.got(k)), case when cc then 'true' else 'false' end))) $$;
select set_config('zz.cancel_fn', :'cancel_fn', false);

-- desk bookings (pay at the club): cancelled by the club as club-caused, and not
update clubs set payment_mode = 'at_desk', cancel_cutoff_hours = 0 where id = pg_temp.club();
select pg_temp.keep('desk_club', pg_temp.r(pg_temp.u(1), format('select booking_id::text from book_at_desk(%L,%L,%L,%L)', pg_temp.c(1), pg_temp.at(3,'10:00'), pg_temp.at(3,'11:00'), gen_random_uuid())));
select pg_temp.keep('desk_player', pg_temp.r(pg_temp.u(2), format('select booking_id::text from book_at_desk(%L,%L,%L,%L)', pg_temp.c(1), pg_temp.at(3,'12:00'), pg_temp.at(3,'13:00'), gen_random_uuid())));
select pg_temp.cancel('desk_club', true);
select pg_temp.cancel('desk_player', false);
-- a desk walk-in (no player, no payment), and a player's own cancellation (point 6)
select pg_temp.keep('walkin', pg_temp.r(pg_temp.u(11), format('select staff_book(%L,%L,%L,%L,%L,null)::text', pg_temp.club(), pg_temp.c(4), pg_temp.at(3,'10:00'), pg_temp.at(3,'11:00'), 'Walk In')));
select pg_temp.cancel('walkin', false);
select pg_temp.keep('own', pg_temp.r(pg_temp.u(8), format('select booking_id::text from book_at_desk(%L,%L,%L,%L)', pg_temp.c(5), pg_temp.at(3,'10:00'), pg_temp.at(3,'11:00'), gen_random_uuid())));
select pg_temp.keep('x_own', pg_temp.r(pg_temp.u(8), format('select cancel_booking(%L, false)::text', pg_temp.uid(pg_temp.got('own')))));

-- online court and fee (demo payments): club-caused; the player's choice before the cutoff; after the cutoff
update clubs set payment_mode = 'simulated' where id = pg_temp.club();
select pg_temp.keep('sim_club_h', pg_temp.r(pg_temp.u(3), format('select booking_id || ''|'' || payment_id || ''|'' || total_usd from hold_slot(%L,%L,%L,%L,%L)', pg_temp.club(), pg_temp.c(2), pg_temp.at(3,'10:00'), pg_temp.at(3,'11:00'), gen_random_uuid())));
select pg_temp.keep('sim_far_h', pg_temp.r(pg_temp.u(4), format('select booking_id || ''|'' || payment_id || ''|'' || total_usd from hold_slot(%L,%L,%L,%L,%L)', pg_temp.club(), pg_temp.c(2), pg_temp.at(3,'12:00'), pg_temp.at(3,'13:00'), gen_random_uuid())));
-- sim_near_h is BOOKED under the 168 h cutoff (the 0152 ceiling; it is days away), so it is "after the cutoff" both with and without 0127 (P-323: a cutoff
-- raised after booking no longer applies to it)
update clubs set cancel_cutoff_hours = 168 where id = pg_temp.club();
select pg_temp.keep('sim_near_h', pg_temp.r(pg_temp.u(5), format('select booking_id || ''|'' || payment_id || ''|'' || total_usd from hold_slot(%L,%L,%L,%L,%L)', pg_temp.club(), pg_temp.c(2), pg_temp.at(3,'14:00'), pg_temp.at(3,'15:00'), gen_random_uuid())));
select pg_temp.s(format('select confirm_payment(%L, %L, %s)', split_part(pg_temp.got(k), '|', 2), 'ref-' || k, split_part(pg_temp.got(k), '|', 3))) from unnest(array['sim_club_h','sim_far_h','sim_near_h']) k;
update clubs set cancel_cutoff_hours = 0 where id = pg_temp.club();
select pg_temp.cancel('sim_club_h', true);
select pg_temp.cancel('sim_far_h', false);
update clubs set cancel_cutoff_hours = 168 where id = pg_temp.club();
select pg_temp.cancel('sim_near_h', false);

-- online fee only (fee_online, a demo club: the simulated provider is allowed for a demo club only)
update clubs set payment_mode = 'fee_online', is_demo = true, cancel_cutoff_hours = 0 where id = pg_temp.club();
select pg_temp.keep('fee_club_h', pg_temp.r(pg_temp.u(6), format('select booking_id || ''|'' || payment_id || ''|'' || fee_usd from hold_slot(%L,%L,%L,%L,%L)', pg_temp.club(), pg_temp.c(3), pg_temp.at(3,'10:00'), pg_temp.at(3,'11:00'), gen_random_uuid())));
select pg_temp.keep('fee_player_h', pg_temp.r(pg_temp.u(7), format('select booking_id || ''|'' || payment_id || ''|'' || fee_usd from hold_slot(%L,%L,%L,%L,%L)', pg_temp.club(), pg_temp.c(3), pg_temp.at(3,'12:00'), pg_temp.at(3,'13:00'), gen_random_uuid())));
select pg_temp.keep(k || '_a', pg_temp.r(pg_temp.u(n), format('select attempt_id::text from start_payment_attempt(%L,%L)', split_part(pg_temp.got(k), '|', 2), gen_random_uuid())))
  from (values ('fee_club_h', 6), ('fee_player_h', 7)) v(k, n);
select pg_temp.keep(k || '_r', pg_temp.s(format('select record_attempt_result(%L, %L, %L, %s, %L)', pg_temp.got(k || '_a'), 'succeeded', 'ref-' || k, split_part(pg_temp.got(k), '|', 3), 'USD')))
  from unnest(array['fee_club_h','fee_player_h']) k;
select pg_temp.cancel('fee_club_h', true);
select pg_temp.cancel('fee_player_h', false);

-- one normalized line per scenario: what the cancellation answered, the booking, its payment, the fee charge, credits,
-- and every notice about the booking (kind and text), in a stable order. No ids, no timestamps.
select k || ' | cancel=' || coalesce(pg_temp.got('x_' || k), '-')
  || ' | booking=' || coalesce(b.status::text, '-') || '/' || coalesce(b.source::text, '-')
  || ' | payment=' || coalesce((select p.kind || '/' || p.status || '/' || coalesce(p.note, '') || '/' || p.total_usd || '/' || p.collected
                                 from payments p where p.booking_id = b.id), '-')
  || ' | fee=' || coalesce((select string_agg(f.disposition || ':' || coalesce(f.reason, '') || ':' || coalesce((f.club_cancel_by = pg_temp.u(11))::text, 'none'), ',' order by f.disposition)
                             from fee_charges f join payments p on p.id = f.payment_id where p.booking_id = b.id), '-')
  || ' | credits=' || (select count(*) from credit_transactions t where t.booking_id = b.id)
  || ' | notices=' || coalesce((select string_agg(n.kind || '>' || (n.profile_id = b.player_id)::text || ':' || n.body, ' ; ' order by n.kind, n.body)
                                 from notifications n where n.booking_id = b.id), '-')
from unnest(array['desk_club','desk_player','sim_club_h','sim_far_h','sim_near_h','fee_club_h','fee_player_h','walkin','own']) k
left join bookings b on b.id = pg_temp.uid(pg_temp.got(k))
order by k;
