-- PROTOTYPE tests (§12, §14, §15), single session, on proto_club_roles only. One line per check: PASS|FAIL name -> got.
\set ON_ERROR_STOP 1
\pset format unaligned
\pset tuples_only on
set client_min_messages = warning;
create temp table kept (k text primary key, v text);
create temp table res (n serial, name text, ok boolean, got text);
create function pg_temp.r(who uuid, q text) returns text language plpgsql as $f$
declare res text;
begin
  perform set_config('request.jwt.claim.sub', coalesce(who::text, ''), true);
  execute 'set local role authenticated';
  begin
    if q ~* '^\s*(select|with)' then execute q into res; else execute q; end if;
    set constraints club_keeps_an_owner immediate;          -- the commit-time owner check, inside this call
    set constraints club_keeps_an_owner deferred;
    res := coalesce(nullif(res, ''), 'ok');
  exception when others then res := 'ERR ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', true);
  return res;
end $f$;
create function pg_temp.u(n int) returns uuid language sql as $$ select ('e2000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql as $$ select ('e2000000-0000-4000-8000-0000000000c' || n)::uuid $$;
create function pg_temp.a() returns uuid language sql as $$ select id from clubs where slug = 'batroun' $$;
create function pg_temp.b() returns uuid language sql as $$ select id from clubs where slug = 'other' $$;
create function pg_temp.at(d int, hhmm text) returns timestamptz language sql as $$ select ((current_date + d)::timestamp + hhmm::time) at time zone 'Asia/Beirut' $$;
create function pg_temp.keep(k text, v text) returns text language sql as $$ insert into kept values (k, v) on conflict (k) do update set v = excluded.v returning v $$;
create function pg_temp.got(k text) returns text language sql as $$ select v from kept where kept.k = got.k $$;
create function pg_temp.t(name text, pat text, got text) returns void language sql as $$ insert into res (name, ok, got) values (name, coalesce(got ~ pat, false), got) $$;
-- the usual operations, as a person
create function pg_temp.book(who int, club uuid, court int, d int, h text) returns text language sql as $$
  select pg_temp.r(pg_temp.u(who), format('select staff_book(%L,%L,%L,%L,%L,null)::text', club, pg_temp.c(court), pg_temp.at(d, h), pg_temp.at(d, h) + interval '1 hour', 'zz walk-in')) $$;
create function pg_temp.prices(who int, club uuid) returns text language sql as $$
  select pg_temp.r(pg_temp.u(who), format('select set_club_base_prices(%L, 30, %L::jsonb, true)::text', club, '[]')) $$;
create function pg_temp.desk(who int, club uuid) returns text language sql as $$
  select pg_temp.r(pg_temp.u(who), format('select count(*)::text from desk_bookings(%L, %L, %L, null)', club, pg_temp.at(0,'00:00'), pg_temp.at(7,'00:00'))) $$;
create function pg_temp.summary_rows(who int, club uuid) returns text language sql as $$
  select pg_temp.r(pg_temp.u(who), format('select count(*)::text from payments_summary(null) where club_id = %L', club)) $$;

-- people: 1 owner A, 2 manager A, 3 receptionist A, 4 player, 5 owner B, 6 receptionist A (spare), 7 receptionist A + manager B,
-- 8 manager A (second), 9 MatchSlot admin, 10 and 11 and 12 invitees, 13 receptionist B
insert into auth.users (id, phone) select pg_temp.u(n), '+9617663000' || lpad(n::text, 2, '0') from generate_series(1, 13) n;
update profiles set name = 'zz r ' || right(id::text, 2), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id in (select pg_temp.u(n) from generate_series(1, 13) n);
update profiles set roles = array_append(roles, 'admin') where id = pg_temp.u(9);
insert into club_staff (club_id, profile_id, role) values
  (pg_temp.a(), pg_temp.u(1), 'owner'), (pg_temp.a(), pg_temp.u(2), 'manager'), (pg_temp.a(), pg_temp.u(3), 'receptionist'),
  (pg_temp.b(), pg_temp.u(5), 'owner'), (pg_temp.a(), pg_temp.u(6), 'receptionist'), (pg_temp.a(), pg_temp.u(7), 'receptionist'),
  (pg_temp.b(), pg_temp.u(7), 'manager'), (pg_temp.a(), pg_temp.u(8), 'manager'), (pg_temp.b(), pg_temp.u(13), 'receptionist');
insert into courts (id, club_id, name, sport, sort)
  select pg_temp.c(n), case when n <= 4 then pg_temp.a() else pg_temp.b() end, 'zz-r-' || n, 'padel', 960 + n from generate_series(1, 6) n;
insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label)
  select case when n <= 4 then pg_temp.a() else pg_temp.b() end, pg_temp.c(n), 127, '00:00', '23:59', 25, 'test' from generate_series(1, 6) n;
update clubs set max_upcoming_bookings = 20 where id in (pg_temp.a(), pg_temp.b());
-- one player booking at A (gives a payment of A's for the money checks)
select pg_temp.keep('pb', pg_temp.r(pg_temp.u(4), format('select booking_id::text from book_at_desk(%L,%L,%L,%L)', pg_temp.c(4), pg_temp.at(2,'18:00'), pg_temp.at(2,'19:00'), gen_random_uuid()))) \g /dev/null
-- and one simulated online payment at A (the club switches mode for it, as a demo club can)
update clubs set payment_mode = 'simulated' where id = pg_temp.a();
select pg_temp.keep('h', pg_temp.r(pg_temp.u(4), format('select payment_id::text || %L || total_usd::text from hold_slot(%L,%L,%L,%L,%L)', ' ', pg_temp.a(), pg_temp.c(4), pg_temp.at(2,'20:00'), pg_temp.at(2,'21:00'), gen_random_uuid()))) \g /dev/null
select pg_temp.keep('pay_a', split_part(pg_temp.got('h'), ' ', 1)) \g /dev/null
select pg_temp.r(pg_temp.u(4), format('select confirm_payment(%L, %L, %s)::text', pg_temp.got('pay_a'), 'zz-ref', split_part(pg_temp.got('h'), ' ', 2))) \g /dev/null
update clubs set payment_mode = 'at_desk' where id = pg_temp.a();
select pg_temp.keep('bb', pg_temp.book(5, pg_temp.b(), 5, 2, '10:00')) \g /dev/null

-- ===== receptionist (3) =====
select pg_temp.t('S0 setup: a payment of A exists', '^(pending|paid)$', (select status::text from payments where id = pg_temp.got('pay_a')::uuid));
select pg_temp.t('R1 receptionist books a walk-in', '^[0-9a-f-]{36}$', pg_temp.keep('rb', pg_temp.book(3, pg_temp.a(), 1, 2, '10:00')));
select pg_temp.t('R2 receptionist blocks a court', '^(ok|[0-9a-f-]{36})$', pg_temp.r(pg_temp.u(3), format('select staff_block(%L,%L,%L,%L,%L)::text', pg_temp.a(), pg_temp.c(2), pg_temp.at(2,'10:00'), pg_temp.at(2,'11:00'), 'zz')));
select pg_temp.t('R3 receptionist reads the desk', '^[0-9]+$', pg_temp.desk(3, pg_temp.a()));
select pg_temp.t('R4 receptionist moves a booking', '^(?!ERR forbidden)', pg_temp.r(pg_temp.u(3), format('select move_booking_priced(%L,%L,%L,%L,25,%L,%L,%L)::text', pg_temp.got('rb'), pg_temp.c(1), pg_temp.at(2,'12:00'), pg_temp.at(2,'13:00'), pg_temp.c(1), pg_temp.at(2,'10:00'), pg_temp.at(2,'11:00'))));
select pg_temp.t('R5 receptionist cannot change prices', '^ERR forbidden$', pg_temp.prices(3, pg_temp.a()));
select pg_temp.t('R6 receptionist cannot change settings', '^ERR forbidden$', pg_temp.r(pg_temp.u(3), format('select update_club_settings(%L,%L,%L,60,60,120,6,10,14,null,null,null,null)::text', pg_temp.a(), '08:00', '23:00')));
select pg_temp.t('R7 receptionist cannot invite', '^ERR forbidden$', pg_temp.r(pg_temp.u(3), format('select create_club_invitation(%L,%L,%L)', pg_temp.a(), 'receptionist', 'x')));
select pg_temp.t('R8 receptionist cannot change a role', '^ERR forbidden$', pg_temp.r(pg_temp.u(3), format('select club_set_role(%L,%L,%L)', pg_temp.a(), pg_temp.u(6), 'manager')));
select pg_temp.t('R9 receptionist cannot remove staff', '^ERR forbidden$', pg_temp.r(pg_temp.u(3), format('select club_remove_member(%L,%L)', pg_temp.a(), pg_temp.u(6))));
select pg_temp.t('R10 receptionist sees no financial summary', '^0$', pg_temp.summary_rows(3, pg_temp.a()));
select pg_temp.t('R11 receptionist cannot mark a refund', '^ERR forbidden$', pg_temp.r(pg_temp.u(3), format('select mark_refunded(%L)::text', pg_temp.got('pay_a'))));
select pg_temp.t('R12 receptionist cannot add a court (direct table)', '^ERR new row violates row-level security', pg_temp.r(pg_temp.u(3), format('insert into courts (club_id, name, sport, sort) values (%L, %L, %L, 999)', pg_temp.a(), 'zz-x', 'padel')));
select pg_temp.t('R13 receptionist cannot edit a court (direct table, 0 rows)', '^0$', pg_temp.r(pg_temp.u(3), format('with x as (update courts set name = name where id = %L returning 1) select count(*)::text from x', pg_temp.c(1))));
select pg_temp.t('R14 receptionist cannot edit prices (direct table, 0 rows)', '^0$', pg_temp.r(pg_temp.u(3), format('with x as (update price_rules set label = label where club_id = %L returning 1) select count(*)::text from x', pg_temp.a())));
select pg_temp.t('R15 receptionist sees no payouts', '^0$', pg_temp.r(pg_temp.u(3), format('select count(*)::text from club_payouts where club_id = %L', pg_temp.a())));
select pg_temp.t('R16 receptionist cannot read the access log', '^ERR permission denied', pg_temp.r(pg_temp.u(3), 'select count(*)::text from club_access_log'));
select pg_temp.t('R17 receptionist cannot read invitations', '^ERR permission denied', pg_temp.r(pg_temp.u(3), 'select count(*)::text from club_invitations'));
select pg_temp.t('R18 receptionist cannot write club_staff directly (0 rows)', '^0$', pg_temp.r(pg_temp.u(3), format('with x as (update club_staff set role = %L where profile_id = %L returning 1) select count(*)::text from x', 'owner', pg_temp.u(3))));

-- ===== manager (2) =====
select pg_temp.t('M1 manager changes prices', '^(?!ERR)', pg_temp.prices(2, pg_temp.a()));
select pg_temp.t('M2 manager changes settings', '^(?!ERR)', pg_temp.r(pg_temp.u(2), format('select update_club_settings(%L,%L,%L,60,60,120,6,10,14,null,null,null,null)::text', pg_temp.a(), '07:00', '23:00')));
select pg_temp.t('M3 manager edits a court (direct table)', '^1$', pg_temp.r(pg_temp.u(2), format('with x as (update courts set name = name where id = %L returning 1) select count(*)::text from x', pg_temp.c(1))));
select pg_temp.t('M4 manager books a walk-in', '^[0-9a-f-]{36}$', pg_temp.book(2, pg_temp.a(), 3, 2, '10:00'));
select pg_temp.t('M5 manager sees no financial summary', '^0$', pg_temp.summary_rows(2, pg_temp.a()));
select pg_temp.t('M6 manager cannot settle a refund', '^ERR forbidden$', pg_temp.r(pg_temp.u(2), format('select mark_refunded(%L)::text', pg_temp.got('pay_a'))));
select pg_temp.t('M7 manager sees no refunds due', '^0$', pg_temp.r(pg_temp.u(2), 'select count(*)::text from refunds_due()'));
select pg_temp.t('M8 manager sees no payments list', '^0$', pg_temp.r(pg_temp.u(2), format('select count(*)::text from payments_list(%L, null)', pg_temp.a())));
select pg_temp.t('M9 manager cannot appoint a manager (role change)', '^ERR forbidden$', pg_temp.r(pg_temp.u(2), format('select club_set_role(%L,%L,%L)', pg_temp.a(), pg_temp.u(6), 'manager')));
select pg_temp.t('M10 manager cannot invite a manager', '^ERR forbidden$', pg_temp.r(pg_temp.u(2), format('select create_club_invitation(%L,%L,%L)', pg_temp.a(), 'manager', 'x')));
select pg_temp.t('M11 manager cannot remove a manager', '^ERR forbidden$', pg_temp.r(pg_temp.u(2), format('select club_remove_member(%L,%L)', pg_temp.a(), pg_temp.u(8))));
select pg_temp.t('M12 manager cannot remove the owner', '^ERR forbidden$', pg_temp.r(pg_temp.u(2), format('select club_remove_member(%L,%L)', pg_temp.a(), pg_temp.u(1))));
select pg_temp.t('M13 manager cannot request a transfer', '^ERR forbidden$', pg_temp.r(pg_temp.u(2), format('select request_ownership_transfer(%L,%L,%L)::text', pg_temp.a(), pg_temp.u(2), 'manager')));
select pg_temp.t('M14 manager sees no payouts', '^0$', pg_temp.r(pg_temp.u(2), format('select count(*)::text from club_payouts where club_id = %L', pg_temp.a())));

-- ===== owner (1) =====
select pg_temp.t('O1 owner sees the financial summary', '^1$', pg_temp.summary_rows(1, pg_temp.a()));
select pg_temp.t('O2 owner passes the refund gate (refused only on the payment state)', '^ERR (not_refund_due|never_collected|courtbook_fee_refund)$', pg_temp.r(pg_temp.u(1), format('select mark_refunded(%L)::text', pg_temp.got('pay_a'))));
select pg_temp.t('O3 owner sees the payments list', '^[1-9]', pg_temp.r(pg_temp.u(1), format('select count(*)::text from payments_list(%L, null)', pg_temp.a())));
select pg_temp.t('O4 owner cannot make a second owner by role change', '^ERR bad_role$', pg_temp.r(pg_temp.u(1), format('select club_set_role(%L,%L,%L)', pg_temp.a(), pg_temp.u(2), 'owner')));
select pg_temp.t('O5 the last owner cannot leave', '^ERR last_owner$', pg_temp.r(pg_temp.u(1), format('select club_remove_member(%L,%L)', pg_temp.a(), pg_temp.u(1))));

-- ===== player (4) =====
select pg_temp.t('P1 player cannot book a walk-in', '^ERR forbidden$', pg_temp.book(4, pg_temp.a(), 1, 4, '10:00'));
select pg_temp.t('P2 player cannot read the desk', '^ERR forbidden$', pg_temp.desk(4, pg_temp.a()));
select pg_temp.t('P3 player cannot change prices', '^ERR forbidden$', pg_temp.prices(4, pg_temp.a()));
select pg_temp.t('P4 player cannot cancel as the club', '^ERR not_found$', pg_temp.r(pg_temp.u(4), format('select club_cancel_booking(%L, true)::text', pg_temp.got('rb'))));
select pg_temp.t('P5 player cannot invite', '^ERR forbidden$', pg_temp.r(pg_temp.u(4), format('select create_club_invitation(%L,%L,%L)', pg_temp.a(), 'receptionist', 'x')));
select pg_temp.t('P6 player sees no staff list of A', '^0$', pg_temp.r(pg_temp.u(4), format('select count(*)::text from club_staff where club_id = %L', pg_temp.a())));

-- ===== cross-club =====
select pg_temp.t('X1 receptionist of A cannot book at B', '^ERR forbidden$', pg_temp.book(3, pg_temp.b(), 5, 4, '10:00'));
select pg_temp.t('X2 manager of A cannot change B prices', '^ERR forbidden$', pg_temp.prices(2, pg_temp.b()));
select pg_temp.t('X3 owner of A sees no summary of B', '^0$', pg_temp.summary_rows(1, pg_temp.b()));
select pg_temp.t('X4 owner of A cannot cancel a booking of B', '^ERR not_found$', pg_temp.r(pg_temp.u(1), format('select club_cancel_booking(%L, true)::text', pg_temp.got('bb'))));
select pg_temp.t('X5 owner of A cannot remove staff of B', '^ERR forbidden$', pg_temp.r(pg_temp.u(1), format('select club_remove_member(%L,%L)', pg_temp.b(), pg_temp.u(13))));
select pg_temp.t('X6 owner of A cannot invite into B', '^ERR forbidden$', pg_temp.r(pg_temp.u(1), format('select create_club_invitation(%L,%L,%L)', pg_temp.b(), 'receptionist', 'x')));
select pg_temp.t('X7 owner of A cannot edit a court of B (direct table, 0 rows)', '^0$', pg_temp.r(pg_temp.u(1), format('with x as (update courts set name = name where id = %L returning 1) select count(*)::text from x', pg_temp.c(5))));

-- ===== one account, two clubs, two roles (7: receptionist at A, manager at B) =====
select pg_temp.t('MC1 manager of B changes B prices', '^(?!ERR)', pg_temp.prices(7, pg_temp.b()));
select pg_temp.t('MC2 receptionist of A cannot change A prices', '^ERR forbidden$', pg_temp.prices(7, pg_temp.a()));
select pg_temp.t('MC3 books at A', '^[0-9a-f-]{36}$', pg_temp.book(7, pg_temp.a(), 2, 3, '14:00'));
select pg_temp.t('MC4 books at B', '^[0-9a-f-]{36}$', pg_temp.book(7, pg_temp.b(), 6, 3, '14:00'));

-- ===== MatchSlot admin (9): passes, and every use is logged =====
select pg_temp.keep('log0', (select count(*)::text from club_access_log where action = 'admin_access')) \g /dev/null
select pg_temp.t('A1 admin books at A (support)', '^[0-9a-f-]{36}$', pg_temp.book(9, pg_temp.a(), 3, 3, '16:00'));
select pg_temp.t('A2 the admin use is in the access log', '^1$', (select (count(*) - pg_temp.got('log0')::int)::text from club_access_log where action = 'admin_access' and actor = pg_temp.u(9)));
insert into club_access_log (actor_rank, club_id, action, reason) values ('system', pg_temp.a(), 'admin_access', 'zz row for A3/A4');
do $$ begin begin update club_access_log set reason = 'x'; raise exception 'not refused'; exception when others then
  insert into res (name, ok, got) values ('A3 the access log refuses UPDATE (any role)', sqlerrm = 'access_log_append_only', sqlerrm); end;
  begin delete from club_access_log; raise exception 'not refused'; exception when others then
  insert into res (name, ok, got) values ('A4 the access log refuses DELETE (any role)', sqlerrm = 'access_log_append_only', sqlerrm); end; end $$;

-- ===== revocation and role change: effective on the very next call, same sign-in (no cached role) =====
select pg_temp.t('V1 owner removes receptionist 3', '^removed$', pg_temp.r(pg_temp.u(1), format('select club_remove_member(%L,%L)', pg_temp.a(), pg_temp.u(3))));
select pg_temp.t('V2 removed receptionist cannot book', '^ERR forbidden$', pg_temp.book(3, pg_temp.a(), 1, 4, '12:00'));
select pg_temp.t('V3 removed receptionist cannot read the desk', '^ERR forbidden$', pg_temp.desk(3, pg_temp.a()));
select pg_temp.t('V4 removed receptionist cannot cancel', '^ERR not_found$', pg_temp.r(pg_temp.u(3), format('select club_cancel_booking(%L, true)::text', pg_temp.got('rb'))));
select pg_temp.t('V5 owner demotes manager 8 to receptionist', '^changed$', pg_temp.r(pg_temp.u(1), format('select club_set_role(%L,%L,%L)', pg_temp.a(), pg_temp.u(8), 'receptionist')));
select pg_temp.t('V6 demoted manager cannot change prices', '^ERR forbidden$', pg_temp.prices(8, pg_temp.a()));
select pg_temp.t('V7 demoted manager still books', '^[0-9a-f-]{36}$', pg_temp.book(8, pg_temp.a(), 4, 4, '08:00'));
select pg_temp.t('V8 manager removes a receptionist', '^removed$', pg_temp.r(pg_temp.u(2), format('select club_remove_member(%L,%L)', pg_temp.a(), pg_temp.u(6))));
select pg_temp.t('V9 a receptionist can leave', '^removed$', pg_temp.r(pg_temp.u(8), format('select club_remove_member(%L,%L)', pg_temp.a(), pg_temp.u(8))));
select pg_temp.t('V10 every change is logged with before/after', '^removed:receptionist:,role_changed:manager:receptionist,removed:receptionist:,left:receptionist:$',
  (select string_agg(action || ':' || coalesce(role_before, '') || ':' || coalesce(role_after, ''), ',' order by id) from club_access_log where club_id = pg_temp.a() and action in ('removed', 'role_changed', 'left')));

-- ===== invitations (§14) =====
select pg_temp.keep('t1', pg_temp.r(pg_temp.u(1), format('select create_club_invitation(%L,%L,%L)', pg_temp.a(), 'receptionist', 'Rami, evening desk'))) \g /dev/null
select pg_temp.t('I1 owner creates an invitation (token shown once)', '^[0-9a-f]{64}$', pg_temp.got('t1'));
select pg_temp.t('I2 only the hash is stored', '^0$', (select count(*)::text from club_invitations where encode(token_hash, 'hex') = pg_temp.got('t1')));
select pg_temp.t('I3 the invitee accepts: waits for confirmation', 'awaiting_confirmation', pg_temp.r(pg_temp.u(10), format('select accept_club_invitation(%L)::text', pg_temp.got('t1'))));
select pg_temp.t('I4 accepted but unconfirmed: no access yet', '^ERR forbidden$', pg_temp.book(10, pg_temp.a(), 1, 5, '10:00'));
select pg_temp.t('I5 another account cannot use the same link', '^ERR invitation_invalid$', pg_temp.r(pg_temp.u(11), format('select accept_club_invitation(%L)::text', pg_temp.got('t1'))));
select pg_temp.t('I6 the same account accepting again is harmless', 'awaiting_confirmation', pg_temp.r(pg_temp.u(10), format('select accept_club_invitation(%L)::text', pg_temp.got('t1'))));
select pg_temp.keep('i1', (select id::text from club_invitations where token_hash = sha256(convert_to(pg_temp.got('t1'), 'UTF8')))) \g /dev/null
select pg_temp.t('I7 a receptionist cannot confirm it', '^ERR not_found$', pg_temp.r(pg_temp.u(7), format('select confirm_club_invitation(%L, true)', pg_temp.got('i1'))));
select pg_temp.t('I8 the owner confirms the person', '^confirmed$', pg_temp.r(pg_temp.u(1), format('select confirm_club_invitation(%L, true)', pg_temp.got('i1'))));
select pg_temp.t('I9 the new receptionist books', '^[0-9a-f-]{36}$', pg_temp.book(10, pg_temp.a(), 1, 5, '10:00'));
select pg_temp.t('I10 the link cannot be replayed after use', '^ERR invitation_invalid$', pg_temp.r(pg_temp.u(12), format('select accept_club_invitation(%L)::text', pg_temp.got('t1'))));
select pg_temp.t('I11 confirming twice is refused', '^ERR invitation_invalid$', pg_temp.r(pg_temp.u(1), format('select confirm_club_invitation(%L, true)', pg_temp.got('i1'))));
-- wrong account: the link reached someone else; the owner sees a stranger's name and refuses
select pg_temp.keep('t2', pg_temp.r(pg_temp.u(1), format('select create_club_invitation(%L,%L,%L)', pg_temp.a(), 'manager', 'Nadia'))) \g /dev/null
select pg_temp.r(pg_temp.u(12), format('select accept_club_invitation(%L)::text', pg_temp.got('t2'))) \g /dev/null
select pg_temp.keep('i2', (select id::text from club_invitations where token_hash = sha256(convert_to(pg_temp.got('t2'), 'UTF8')))) \g /dev/null
select pg_temp.t('I12 wrong account refused by the inviter', '^revoked$', pg_temp.r(pg_temp.u(1), format('select confirm_club_invitation(%L, false)', pg_temp.got('i2'))));
select pg_temp.t('I13 the wrong account has no access', '^ERR forbidden$', pg_temp.prices(12, pg_temp.a()));
select pg_temp.t('I14 a refused link is dead', '^ERR invitation_invalid$', pg_temp.r(pg_temp.u(11), format('select accept_club_invitation(%L)::text', pg_temp.got('t2'))));
-- expired, revoked, existing member, garbage
select pg_temp.keep('t3', pg_temp.r(pg_temp.u(1), format('select create_club_invitation(%L,%L,%L)', pg_temp.a(), 'receptionist', 'x'))) \g /dev/null
update club_invitations set expires_at = now() - interval '1 second' where token_hash = sha256(convert_to(pg_temp.got('t3'), 'UTF8'));
select pg_temp.t('I15 an expired link is refused', '^ERR invitation_invalid$', pg_temp.r(pg_temp.u(11), format('select accept_club_invitation(%L)::text', pg_temp.got('t3'))));
select pg_temp.keep('t4', pg_temp.r(pg_temp.u(2), format('select create_club_invitation(%L,%L,%L)', pg_temp.a(), 'receptionist', 'x'))) \g /dev/null
select pg_temp.t('I16 manager invites a receptionist', '^[0-9a-f]{64}$', pg_temp.got('t4'));
select pg_temp.t('I17 the inviter revokes it', '^revoked$', pg_temp.r(pg_temp.u(2), format('select revoke_club_invitation(%L)', (select id from club_invitations where token_hash = sha256(convert_to(pg_temp.got('t4'), 'UTF8'))))));
select pg_temp.t('I18 a revoked link is refused', '^ERR invitation_invalid$', pg_temp.r(pg_temp.u(11), format('select accept_club_invitation(%L)::text', pg_temp.got('t4'))));
select pg_temp.keep('t5', pg_temp.r(pg_temp.u(1), format('select create_club_invitation(%L,%L,%L)', pg_temp.a(), 'receptionist', 'x'))) \g /dev/null
select pg_temp.t('I19 an existing member cannot accept', '^ERR already_member$', pg_temp.r(pg_temp.u(2), format('select accept_club_invitation(%L)::text', pg_temp.got('t5'))));
select pg_temp.t('I20 a made-up token is refused', '^ERR invitation_invalid$', pg_temp.r(pg_temp.u(11), format('select accept_club_invitation(%L)::text', repeat('ab', 32))));
select pg_temp.t('I21 signed-out accept is refused', '^ERR not_authenticated$', pg_temp.r(null, format('select accept_club_invitation(%L)::text', pg_temp.got('t5'))));

-- ===== ownership transfer (§15): owner 1 -> manager 2, admin approves =====
select pg_temp.keep('x1', pg_temp.r(pg_temp.u(1), format('select request_ownership_transfer(%L,%L,%L)::text', pg_temp.a(), pg_temp.u(2), 'manager'))) \g /dev/null
select pg_temp.t('T1 owner requests a transfer to a member', '^[0-9a-f-]{36}$', pg_temp.got('x1'));
select pg_temp.t('T2 only one open transfer per club', '^ERR duplicate key', pg_temp.r(pg_temp.u(1), format('select request_ownership_transfer(%L,%L,%L)::text', pg_temp.a(), pg_temp.u(7), 'manager')));
select pg_temp.t('T3 someone else cannot accept it', '^ERR not_found$', pg_temp.r(pg_temp.u(7), format('select accept_ownership_transfer(%L)', pg_temp.got('x1'))));
select pg_temp.t('T4 admin cannot approve before acceptance', '^ERR transfer_closed$', pg_temp.r(pg_temp.u(9), format('select approve_ownership_transfer(%L, true, %L)', pg_temp.got('x1'), 'checked')));
select pg_temp.t('T5 the recipient accepts', '^accepted$', pg_temp.r(pg_temp.u(2), format('select accept_ownership_transfer(%L)', pg_temp.got('x1'))));
select pg_temp.t('T6 an owner cannot approve it', '^ERR forbidden$', pg_temp.r(pg_temp.u(1), format('select approve_ownership_transfer(%L, true, %L)', pg_temp.got('x1'), 'me')));
select pg_temp.t('T7 admin approval needs a reason', '^ERR reason_required$', pg_temp.r(pg_temp.u(9), format('select approve_ownership_transfer(%L, true, %L)', pg_temp.got('x1'), ' ')));
select pg_temp.t('T8 admin approves: atomic change', '^approved$', pg_temp.r(pg_temp.u(9), format('select approve_ownership_transfer(%L, true, %L)', pg_temp.got('x1'), 'ID checked in person')));
select pg_temp.t('T9 roles after: 2 owner, 1 manager', '^owner,manager$', (select string_agg(role, ',' order by profile_id desc) from club_staff where club_id = pg_temp.a() and profile_id in (pg_temp.u(1), pg_temp.u(2))));
select pg_temp.t('T10 the previous owner loses the money view at once', '^0$', pg_temp.summary_rows(1, pg_temp.a()));
select pg_temp.t('T11 the new owner has it', '^1$', pg_temp.summary_rows(2, pg_temp.a()));
select pg_temp.t('T12 an approved transfer cannot be replayed', '^ERR transfer_closed$', pg_temp.r(pg_temp.u(9), format('select approve_ownership_transfer(%L, true, %L)', pg_temp.got('x1'), 'again')));
-- stale: requested to 7, 7 accepts, then 7 is removed before approval
select pg_temp.keep('x2', pg_temp.r(pg_temp.u(2), format('select request_ownership_transfer(%L,%L,%L)::text', pg_temp.a(), pg_temp.u(7), 'manager'))) \g /dev/null
select pg_temp.r(pg_temp.u(7), format('select accept_ownership_transfer(%L)', pg_temp.got('x2'))) \g /dev/null
select pg_temp.r(pg_temp.u(2), format('select club_remove_member(%L,%L)', pg_temp.a(), pg_temp.u(7))) \g /dev/null
select pg_temp.t('T13 a transfer to someone no longer a member is closed at approval (stale), not left open', '^stale$', pg_temp.r(pg_temp.u(9), format('select approve_ownership_transfer(%L, true, %L)', pg_temp.got('x2'), 'checked')));
select pg_temp.t('T14 the transfer trail is complete', '^transfer_requested,transfer_accepted,transfer_approved,transfer_requested,transfer_accepted,transfer_refused$',
  (select string_agg(action, ',' order by id) from club_access_log where club_id = pg_temp.a() and action like 'transfer%'));


-- ===== §9 invitations, more cases =====
-- the inviter loses the right to confirm before the invitee accepts (club A: owner 2, manager 1 since section T)
select pg_temp.r(pg_temp.u(9), format('select admin_set_club_owner(%L,%L,%L)', pg_temp.b(), pg_temp.u(5), 'test setup')) \g /dev/null
select pg_temp.keep('t6', pg_temp.r(pg_temp.u(1), format('select create_club_invitation(%L,%L,%L)', pg_temp.a(), 'receptionist', 'Sami'))) \g /dev/null
select pg_temp.r(pg_temp.u(2), format('select club_set_role(%L,%L,%L)', pg_temp.a(), pg_temp.u(1), 'receptionist')) \g /dev/null
select pg_temp.r(pg_temp.u(11), format('select accept_club_invitation(%L)::text', pg_temp.got('t6'))) \g /dev/null
select pg_temp.keep('i6', (select id::text from club_invitations where token_hash = sha256(convert_to(pg_temp.got('t6'), 'UTF8')))) \g /dev/null
select pg_temp.t('I22 the inviting manager was demoted before confirming: their confirmation is refused', '^ERR not_found$', pg_temp.r(pg_temp.u(1), format('select confirm_club_invitation(%L, true)', pg_temp.got('i6'))));
select pg_temp.t('I22b the owner can still confirm it (authority is checked at the moment of confirmation)', '^confirmed$', pg_temp.r(pg_temp.u(2), format('select confirm_club_invitation(%L, true)', pg_temp.got('i6'))));
select pg_temp.r(pg_temp.u(2), format('select club_set_role(%L,%L,%L)', pg_temp.a(), pg_temp.u(1), 'manager')) \g /dev/null
-- one person invited to two clubs, two roles
select pg_temp.keep('t7', pg_temp.r(pg_temp.u(5), format('select create_club_invitation(%L,%L,%L)', pg_temp.b(), 'manager', 'Sami at B'))) \g /dev/null
select pg_temp.r(pg_temp.u(11), format('select accept_club_invitation(%L)::text', pg_temp.got('t7'))) \g /dev/null
select pg_temp.r(pg_temp.u(5), format('select confirm_club_invitation(%L, true)', (select id from club_invitations where token_hash = sha256(convert_to(pg_temp.got('t7'), 'UTF8'))))) \g /dev/null
select pg_temp.t('I23 one account, invited to two clubs: receptionist at A, manager at B', '^receptionist,manager$', (select string_agg(role, ',' order by c.slug) from club_staff s join clubs c on c.id = s.club_id where s.profile_id = pg_temp.u(11)));
-- an account that is being closed cannot be confirmed
select pg_temp.keep('t8', pg_temp.r(pg_temp.u(2), format('select create_club_invitation(%L,%L,%L)', pg_temp.a(), 'receptionist', 'x'))) \g /dev/null
select pg_temp.r(pg_temp.u(12), format('select accept_club_invitation(%L)::text', pg_temp.got('t8'))) \g /dev/null
insert into account_deletions (subject_id, status, requested_via) values (pg_temp.u(12), 'requested', 'app');
select pg_temp.t('I24 the accepting account started closing: confirmation refused (account_closing)', '^ERR account_closing$', pg_temp.r(pg_temp.u(2), format('select confirm_club_invitation(%L, true)', (select id from club_invitations where token_hash = sha256(convert_to(pg_temp.got('t8'), 'UTF8'))))));
select pg_temp.t('I25 no invitation secret anywhere in the log (no token, no hash column; no value equal to a token)', '^0$',
  (select (count(*) filter (where column_name ~ 'token'))::text from information_schema.columns where table_name = 'club_access_log'));
select pg_temp.t('I25b ... checked by value too', '^0$', (select count(*)::text from club_access_log l where row_to_json(l)::text like '%' || pg_temp.got('t1') || '%' or row_to_json(l)::text like '%' || pg_temp.got('t6') || '%'));

-- ===== §10 transfers, more cases (club A, owner 2 since section T) =====
select pg_temp.keep('x3', pg_temp.r(pg_temp.u(2), format('select request_ownership_transfer(%L,%L,%L)::text', pg_temp.a(), pg_temp.u(10), 'manager'))) \g /dev/null
select pg_temp.t('T15 the owner cancels a pending transfer', '^cancelled$', pg_temp.r(pg_temp.u(2), format('select cancel_ownership_transfer(%L)', pg_temp.got('x3'))));
select pg_temp.t('T15b a cancelled transfer cannot be accepted', '^ERR transfer_closed$', pg_temp.r(pg_temp.u(10), format('select accept_ownership_transfer(%L)', pg_temp.got('x3'))));
select pg_temp.keep('x4', pg_temp.r(pg_temp.u(2), format('select request_ownership_transfer(%L,%L,%L)::text', pg_temp.a(), pg_temp.u(10), 'manager'))) \g /dev/null
update club_ownership_transfers set expires_at = now() - interval '1 second' where id = pg_temp.got('x4')::uuid;
select pg_temp.t('T16 an expired transfer cannot be accepted', '^ERR transfer_closed$', pg_temp.r(pg_temp.u(10), format('select accept_ownership_transfer(%L)', pg_temp.got('x4'))));
select pg_temp.keep('x5', pg_temp.r(pg_temp.u(2), format('select request_ownership_transfer(%L,%L,%L)::text', pg_temp.a(), pg_temp.u(10), 'manager'))) \g /dev/null
select pg_temp.t('T16b ... and a new request is possible (the expired one is closed and logged)', '^[0-9a-f-]{36} transfer_expired$', pg_temp.got('x5') || ' ' || (select action from club_access_log where ref = pg_temp.got('x4')::uuid and action = 'transfer_expired'));
-- the previous owner's open invitations end with the transfer (D5)
select pg_temp.keep('t9', pg_temp.r(pg_temp.u(2), format('select create_club_invitation(%L,%L,%L)', pg_temp.a(), 'manager', 'open at transfer'))) \g /dev/null
select pg_temp.r(pg_temp.u(10), format('select accept_ownership_transfer(%L)', pg_temp.got('x5'))) \g /dev/null
select pg_temp.keep('ap5', pg_temp.r(pg_temp.u(9), format('select approve_ownership_transfer(%L, true, %L)', pg_temp.got('x5'), 'in person'))) \g /dev/null
select pg_temp.t('T17 transfer approved: 10 owns A, 2 is now a manager', '^approved owner manager$', pg_temp.got('ap5') || ' ' ||
  (select role from club_staff where club_id = pg_temp.a() and profile_id = pg_temp.u(10)) || ' ' || (select role from club_staff where club_id = pg_temp.a() and profile_id = pg_temp.u(2)));
select pg_temp.t('T17b the previous owner''s open invitation was revoked by the transfer (D5)', '^ERR invitation_invalid$', pg_temp.r(pg_temp.u(13), format('select accept_club_invitation(%L)::text', pg_temp.got('t9'))));
select pg_temp.t('T17c the new owner acts as owner at once; the previous one cannot', '^1 / ERR forbidden$', pg_temp.summary_rows(10, pg_temp.a()) || ' / ' || pg_temp.r(pg_temp.u(2), format('select club_set_role(%L,%L,%L)', pg_temp.a(), pg_temp.u(11), 'manager')));
-- recovery: never silent
select pg_temp.t('R1 recovery by a MatchSlot admin needs a reason', '^ERR reason_required$', pg_temp.r(pg_temp.u(9), format('select admin_set_club_owner(%L,%L,%L)', pg_temp.a(), pg_temp.u(11), ' ')));
select pg_temp.t('R2 an owner cannot use the recovery path', '^ERR forbidden$', pg_temp.r(pg_temp.u(10), format('select admin_set_club_owner(%L,%L,%L)', pg_temp.a(), pg_temp.u(11), 'me')));
select pg_temp.keep('r3', pg_temp.r(pg_temp.u(9), format('select admin_set_club_owner(%L,%L,%L)', pg_temp.a(), pg_temp.u(11), 'lost phone, ID checked'))) \g /dev/null
select pg_temp.t('R3 recovery is in the club''s own log, with the role before and the reason', '^assigned owner_assigned:receptionist:owner:lost phone, ID checked$',
  pg_temp.got('r3') || ' ' || (select action || ':' || coalesce(role_before, '') || ':' || role_after || ':' || reason from club_access_log where club_id = pg_temp.a() and action = 'owner_assigned' and subject = pg_temp.u(11)));

-- ===== §11 the audit log =====
select pg_temp.t('L1 the owner reads the log by name, newest first; the owner assignment is at the top', '^owner_assigned [^ ]', pg_temp.r(pg_temp.u(10), format('select action || %L || actor from club_access_log_list(%L, 1)', ' ', pg_temp.a())));
select pg_temp.t('L2 a manager, a receptionist and another club''s owner cannot read it', '^ERR forbidden ERR forbidden ERR forbidden$',
  pg_temp.r(pg_temp.u(2), format('select count(*)::text from club_access_log_list(%L)', pg_temp.a())) || ' ' || pg_temp.r(pg_temp.u(7), format('select count(*)::text from club_access_log_list(%L)', pg_temp.a())) || ' ' ||
  pg_temp.r(pg_temp.u(5), format('select count(*)::text from club_access_log_list(%L)', pg_temp.a())));
select pg_temp.t('L3 no client can insert into the log directly', '^ERR permission denied', pg_temp.r(pg_temp.u(10), format('insert into club_access_log (actor_rank, club_id, action) values (%L, %L, %L)', 'owner', pg_temp.a(), 'removed')));
select pg_temp.keep('lc', (select count(*)::text from club_access_log)) \g /dev/null
do $$ begin begin
  perform set_config('request.jwt.claim.sub', 'e2000000-0000-4000-8000-000000000010', true);
  perform club_remove_member((select id from clubs where slug = 'batroun'), 'e2000000-0000-4000-8000-000000000002');
  raise exception 'roll back';
exception when others then null; end; end $$;
select pg_temp.t('L4 a change whose transaction rolls back leaves neither the change nor a log row', '^manager same$',
  (select role from club_staff where club_id = pg_temp.a() and profile_id = pg_temp.u(2)) || ' ' || case when (select count(*)::text from club_access_log) = pg_temp.got('lc') then 'same' else 'changed' end);
select set_config('request.headers', '{"x-request-id":"7d1d6e0a-0000-4000-8000-00000000abcd"}', false) \g /dev/null
select pg_temp.r(pg_temp.u(10), format('select club_set_role(%L,%L,%L)', pg_temp.a(), pg_temp.u(2), 'receptionist')) \g /dev/null
select set_config('request.headers', '', false) \g /dev/null
select pg_temp.t('L5 correlation: a request id sent by the caller (x-request-id) is kept; origin says who', '^7d1d6e0a-0000-4000-8000-00000000abcd app$',
  (select request_id::text || ' ' || origin from club_access_log where club_id = pg_temp.a() and action = 'role_changed' order by id desc limit 1));
select pg_temp.t('L5b an admin''s change is marked admin; a system expiry is marked system', '^admin system$',
  (select origin from club_access_log where action = 'owner_assigned' order by id desc limit 1) || ' ' || (select origin from club_access_log where action = 'transfer_expired' limit 1));


-- staff account deleted: the log keeps the event; the name is no longer shown
select pg_temp.r(pg_temp.u(5), format('select club_remove_member(%L,%L)', pg_temp.b(), pg_temp.u(13))) \g /dev/null
delete from auth.users where id = pg_temp.u(13);
select pg_temp.t('L6 a removed staff member''s account is deleted: the log row stays, shown as (closed account), no personal data kept', '^removed \(closed account\)$',
  pg_temp.r(pg_temp.u(5), format('select action || %L || subject from club_access_log_list(%L, 50) where action = %L', ' ', pg_temp.b(), 'removed')));
-- volume: 200,000 rows over 200 clubs; one club's latest 50 by index
insert into club_access_log (actor, actor_rank, club_id, action, reason)
  select null, 'system', c.id, 'admin_access', 'volume' from clubs c, generate_series(1, 200000 / greatest((select count(*) from clubs), 1)) g;
analyze club_access_log;
do $$ declare t0 timestamptz; n int; begin
  perform set_config('request.jwt.claim.sub', 'e2000000-0000-4000-8000-000000000010', true);
  t0 := clock_timestamp();
  begin
    select count(*) into n from club_access_log_list((select id from clubs where slug = 'batroun'), 50);
  exception when others then n := -1;   -- reported as a failure below, never an aborted run
  end;
  insert into res (name, ok, got) values ('L7 at ' || (select count(*) from club_access_log) || ' log rows, the owner''s page of 50 answers fast (index club_id, at)',
    n = 50 and clock_timestamp() - t0 < interval '200 milliseconds', n || ' rows in ' || round(extract(epoch from clock_timestamp() - t0) * 1000) || ' ms');
end $$;

-- ===== no remaining path grants staff power through the old helper =====
select pg_temp.t('Z1 no function except the old helper still calls is_staff_of', '^$', coalesce((select string_agg(p.proname, ',') from pg_proc p join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
  where p.prokind = 'f' and p.proname <> 'is_staff_of' and pg_get_functiondef(p.oid) ~ 'is_staff_of\('), ''));
select pg_temp.t('Z2 no policy still uses is_staff_of', '^0$', (select count(*)::text from pg_policies where coalesce(qual, '') || coalesce(with_check, '') ~ 'is_staff_of'));

select case when ok then 'PASS' else 'FAIL' end || ' ' || name || case when ok then '' else ' -> ' || coalesce(got, 'NULL') end from res order by n;
select format('%s/%s passed', count(*) filter (where ok), count(*)) from res;
