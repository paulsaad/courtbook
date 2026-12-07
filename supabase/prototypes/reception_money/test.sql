-- PROTOTYPE tests (campaign §13): reception money and the daily report, on proto_club_roles + schema.sql.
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
    res := coalesce(nullif(res, ''), 'ok');
  exception when others then res := 'ERR ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', true);
  return res;
end $f$;
create function pg_temp.u(n int) returns uuid language sql as $$ select ('e7000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.c(n int) returns uuid language sql as $$ select ('e7000000-0000-4000-8000-0000000000c' || n)::uuid $$;
create function pg_temp.a() returns uuid language sql as $$ select id from clubs where slug = 'zz-money' $$;
create function pg_temp.b() returns uuid language sql as $$ select id from clubs where slug = 'other' $$;
create function pg_temp.keep(k text, v text) returns text language sql as $$ insert into kept values (k, v) on conflict (k) do update set v = excluded.v returning v $$;
create function pg_temp.got(k text) returns text language sql as $$ select v from kept where kept.k = got.k $$;
create function pg_temp.t(name text, pat text, got text) returns void language sql as $$ insert into res (name, ok, got) values (name, coalesce(got ~ pat, false), got) $$;
-- a local Beirut instant (winter: UTC+2)
create function pg_temp.lt(d date, hhmm text) returns timestamptz language sql as $$ select (d::timestamp + hhmm::time) at time zone 'Asia/Beirut' $$;
-- a desk walk-in for a named guest, on court n, day +d at hh:mm, 1 hour, price from the club's rules
create function pg_temp.walkin(n int, d int, hhmm text) returns uuid language sql as $$
  select pg_temp.r(pg_temp.u(3), format('select staff_book(%L,%L,%L,%L,%L,null)::text', pg_temp.a(), pg_temp.c(n), pg_temp.lt(current_date + d, hhmm), pg_temp.lt(current_date + d, hhmm) + interval '1 hour', 'Guest ' || n || '-' || d || '-' || hhmm))::uuid $$;
create function pg_temp.pay(who int, b uuid, cents bigint, method text, req uuid) returns text language sql as $$
  select pg_temp.r(pg_temp.u(who), format('select entry_id || %L || outstanding_cents || %L || replayed from record_reception_payment(%L, %s, %L, %L)', ' ', ' ', b, cents, method, req)) $$;
create function pg_temp.money(b uuid) returns text language sql as $$
  select due_cents || '/' || paid_cents || '/' || outstanding_cents || '/' || refund_due_cents from booking_money(b) $$;

-- people: 1 owner A, 2 manager A, 3 receptionist A, 4 receptionist A, 5 owner B, 6 player, 9 admin
insert into auth.users (id, phone) select pg_temp.u(n), '+9617667000' || lpad(n::text, 2, '0') from generate_series(1, 9) n;
update profiles set name = 'zz m ' || right(id::text, 1), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id::text like 'e7000000-%';
update profiles set roles = array_append(roles, 'admin') where id = pg_temp.u(9);
-- a club of its own (the shared test database has other bookings at the demo club)
insert into clubs (name, slug, timezone, slot_minutes, open_time, close_time, min_booking_minutes, max_booking_minutes, booking_window_days, cancel_cutoff_hours, payment_mode, active, is_demo)
  select 'Money Club', 'zz-money', timezone, slot_minutes, open_time, close_time, min_booking_minutes, max_booking_minutes, 30, 6, 'at_desk', true, true from clubs where slug = 'batroun';
insert into club_staff (club_id, profile_id, role) values (pg_temp.a(), pg_temp.u(1), 'owner'), (pg_temp.a(), pg_temp.u(2), 'manager'),
  (pg_temp.a(), pg_temp.u(3), 'receptionist'), (pg_temp.a(), pg_temp.u(4), 'receptionist'), (pg_temp.b(), pg_temp.u(5), 'owner');
insert into courts (id, club_id, name, sport, sort) select pg_temp.c(n), pg_temp.a(), 'zz-m-' || n, 'padel', 950 + n from generate_series(1, 6) n;
insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) select pg_temp.a(), pg_temp.c(n), 127, '00:00', '23:59', 20, 'm' from generate_series(1, 6) n;
update clubs set payment_mode = 'at_desk', cancel_cutoff_hours = 6, max_upcoming_bookings = 20 where id = pg_temp.a();
select pg_temp.r(pg_temp.u(3), format('select open_cash_session(%L, 5000)::text', pg_temp.a())) \g /dev/null
select pg_temp.r(pg_temp.u(4), format('select open_cash_session(%L, 0)::text', pg_temp.a())) \g /dev/null

-- ===== payments at the desk =====
select pg_temp.keep('b1', pg_temp.walkin(1, 2, '10:00')::text) \g /dev/null
select pg_temp.t('F0 a walk-in owes its price at the club: due/paid/outstanding/refund_due', '^2000/0/2000/0$', pg_temp.money(pg_temp.got('b1')::uuid));
select pg_temp.keep('rq1', gen_random_uuid()::text) \g /dev/null
select pg_temp.t('F1 cash recorded', '^[0-9]+ 0 false$', pg_temp.pay(3, pg_temp.got('b1')::uuid, 2000, 'cash', pg_temp.got('rq1')::uuid));
select pg_temp.t('F1b the same tap retried (same request): the same entry, nothing added', '^[0-9]+ 0 true$', pg_temp.pay(3, pg_temp.got('b1')::uuid, 2000, 'cash', pg_temp.got('rq1')::uuid));
select pg_temp.t('F2 cash recorded twice (a second request): refused, the booking is paid', '^ERR more_than_owed$', pg_temp.pay(3, pg_temp.got('b1')::uuid, 2000, 'cash', gen_random_uuid()));
select pg_temp.t('F2b exactly one payment entry', '^1$', (select count(*)::text from club_ledger where booking_id = pg_temp.got('b1')::uuid and kind = 'payment'));
select pg_temp.keep('b3', pg_temp.walkin(2, 2, '10:00')::text) \g /dev/null
select pg_temp.t('F3 partial payments (RM3): $5 card leaves $15 outstanding', '^[0-9]+ 1500 false$', pg_temp.pay(3, pg_temp.got('b3')::uuid, 500, 'card', gen_random_uuid()));
select pg_temp.t('F3b a second receptionist takes the $15 in cash: settled', '^[0-9]+ 0 false 2000/2000/0/0$', pg_temp.pay(4, pg_temp.got('b3')::uuid, 1500, 'cash', gen_random_uuid()) || ' ' || pg_temp.money(pg_temp.got('b3')::uuid));
select pg_temp.t('F4 overpayment is refused (RM4): $25 on a $20 booking', '^ERR more_than_owed$', pg_temp.pay(3, pg_temp.walkin(3, 2, '10:00'), 2500, 'cash', gen_random_uuid()));
select pg_temp.t('F4b zero and negative amounts are refused', '^ERR bad_amount ERR bad_amount$', pg_temp.pay(3, pg_temp.got('b1')::uuid, 0, 'cash', gen_random_uuid()) || ' ' || pg_temp.pay(3, pg_temp.got('b1')::uuid, -100, 'cash', gen_random_uuid()));

-- ===== online and at the club =====
-- court paid online (court_and_fee): nothing is owed at the club; cash is refused
update clubs set payment_mode = 'simulated' where id = pg_temp.a();
select pg_temp.keep('h', pg_temp.r(pg_temp.u(6), format('select booking_id || %L || payment_id || %L || total_usd from hold_slot(%L,%L,%L,%L,%L)', '|', '|', pg_temp.a(), pg_temp.c(4), pg_temp.lt(current_date + 2, '10:00'), pg_temp.lt(current_date + 2, '11:00'), gen_random_uuid()))) \g /dev/null
select split_part(pg_temp.got('h'), '|', 2) as hp, split_part(pg_temp.got('h'), '|', 3) as ht \gset
set role service_role; select confirm_payment(:'hp'::uuid, 'SIM-1', :'ht'::numeric) \g /dev/null
reset role;
update clubs set payment_mode = 'at_desk' where id = pg_temp.a();
select pg_temp.t('F5 court paid online: nothing owed at the club; cash for it is refused', '^0/0/0/0 ERR paid_online$', pg_temp.money(split_part(pg_temp.got('h'), '|', 1)::uuid) || ' ' || pg_temp.pay(3, split_part(pg_temp.got('h'), '|', 1)::uuid, 100, 'cash', gen_random_uuid()));
-- two receptionists record the full amount at the same moment: exactly one succeeds
select pg_temp.keep('b6', pg_temp.walkin(5, 2, '10:00')::text) \g /dev/null

-- ===== corrections =====
select pg_temp.keep('b7', pg_temp.walkin(6, 2, '10:00')::text) \g /dev/null
select pg_temp.keep('e7', split_part(pg_temp.pay(3, pg_temp.got('b7')::uuid, 2000, 'card', gen_random_uuid()), ' ', 1)) \g /dev/null
select pg_temp.t('F6 another receptionist cannot void my entry', '^ERR not_your_entry$', pg_temp.r(pg_temp.u(4), format('select void_reception_payment(%s, %L, %L)::text', pg_temp.got('e7'), 'wrong method', gen_random_uuid())));
select pg_temp.t('F6b a void needs a reason', '^ERR reason_required$', pg_temp.r(pg_temp.u(3), format('select void_reception_payment(%s, %L, %L)::text', pg_temp.got('e7'), ' ', gen_random_uuid())));
select pg_temp.t('F6c I void my own entry within 24 h (it was cash, not card)', '^[0-9]+$', pg_temp.r(pg_temp.u(3), format('select void_reception_payment(%s, %L, %L)::text', pg_temp.got('e7'), 'it was cash', gen_random_uuid())));
select pg_temp.t('F6c2 ... the booking is owed again', '^2000/0/2000/0$', pg_temp.money(pg_temp.got('b7')::uuid));
select pg_temp.t('F6d ... and the entry is still there, beside its void (nothing erased)', '^payment:2000,void:-2000$', (select string_agg(kind || ':' || amount_cents, ',' order by id) from club_ledger where booking_id = pg_temp.got('b7')::uuid));
select pg_temp.t('F6e a second void of the same entry is refused', '^ERR already_voided$', pg_temp.r(pg_temp.u(3), format('select void_reception_payment(%s, %L, %L)::text', pg_temp.got('e7'), 'again', gen_random_uuid())));
select pg_temp.keep('e7b', split_part(pg_temp.pay(3, pg_temp.got('b7')::uuid, 2000, 'cash', gen_random_uuid()), ' ', 1)) \g /dev/null
-- staff sessions are tested separately; here: an entry older than 24 h
alter table club_ledger disable trigger club_ledger_immutable; update club_ledger set recorded_at = now() - interval '25 hours' where id = pg_temp.got('e7b')::bigint; alter table club_ledger enable trigger club_ledger_immutable;
select pg_temp.t('F6f after 24 h the receptionist cannot void: the owner corrects it', '^ERR too_late_ask_owner$', pg_temp.r(pg_temp.u(3), format('select void_reception_payment(%s, %L, %L)::text', pg_temp.got('e7b'), 'late', gen_random_uuid())));
select pg_temp.t('F7 manual correction: a receptionist cannot record an adjustment', '^ERR forbidden$', pg_temp.r(pg_temp.u(3), format('select owner_money_entry(%L, %L, -500, null, %L, %L)::text', pg_temp.got('b7'), 'adjustment', 'x', gen_random_uuid())));
select pg_temp.t('F7b the owner records a -$5 adjustment with a reason (it is not a payment, not a refund)', '^[0-9]+$', pg_temp.r(pg_temp.u(1), format('select owner_money_entry(%L, %L, -500, null, %L, %L)::text', pg_temp.got('b7'), 'adjustment', 'counted $5 short on the 3rd', gen_random_uuid())));
do $$ begin
  begin update club_ledger set amount_cents = 0; raise exception 'not refused'; exception when others then insert into res (name, ok, got) values ('F7d UPDATE of the ledger is refused', sqlerrm = 'ledger_append_only', sqlerrm); end;
  begin delete from club_ledger; raise exception 'not refused'; exception when others then insert into res (name, ok, got) values ('F7e DELETE of the ledger is refused', sqlerrm = 'ledger_append_only', sqlerrm); end;
end $$;

-- ===== cancellations, no-shows, price changes (RM6, RM7, RM10) =====
select pg_temp.keep('c1', pg_temp.walkin(1, 3, '12:00')::text) \g /dev/null
select pg_temp.r(pg_temp.u(3), format('select club_cancel_booking(%L, false)::text', pg_temp.got('c1'))) \g /dev/null
select pg_temp.t('F8 cancelled unpaid, before the cutoff: nothing owed, nothing to refund', '^0/0/0/0$', pg_temp.money(pg_temp.got('c1')::uuid));
select pg_temp.keep('c2', pg_temp.walkin(2, 3, '12:00')::text) \g /dev/null
select pg_temp.pay(3, pg_temp.got('c2')::uuid, 2000, 'cash', gen_random_uuid()) \g /dev/null
select pg_temp.r(pg_temp.u(3), format('select club_cancel_booking(%L, true)::text', pg_temp.got('c2'))) \g /dev/null
select pg_temp.t('F9 paid, then the club cancels: nothing owed, $20 refund due', '^0/2000/0/2000$', pg_temp.money(pg_temp.got('c2')::uuid));
select pg_temp.t('F9b a receptionist cannot pay the refund out (RM8)', '^ERR forbidden$', pg_temp.r(pg_temp.u(3), format('select owner_money_entry(%L, %L, 2000, %L, %L, %L)::text', pg_temp.got('c2'), 'refund', 'cash', 'handed back', gen_random_uuid())));
select pg_temp.t('F9c the owner records the refund handed back', '^[0-9]+$', pg_temp.r(pg_temp.u(1), format('select owner_money_entry(%L, %L, 2000, %L, %L, %L)::text', pg_temp.got('c2'), 'refund', 'cash', 'handed back', gen_random_uuid())));
select pg_temp.t('F9c2 ... nothing more due', '^0/2000/0/0$', pg_temp.money(pg_temp.got('c2')::uuid));
select pg_temp.t('F9d a refund larger than what is due is refused', '^ERR more_than_refund_due$', pg_temp.r(pg_temp.u(1), format('select owner_money_entry(%L, %L, 100, %L, %L, %L)::text', pg_temp.got('c2'), 'refund', 'cash', 'again', gen_random_uuid())));
-- a late cancellation by the player stays owed (RM6): the booking starts in 2 hours, cutoff 6 h
select pg_temp.keep('c3', pg_temp.walkin(3, 3, '12:00')::text) \g /dev/null
update bookings set start_at = now() + interval '2 hours', end_at = now() + interval '3 hours', cancelled_at = now(), status = 'cancelled', cancelled_cause = 'player' where id = pg_temp.got('c3')::uuid;
select pg_temp.t('F10 the player cancels inside the cutoff: the price stays owed', '^2000/0/2000/0$', pg_temp.money(pg_temp.got('c3')::uuid));
select pg_temp.keep('n1', pg_temp.walkin(4, 3, '12:00')::text) \g /dev/null
update bookings set status = 'no_show' where id = pg_temp.got('n1')::uuid;
select pg_temp.t('F11 no-show: stays owed (RM7)', '^2000/0/2000/0$', pg_temp.money(pg_temp.got('n1')::uuid));
select pg_temp.t('F11b the owner waives it, with a reason', '^[0-9]+$', pg_temp.r(pg_temp.u(1), format('select owner_money_entry(%L, %L, 2000, null, %L, %L)::text', pg_temp.got('n1'), 'waiver', 'first-time customer', gen_random_uuid())));
select pg_temp.t('F11c ... nothing outstanding; the waiver is its own entry', '^2000/0/0/0 waiver$', pg_temp.money(pg_temp.got('n1')::uuid) || ' ' || (select kind from club_ledger where booking_id = pg_temp.got('n1')::uuid));
select pg_temp.keep('p1', pg_temp.walkin(5, 3, '12:00')::text) \g /dev/null
select pg_temp.pay(3, pg_temp.got('p1')::uuid, 2000, 'cash', gen_random_uuid()) \g /dev/null
select record_price_change(pg_temp.got('p1')::uuid, 20, 30) \g /dev/null
select pg_temp.t('F12 paid $20, then moved to a $30 slot: $10 owed (RM10)', '^3000/2000/1000/0$', pg_temp.money(pg_temp.got('p1')::uuid));
select record_price_change(pg_temp.got('p1')::uuid, 30, 15) \g /dev/null
select pg_temp.t('F12b then to a $15 slot: $5 refund due', '^1500/2000/0/500$', pg_temp.money(pg_temp.got('p1')::uuid));
-- WS7 (found by conservation.sh): a refund then a dearer move is owed again; a payment partly handed back is not voided
select pg_temp.r(pg_temp.u(1), format('select owner_money_entry(%L, %L, 500, %L, %L, %L)::text', pg_temp.got('p1'), 'refund', 'cash', 'moved cheaper', gen_random_uuid())) \g /dev/null
select pg_temp.t('F12c the owner hands back the $5: settled', '^1500/2000/0/0$', pg_temp.money(pg_temp.got('p1')::uuid));
select record_price_change(pg_temp.got('p1')::uuid, 15, 20) \g /dev/null
select pg_temp.t('F12d moved back to a $20 slot: the $5 handed back is owed again (before WS7: 0 owed)', '^2000/2000/500/0$', pg_temp.money(pg_temp.got('p1')::uuid));
select pg_temp.t('F12e the receptionist cannot void the $20 payment now that $5 of it was handed back (before WS7: allowed)', '^ERR refunded_ask_owner$',
  pg_temp.r(pg_temp.u(3), format('select void_reception_payment(%s, %L, %L)::text', (select id from club_ledger where booking_id = pg_temp.got('p1')::uuid and kind = 'payment'), 'mistake', gen_random_uuid())));

-- ===== rights =====
delete from club_staff where profile_id = pg_temp.u(4);
select pg_temp.t('F13 a removed receptionist cannot record money (next call, same sign-in)', '^ERR forbidden$', pg_temp.pay(4, pg_temp.walkin(6, 3, '12:00'), 2000, 'cash', gen_random_uuid()));
insert into club_staff (club_id, profile_id, role) values (pg_temp.a(), pg_temp.u(4), 'receptionist');
select pg_temp.t('F14 another club''s owner cannot read club A''s report', '^ERR forbidden$', pg_temp.r(pg_temp.u(5), format('select count(*)::text from club_period_report(%L, current_date, current_date)', pg_temp.a())));
select pg_temp.t('F14b a receptionist cannot read the report', '^ERR forbidden$', pg_temp.r(pg_temp.u(3), format('select count(*)::text from club_period_report(%L, current_date, current_date)', pg_temp.a())));
select pg_temp.t('F14c a manager reads today and yesterday only', '^2 ERR forbidden$', pg_temp.r(pg_temp.u(2), format('select count(*)::text from club_period_report(%L, current_date - 1, current_date)', pg_temp.a())) || ' ' ||
  pg_temp.r(pg_temp.u(2), format('select count(*)::text from club_period_report(%L, current_date - 7, current_date)', pg_temp.a())));
select pg_temp.t('F14d nobody reads the ledger table directly', '^ERR permission denied', pg_temp.r(pg_temp.u(1), 'select count(*)::text from club_ledger'));

-- ===== the five dates: booked Monday, paid Tuesday, played Friday, refunded the next Monday, settled in between =====
-- a fixed week in the future (days +7 .. +14 from today), so nothing else of this test falls on those days
select pg_temp.keep('mon', (current_date + 7 + ((8 - extract(isodow from current_date + 7)::int) % 7))::text) \g /dev/null   -- next Monday on or after +7
select pg_temp.keep('w', pg_temp.walkin(1, (pg_temp.got('mon')::date + 4 - current_date), '18:00')::text) \g /dev/null           -- played Friday 18:00
alter table club_ledger disable trigger club_ledger_immutable;
update bookings set created_at = pg_temp.lt(pg_temp.got('mon')::date, '09:00') where id = pg_temp.got('w')::uuid;          -- booked Monday
select pg_temp.pay(3, pg_temp.got('w')::uuid, 2000, 'cash', gen_random_uuid()) \g /dev/null
update club_ledger set recorded_at = pg_temp.lt(pg_temp.got('mon')::date + 1, '13:00') where booking_id = pg_temp.got('w')::uuid;   -- paid Tuesday
insert into club_payouts (club_id, amount_usd, paid_at, method, created_by) values (pg_temp.a(), 50, pg_temp.got('mon')::date + 3, 'transfer', pg_temp.u(9));  -- settled Thursday
alter table club_ledger enable trigger club_ledger_immutable;
select pg_temp.t('F15 Monday: booked 1; nothing received; no revenue (a future booking is not money)', '^1 0 0 0$',
  pg_temp.r(pg_temp.u(1), format('select bookings_made || %L || cash_received_cents || %L || court_revenue_cents || %L || bookings_played from club_period_report(%L, %L, %L)', ' ', ' ', ' ', pg_temp.a(), pg_temp.got('mon'), pg_temp.got('mon'))));
select pg_temp.t('F15b Tuesday: $20 cash received; not played, no revenue', '^0 2000 0$',
  pg_temp.r(pg_temp.u(1), format('select bookings_made || %L || cash_received_cents || %L || court_revenue_cents from club_period_report(%L, %L::date + 1, %L::date + 1)', ' ', ' ', pg_temp.a(), pg_temp.got('mon'), pg_temp.got('mon'))));
select pg_temp.t('F15c Thursday: the $50 payout is a settlement, not revenue', '^5000 0$',
  pg_temp.r(pg_temp.u(1), format('select settled_cents || %L || court_revenue_cents from club_period_report(%L, %L::date + 3, %L::date + 3)', ' ', pg_temp.a(), pg_temp.got('mon'), pg_temp.got('mon'))));
select pg_temp.t('F15d Friday: played 1; $20 revenue; nothing received that day; nothing outstanding', '^1 2000 0 0$',
  pg_temp.r(pg_temp.u(1), format('select bookings_played || %L || court_revenue_cents || %L || cash_received_cents || %L || outstanding_cents from club_period_report(%L, %L::date + 4, %L::date + 4)', ' ', ' ', ' ', pg_temp.a(), pg_temp.got('mon'), pg_temp.got('mon'))));
select pg_temp.t('F15e the week in one call: each amount once, on its own day (7 rows)', '^7 1 2000 2000 5000$',
  pg_temp.r(pg_temp.u(1), format('select count(*) || %L || sum(bookings_made) || %L || sum(cash_received_cents) || %L || sum(court_revenue_cents) || %L || sum(settled_cents) from club_period_report(%L, %L, %L::date + 6)', ' ', ' ', ' ', ' ', pg_temp.a(), pg_temp.got('mon'), pg_temp.got('mon'))));

-- ===== local day boundaries (Beirut, UTC+2 in winter) =====
select pg_temp.keep('bd', pg_temp.walkin(2, (pg_temp.got('mon')::date + 4 - current_date), '20:00')::text) \g /dev/null
select pg_temp.pay(3, pg_temp.got('bd')::uuid, 700, 'cash', gen_random_uuid()) \g /dev/null
select pg_temp.pay(3, pg_temp.got('bd')::uuid, 1300, 'cash', gen_random_uuid()) \g /dev/null
alter table club_ledger disable trigger club_ledger_immutable;
update club_ledger set recorded_at = pg_temp.lt(pg_temp.got('mon')::date + 5, '23:59:59') where booking_id = pg_temp.got('bd')::uuid and amount_cents = 700;
update club_ledger set recorded_at = pg_temp.lt(pg_temp.got('mon')::date + 6, '00:00:00') where booking_id = pg_temp.got('bd')::uuid and amount_cents = 1300;
alter table club_ledger enable trigger club_ledger_immutable;
select pg_temp.t('F16 23:59:59 Beirut counts on Saturday, 00:00:00 on Sunday (UTC 21:59:59 / 22:00:00)', '^700 1300$',
  pg_temp.r(pg_temp.u(1), format('select string_agg(cash_received_cents::text, %L order by day) from club_period_report(%L, %L::date + 5, %L::date + 6)', ' ', pg_temp.a(), pg_temp.got('mon'), pg_temp.got('mon'))));

-- ===== exactness =====
select pg_temp.keep('x', pg_temp.walkin(3, 4, '12:00')::text) \g /dev/null
select pg_temp.pay(3, pg_temp.got('x')::uuid, 10, 'cash', gen_random_uuid()) from generate_series(1, 3) \g /dev/null
select pg_temp.t('F17 three payments of 10 cents are exactly 30 (integer cents, no floating point)', '^2000/30/1970/0$', pg_temp.money(pg_temp.got('x')::uuid));
select pg_temp.t('F17b prices convert to cents by rounding half away from zero: 19.995 -> 2000, 0.125 -> 13', '^2000 13$', (select cents(19.995) || ' ' || cents(0.125)));
select pg_temp.t('F17c every money column of the report is an integer type', '^0$', (select count(*)::text from (select unnest(proallargtypes) t, unnest(proargnames) n from pg_proc where proname = 'club_period_report') x where n like '%cents' and t <> 'bigint'::regtype));

-- ===== the drawer (RM9) =====
select pg_temp.keep('s3', (select id::text from cash_sessions where opened_by = pg_temp.u(3) and closed_at is null)) \g /dev/null
select pg_temp.keep('exp', (select (float_cents + coalesce((select sum(amount_cents) from club_ledger where session_id = s.id and method = 'cash' and kind in ('payment', 'void')), 0))::text from cash_sessions s where id = pg_temp.got('s3')::uuid)) \g /dev/null
select pg_temp.t('F18 closing with a difference needs a note', '^ERR note_required$', pg_temp.r(pg_temp.u(3), format('select close_cash_session(%L, %s, %L)::text', pg_temp.got('s3'), pg_temp.got('exp')::bigint - 500, '')));
select pg_temp.t('F18b with a note: closed, the difference is -500 cents', '^-500$', pg_temp.r(pg_temp.u(3), format('select close_cash_session(%L, %s, %L)::text', pg_temp.got('s3'), pg_temp.got('exp')::bigint - 500, 'gave $5 too much change')));
select pg_temp.t('F18b2 ... the note and both totals are kept', '^gave \$5 too much change$', (select difference_note from cash_sessions where id = pg_temp.got('s3')::uuid and counted_cents = expected_cents - 500));
select pg_temp.keep('nd', pg_temp.walkin(4, 4, '12:00')::text) \g /dev/null
select pg_temp.t('F18c cash without an open drawer is refused; card is fine', '^ERR no_open_session 0$',
  pg_temp.pay(3, pg_temp.got('nd')::uuid, 2000, 'cash', gen_random_uuid()) || ' ' || split_part(pg_temp.pay(3, pg_temp.got('nd')::uuid, 2000, 'card', gen_random_uuid()), ' ', 2));

select case when ok then 'PASS' else 'FAIL' end || ' ' || name || case when ok then '' else ' -> ' || coalesce(got, 'NULL') end from res order by n;
select format('%s/%s passed', count(*) filter (where ok), count(*)) from res;
