-- 0.9.0 financial safety qualification: ledger conservation under a long random sequence of desk and owner
-- operations, on a scratch copy of club090 (LOCAL ONLY; conservation.sh). Ported from the 7 Dec prototype (WS7) to the
-- drafts 0140–0142 as they are now: three ranks, the six-argument payment (what the screen showed: amount owed AND the
-- booking's ledger revision), request replays, the cancellation decision recorded at cancellation, the cash-refund
-- source setting (RM11), period totals.
-- A fixed seed (:seed) drives :ops operations by a manager, two receptionists and the owner: walk-ins, partial and
-- full payments in cash and card from fresh or STALE screens, replays and conflicting replays, voids, waivers,
-- adjustments, refunds (from a drawer or outside the drawers, per :refund_source), price changes (moves), club- and
-- player-caused cancellations, no-shows, changes of the club's cut-off, drawers closed (exact or short) and reopened.
-- Every operation runs as the person doing it, through the drafts' own functions.
-- After every 50 operations and at the end, on the whole club:
--   C1  per booking: the ledger's sums by kind are exactly booking_money's paid / refunded / waived / adjusted
--   C2  per booking: outstanding and refund due are never negative, never both above zero
--   C3  the report over the period: cash + card received = net desk payments in the ledger; refunds, waivers and
--       adjustments equal the ledger's
--   C4  every closed drawer: expected = float + net cash payments − cash refunds recorded in it
--   C5  the ledger only grows: no earlier row changed; rows = operations that recorded something
--   C6  money kept (paid − refunded) never exceeds what is owed after credits, unless shown as owed back
--   C7  outstanding = max(due − (paid − refunded) − waived − adjusted, 0)
--   C8  a payment from a stale screen (amount owed or ledger revision no longer what it showed) never records
--       (checked at each such operation)
--   C9  a replay answers the first entry and writes nothing; the same request id with another amount is request_conflict
--   C10 a cancellation's money decision never changes after it was taken, whatever the club's cut-off becomes
--   C11 club_period_totals = the sum of club_period_report's days
--   C12 a drawer never receives an entry after it closed
\set ON_ERROR_STOP 1
set client_min_messages = warning;
select setseed(:seed / 1000000.0);
insert into app_settings (key, value) values ('club090.cash_refund_source', :'refund_source')
  on conflict (key) do update set value = excluded.value;
select set_config('cons.ops', :'ops', false), set_config('cons.refund_source', :'refund_source', false) \g /dev/null
create temp table cons_log (step int, op text, who int, result text, recorded boolean default false);
create temp table cons_fail (step int, chk text, detail text);
create temp table cons_screen (booking_id uuid primary key, outstanding bigint, rev int);          -- what a desk screen last showed
create temp table cons_pay (entry_id bigint, booking_id uuid, amount bigint, method text, who int, request uuid, seen_o bigint, seen_r int);
create temp table cons_closed (session_id uuid primary key, last_id bigint);                   -- C12: the ledger's last id when it closed
create temp table cons_cancel (booking_id uuid primary key, owes boolean, money_owes boolean);  -- C10: the decision and what booking_money says
create function pg_temp.u(n int) returns uuid language sql as $$ select ('e7c90000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.club() returns uuid language sql as $$ select id from clubs where slug = 'zz-cons-090' $$;
create function pg_temp.rev(b uuid) returns int language sql as $$ select count(*)::int from club_ledger where booking_id = b $$;
-- as a person: the result text, or 'ERR <message>'
create function pg_temp.as(who int, q text) returns text language plpgsql as $f$
declare res text;
begin
  perform set_config('request.jwt.claim.sub', pg_temp.u(who)::text, true);
  execute 'set local role authenticated';
  begin execute q into res; res := coalesce(res, 'ok');
  exception when others then res := 'ERR ' || sqlerrm; end;
  execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
  return res;
end $f$;

insert into auth.users (id, phone, email) select pg_temp.u(n), null, 'cons' || n || '@club090.test' from generate_series(1, 5) n;
update profiles set name = 'zz cons ' || right(id::text, 1), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id::text like 'e7c90000-%';
insert into clubs (name, slug, timezone, slot_minutes, open_time, close_time, min_booking_minutes, max_booking_minutes, booking_window_days, cancel_cutoff_hours, payment_mode, active, is_demo)
  select 'Conservation Club 090', 'zz-cons-090', timezone, 30, '00:00', '23:59', 60, 120, 30, 6, 'at_desk', true, true from clubs where slug = 'batroun';
-- 1 owner, 2 manager, 3 and 4 receptionists
insert into club_staff (club_id, profile_id, role) values (pg_temp.club(), pg_temp.u(1), 'owner'), (pg_temp.club(), pg_temp.u(2), 'manager'),
  (pg_temp.club(), pg_temp.u(3), 'receptionist'), (pg_temp.club(), pg_temp.u(4), 'receptionist');
insert into courts (club_id, name, sport, sort) select pg_temp.club(), 'zz-c-' || n, 'padel', 960 + n from generate_series(1, 8) n;
insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) values
  (pg_temp.club(), null, 127, '00:00', '17:00', 20, 'day'), (pg_temp.club(), null, 127, '17:00', '23:59', 32.5, 'evening');
select pg_temp.as(3, format('select open_cash_session(%L, 5000)::text', pg_temp.club())), pg_temp.as(4, format('select open_cash_session(%L, 0)::text', pg_temp.club())),
       pg_temp.as(2, format('select open_cash_session(%L, 2000)::text', pg_temp.club())) \g /dev/null

create temp table cons_seen (n bigint, h text);
insert into cons_seen values (0, md5(''));
create function pg_temp.check_all(step int) returns void language plpgsql as $f$
declare prev record; rep record; led record; tot record; r0 date := (now() at time zone 'Asia/Beirut')::date - 1; r1 date := (now() at time zone 'Asia/Beirut')::date + 1;
begin
  insert into cons_fail select step, 'C1', b.id || ' ' || m.paid_cents || '/' || l.p || ' ' || m.refunded_cents || '/' || l.r || ' ' || m.waived_cents || '/' || l.w || ' ' || m.adjusted_cents || '/' || l.a
    from bookings b cross join lateral booking_money(b.id) m
    cross join lateral (select coalesce(sum(amount_cents) filter (where kind in ('payment', 'void')), 0) p, coalesce(sum(amount_cents) filter (where kind = 'refund'), 0) r,
                               coalesce(sum(amount_cents) filter (where kind = 'waiver'), 0) w, coalesce(sum(amount_cents) filter (where kind = 'adjustment'), 0) a
                          from club_ledger where booking_id = b.id) l
   where b.club_id = pg_temp.club() and (m.paid_cents, m.refunded_cents, m.waived_cents, m.adjusted_cents) is distinct from (l.p, l.r, l.w, l.a);
  insert into cons_fail select step, 'C2', b.id || ' outstanding ' || m.outstanding_cents || ' refund due ' || m.refund_due_cents
    from bookings b cross join lateral booking_money(b.id) m
   where b.club_id = pg_temp.club() and (m.outstanding_cents < 0 or m.refund_due_cents < 0 or (m.outstanding_cents > 0 and m.refund_due_cents > 0));
  insert into cons_fail select step, 'C6', b.id || format(' kept %s > owed %s + owed back %s', m.paid_cents - m.refunded_cents,
         greatest(m.due_cents - m.waived_cents - m.adjusted_cents, 0), m.refund_due_cents)
    from bookings b cross join lateral booking_money(b.id) m
   where b.club_id = pg_temp.club() and m.paid_cents - m.refunded_cents > greatest(m.due_cents - m.waived_cents - m.adjusted_cents, 0) + m.refund_due_cents;
  insert into cons_fail select step, 'C7', b.id || format(' due %s paid %s refunded %s waived %s adjusted %s: outstanding %s',
         m.due_cents, m.paid_cents, m.refunded_cents, m.waived_cents, m.adjusted_cents, m.outstanding_cents)
    from bookings b cross join lateral booking_money(b.id) m
   where b.club_id = pg_temp.club() and m.outstanding_cents <> greatest(m.due_cents - (m.paid_cents - m.refunded_cents) - m.waived_cents - m.adjusted_cents, 0);
  -- C3 and C11, as the owner
  perform set_config('request.jwt.claim.sub', pg_temp.u(1)::text, true);
  select coalesce(sum(cash_received_cents + card_received_cents), 0) rec, coalesce(sum(refunds_at_club_cents), 0) ref,
         coalesce(sum(waived_cents), 0) wai, coalesce(sum(adjustments_cents), 0) adj,
         coalesce(sum(earned_cents), 0) ear, coalesce(sum(outstanding_cents), 0) ows, coalesce(sum(cash_received_cents), 0) cash
    into rep from club_period_report(pg_temp.club(), r0, r1);
  select rec, ref, wai, adj, ear, ows, cash into tot from (select cash_received_cents + card_received_cents rec, refunds_at_club_cents ref, waived_cents wai,
         adjustments_cents adj, earned_cents ear, outstanding_cents ows, cash_received_cents cash from club_period_totals(pg_temp.club(), r0, r1)) t;
  perform set_config('request.jwt.claim.sub', '', true);
  select coalesce(sum(amount_cents) filter (where kind in ('payment', 'void')), 0) rec, coalesce(sum(amount_cents) filter (where kind = 'refund'), 0) ref,
         coalesce(sum(amount_cents) filter (where kind = 'waiver'), 0) wai, coalesce(sum(amount_cents) filter (where kind = 'adjustment'), 0) adj
    into led from club_ledger where club_id = pg_temp.club();
  if (rep.rec, rep.ref, rep.wai, rep.adj) is distinct from (led.rec, led.ref, led.wai, led.adj) then
    insert into cons_fail values (step, 'C3', format('report %s/%s/%s/%s ledger %s/%s/%s/%s', rep.rec, rep.ref, rep.wai, rep.adj, led.rec, led.ref, led.wai, led.adj));
  end if;
  if (tot.rec, tot.ref, tot.wai, tot.adj, tot.ear, tot.ows, tot.cash) is distinct from (rep.rec, rep.ref, rep.wai, rep.adj, rep.ear, rep.ows, rep.cash) then
    insert into cons_fail values (step, 'C11', format('totals %s report %s', row(tot.rec, tot.ref, tot.wai, tot.adj, tot.ear, tot.ows, tot.cash), row(rep.rec, rep.ref, rep.wai, rep.adj, rep.ear, rep.ows, rep.cash)));
  end if;
  -- C4: expected = float + net cash payments − cash refunds from this drawer (RM11 'drawer'; none under 'outside_drawers')
  insert into cons_fail select step, 'C4', s.id || ' expected ' || s.expected_cents || ' recomputed ' || (s.float_cents + coalesce(x.c, 0))
    from cash_sessions s left join lateral (select sum(case when kind = 'refund' then -amount_cents else amount_cents end) c from club_ledger
                                             where session_id = s.id and method = 'cash' and kind in ('payment', 'void', 'refund')) x on true
   where s.club_id = pg_temp.club() and s.closed_at is not null and s.expected_cents <> s.float_cents + coalesce(x.c, 0);
  -- C12: nothing recorded in a drawer after it closed
  -- (by ledger order: in this single-transaction run now() does not move, so times cannot order the close)
  insert into cons_fail select step, 'C12', 'entry ' || l.id || ' in drawer ' || c.session_id || ' after it closed (last id then ' || c.last_id || ')'
    from cons_closed c join club_ledger l on l.session_id = c.session_id where l.id > c.last_id;
  insert into cons_fail select step, 'C12', 'drawer ' || s.id || ' is closed but its close was not seen'
    from cash_sessions s where s.club_id = pg_temp.club() and s.closed_at is not null and not exists (select 1 from cons_closed c where c.session_id = s.id);
  -- C10: a cancellation's decision, once seen, never changes
  insert into cons_fail select step, 'C10', b.id || format(' cancel_owes was %s, now %s; owed (booking_money) was %s, now %s', c.owes, b.cancel_owes, c.money_owes, m.owes)
    from cons_cancel c join bookings b on b.id = c.booking_id cross join lateral booking_money(b.id) m
   where b.status = 'cancelled' and (b.cancel_owes is distinct from c.owes or m.owes is distinct from c.money_owes);
  insert into cons_cancel select b.id, b.cancel_owes, m.owes from bookings b cross join lateral booking_money(b.id) m
   where b.club_id = pg_temp.club() and b.status = 'cancelled' on conflict (booking_id) do nothing;
  -- C5
  select * into prev from cons_seen;
  if (select md5(coalesce(string_agg(l::text, '|' order by id), '')) from (select * from club_ledger where club_id = pg_temp.club() order by id limit prev.n) l) <> prev.h then
    insert into cons_fail values (step, 'C5', 'an earlier ledger row changed');
  end if;
  if (select count(*) from club_ledger where club_id = pg_temp.club() and kind <> 'price_change') <> (select count(*) from cons_log where recorded) then
    insert into cons_fail values (step, 'C5', format('ledger rows %s, recorded operations %s',
      (select count(*) from club_ledger where club_id = pg_temp.club() and kind <> 'price_change'), (select count(*) from cons_log where recorded)));
  end if;
  update cons_seen set n = (select count(*) from club_ledger where club_id = pg_temp.club()),
                       h = (select md5(coalesce(string_agg(l::text, '|' order by id), '')) from (select * from club_ledger where club_id = pg_temp.club() order by id) l);
end $f$;

-- D (deterministic, every seed): one LATE and one EARLY player cancellation with money on them, then the club moves its
-- cut-off both ways. Whatever the random part does, every run contains a cancellation whose debt a cut-off change
-- would flip if it were recomputed (the cancellation-policy mutation must always be caught).
do $$
declare late uuid; early uuid; k uuid; t timestamptz; res text; m record;
begin
  select id into k from courts where club_id = pg_temp.club() order by sort limit 1;
  -- late: tomorrow 10:00 at the club (always inside the opening hours), with the club's cut-off set just past it for
  -- this check, so it is late at any hour of the run (11 Dec: "3 hours from now" fell after closing from 19:30 Beirut,
  -- and every run failed between 19:30 and 23:59); early: five days ahead, far outside that cut-off
  t := (((now() at time zone 'Asia/Beirut')::date + 1) + time '10:00') at time zone 'Asia/Beirut';
  update clubs set cancel_cutoff_hours = ceil(extract(epoch from t - now()) / 3600)::int + 1 where id = pg_temp.club();
  late := pg_temp.as(3, format('select booking_id::text from staff_book_req(%L, %L, %L, %L, %L, null, gen_random_uuid())', pg_temp.club(), k, t, t + interval '1 hour', 'zz late canceller'))::uuid;
  t := (((now() at time zone 'Asia/Beirut')::date + 5) + time '10:00') at time zone 'Asia/Beirut';
  early := pg_temp.as(3, format('select booking_id::text from staff_book_req(%L, %L, %L, %L, %L, null, gen_random_uuid())', pg_temp.club(), k, t, t + interval '1 hour', 'zz early canceller'))::uuid;
  insert into cons_log (step, op, who, result) values (0, 'book', 3, 'booked'), (0, 'book', 3, 'booked');
  for b in 1 .. 2 loop
    res := pg_temp.as(3, format('select entry_id::text from record_reception_payment(%L, 500, ''cash'', gen_random_uuid(), %s, %s)',
                                case b when 1 then late else early end, (select outstanding_cents from booking_money(case b when 1 then late else early end)),
                                pg_temp.rev(case b when 1 then late else early end)));
    insert into cons_log values (0, 'pay', 3, res, res not like 'ERR%');
  end loop;
  res := pg_temp.as(3, format('select club_cancel_booking(%L, false)::text', late));
  res := res || ' ' || pg_temp.as(3, format('select club_cancel_booking(%L, false)::text', early));
  insert into cons_log values (0, 'cancel', 3, res, false);
  update clubs set cancel_cutoff_hours = 6 where id = pg_temp.club();   -- back to the club's own cut-off (decisions are recorded)
  insert into cons_fail select 0, 'D1', format('late player cancellation: cancel_owes %s, owes %s, outstanding %s (%s)', b.cancel_owes, x.owes, x.outstanding_cents, res)
    from bookings b cross join lateral booking_money(b.id) x where b.id = late and not (b.cancel_owes and x.owes and x.outstanding_cents > 0);
  insert into cons_fail select 0, 'D1', format('early player cancellation: cancel_owes %s, owes %s, refund due %s (%s)', b.cancel_owes, x.owes, x.refund_due_cents, res)
    from bookings b cross join lateral booking_money(b.id) x where b.id = early and not (not b.cancel_owes and not x.owes and x.refund_due_cents = 500);
  perform pg_temp.check_all(0);                                     -- C10 records both decisions
  update clubs set cancel_cutoff_hours = 0 where id = pg_temp.club();   -- the late one would no longer be late
  perform pg_temp.check_all(0);
  update clubs set cancel_cutoff_hours = 168 where id = pg_temp.club(); -- the early one would now be late (0152: 168 h is the most a club may set)
  perform pg_temp.check_all(0);
  update clubs set cancel_cutoff_hours = 6 where id = pg_temp.club();
  if (select count(*) from cons_cancel where booking_id in (late, early)) <> 2 then insert into cons_fail values (0, 'D1', 'the two cancellations were not recorded'); end if;
end $$;

-- D2 and D3 (deterministic, every seed; added 10 Dec night so each money mutation is caught on every applicable run,
-- not only when the random part happens to produce the case):
--   D2 (C8): a payment sent from a screen opened before another payment on the same booking must be refused.
--   D3 (C4): under 'drawer', one cash payment and one cash refund through the same drawer, then an exact close:
--            the close's expected total must subtract the refund. (Under 'outside_drawers' no refund enters a drawer.)
do $$
declare b uuid; k uuid; t timestamptz; so bigint; sr int; res text; ses uuid; amt bigint; nl bigint;
begin
  select id into k from courts where club_id = pg_temp.club() order by sort desc limit 1;
  t := (((now() at time zone 'Asia/Beirut')::date + 6) + time '08:00') at time zone 'Asia/Beirut';
  b := pg_temp.as(3, format('select booking_id::text from staff_book_req(%L, %L, %L, %L, %L, null, gen_random_uuid())', pg_temp.club(), k, t, t + interval '1 hour', 'zz stale screen'))::uuid;
  insert into cons_log (step, op, who, result) values (0, 'book', 3, 'booked');
  so := (select outstanding_cents from booking_money(b)); sr := pg_temp.rev(b);          -- screen A opened
  res := pg_temp.as(4, format('select entry_id::text from record_reception_payment(%L, 300, ''card'', gen_random_uuid(), %s, %s)', b, so, sr));
  insert into cons_log values (0, 'pay', 4, res, res not like 'ERR%');
  if res like 'ERR%' then insert into cons_fail values (0, 'D2', 'the fresh payment was refused: ' || res); end if;
  nl := (select count(*) from club_ledger where club_id = pg_temp.club());
  res := pg_temp.as(3, format('select entry_id::text from record_reception_payment(%L, 200, ''card'', gen_random_uuid(), %s, %s)', b, so, sr));   -- screen A, now stale
  insert into cons_log values (0, 'pay-stale', 3, res, res not like 'ERR%');
  if res not like 'ERR payment_changed_elsewhere%' or (select count(*) from club_ledger where club_id = pg_temp.club()) <> nl then
    insert into cons_fail values (0, 'C8', format('D2: a payment from a stale screen (%s/%s) answered %s', so, sr, res));
  end if;
  if current_setting('cons.refund_source') = 'drawer' then
    t := t + interval '2 hours';
    b := pg_temp.as(3, format('select booking_id::text from staff_book_req(%L, %L, %L, %L, %L, null, gen_random_uuid())', pg_temp.club(), k, t, t + interval '1 hour', 'zz drawer refund'))::uuid;
    insert into cons_log (step, op, who, result) values (0, 'book', 3, 'booked');
    res := pg_temp.as(3, format('select entry_id::text from record_reception_payment(%L, 700, ''cash'', gen_random_uuid(), %s, %s)', b, (select outstanding_cents from booking_money(b)), pg_temp.rev(b)));
    insert into cons_log values (0, 'pay', 3, res, res not like 'ERR%');
    res := pg_temp.as(3, format('select club_cancel_booking(%L, false)::text', b));         -- early player cancellation: 700 due back
    insert into cons_log values (0, 'cancel', 3, res, false);
    select id into ses from cash_sessions where club_id = pg_temp.club() and opened_by = pg_temp.u(3) and closed_at is null;
    res := pg_temp.as(1, format('select owner_money_entry(%L, ''refund'', 700, ''cash'', %L, gen_random_uuid(), %L)::text', b, 'handed back', ses));
    insert into cons_log values (0, 'refund-cash', 1, res, res not like 'ERR%');
    if res like 'ERR%' or not exists (select 1 from club_ledger where session_id = ses and kind = 'refund') then
      insert into cons_fail values (0, 'D3', 'the cash refund from the drawer was not recorded: ' || res);
    end if;
    amt := (select float_cents from cash_sessions where id = ses)
         + coalesce((select sum(case when kind = 'refund' then -amount_cents else amount_cents end) from club_ledger
                      where session_id = ses and method = 'cash' and kind in ('payment', 'void', 'refund')), 0);
    res := pg_temp.as(3, format('select close_cash_session(%L, %s, %L)::text', ses, amt, 'exact'));
    insert into cons_log values (0, 'close', 3, case when res like 'ERR%' then res else 'done' end, false);
    if res like 'ERR%' then insert into cons_fail values (0, 'D3', 'the exact close was refused: ' || res);
    else insert into cons_closed values (ses, coalesce((select max(id) from club_ledger), 0)); end if;
    res := pg_temp.as(3, format('select open_cash_session(%L, 0)::text', pg_temp.club()));
    insert into cons_log values (0, 'open', 3, case when res like 'ERR%' then res else 'done' end, false);
  end if;
  perform pg_temp.check_all(0);                                     -- C4 and C8 on the deterministic part
end $$;

do $$
declare i int; r float; who int; b uuid; k uuid; t timestamptz; m record; e record; p record; sc record; res text; amt bigint;
        ses uuid; d int; slot int; req uuid; n0 bigint; stale boolean; so bigint; sr int; meth text;
begin
  for i in 1 .. current_setting('cons.ops')::int loop
    r := random(); who := 2 + floor(random() * 3)::int;   -- 2 manager, 3 and 4 receptionists
    if r < 0.20 or not exists (select 1 from bookings where club_id = pg_temp.club()) then
      -- a walk-in: today (some inside the cut-off) or the next six days
      d := floor(random() * 7)::int; slot := floor(random() * 30)::int;
      select id into k from courts where club_id = pg_temp.club() order by random() limit 1;
      t := (((now() at time zone 'Asia/Beirut')::date + d)::timestamp + time '07:00' + make_interval(mins => slot * 30)) at time zone 'Asia/Beirut';
      res := pg_temp.as(who, format('select booking_id::text from staff_book_req(%L, %L, %L, %L, %L, null, gen_random_uuid())', pg_temp.club(), k, t, t + interval '1 hour', 'zz walk-in ' || i));
      insert into cons_log (step, op, who, result) values (i, 'book', who, case when res like 'ERR%' then res else 'booked' end);
      continue;
    end if;
    select x.id into b from bookings x where x.club_id = pg_temp.club() order by random() limit 1;
    select * into m from booking_money(b);
    if r < 0.42 then
      -- a payment from a desk screen: usually what the screen shows now; sometimes a screen opened earlier (stale)
      select * into sc from cons_screen where booking_id = b;
      stale := found and random() < 0.3;
      if stale then so := sc.outstanding; sr := sc.rev; else so := m.outstanding_cents; sr := pg_temp.rev(b); end if;
      insert into cons_screen values (b, m.outstanding_cents, pg_temp.rev(b)) on conflict (booking_id) do update set outstanding = excluded.outstanding, rev = excluded.rev;
      amt := case when so > 0 and random() < 0.9 then 1 + floor(random() * so)::bigint else so + 100 end;
      meth := case when random() < 0.7 then 'cash' else 'card' end; req := gen_random_uuid(); n0 := pg_temp.rev(b);
      res := pg_temp.as(who, format('select entry_id::text from record_reception_payment(%L, %s, %L, %L, %s, %s)', b, amt, meth, req, so, sr));
      insert into cons_log values (i, case when stale then 'pay-stale' else 'pay' end, who, res, res not like 'ERR%');
      if res not like 'ERR%' then insert into cons_pay values (res::bigint, b, amt, meth, who, req, so, sr); end if;
      -- C8: a screen that no longer matches the booking never records
      if (so <> m.outstanding_cents or sr <> n0) and res not like 'ERR payment_changed_elsewhere%' then
        insert into cons_fail values (i, 'C8', format('stale screen (%s/%s, now %s/%s): %s', so, sr, m.outstanding_cents, n0, res));
      end if;
    elsif r < 0.48 then
      -- a replay of an earlier successful payment (the same tap sent again), or the same id with another amount
      select * into p from cons_pay order by random() limit 1;
      if found then
        n0 := (select count(*) from club_ledger where club_id = pg_temp.club());
        if random() < 0.75 then
          res := pg_temp.as(p.who, format('select entry_id || '' '' || replayed from record_reception_payment(%L, %s, %L, %L, %s, %s)', p.booking_id, p.amount, p.method, p.request, p.seen_o, p.seen_r));
          if res <> p.entry_id || ' true' then insert into cons_fail values (i, 'C9', format('replay of %s answered %s', p.entry_id, res)); end if;
          insert into cons_log values (i, 'replay', p.who, res, false);
        else
          res := pg_temp.as(p.who, format('select entry_id::text from record_reception_payment(%L, %s, %L, %L, %s, %s)', p.booking_id, p.amount + 1, p.method, p.request, p.seen_o, p.seen_r));
          if res not like 'ERR request_conflict%' then insert into cons_fail values (i, 'C9', format('conflicting replay of %s answered %s', p.entry_id, res)); end if;
          insert into cons_log values (i, 'replay-conflict', p.who, res, false);
        end if;
        if (select count(*) from club_ledger where club_id = pg_temp.club()) <> n0 then insert into cons_fail values (i, 'C9', 'a replay wrote a ledger row'); end if;
      end if;
    elsif r < 0.56 then
      -- a void of the person's own payment
      select l.* into e from club_ledger l where l.club_id = pg_temp.club() and l.kind = 'payment' and l.recorded_by = pg_temp.u(who)
        and not exists (select 1 from club_ledger v where v.voids_id = l.id) order by random() limit 1;
      if found then
        res := pg_temp.as(who, format('select void_reception_payment(%s, %L, gen_random_uuid())::text', e.id, 'wrong amount'));
        insert into cons_log values (i, 'void', who, res, res not like 'ERR%');
      end if;
    elsif r < 0.62 then
      res := pg_temp.as(1, format('select owner_money_entry(%L, ''waiver'', %s, null, %L, gen_random_uuid())::text', b, greatest(1, floor(m.outstanding_cents * random())::bigint), 'goodwill'));
      insert into cons_log values (i, 'waive', 1, res, res not like 'ERR%');
    elsif r < 0.66 then
      res := pg_temp.as(1, format('select owner_money_entry(%L, ''adjustment'', %s, null, %L, gen_random_uuid())::text', b, (case when random() < 0.5 then -1 else 1 end) * (1 + floor(random() * 500))::bigint, 'correction'));
      insert into cons_log values (i, 'adjust', 1, res, res not like 'ERR%');
    elsif r < 0.73 then
      -- the owner hands back what is due (or tries more); cash from a drawer under 'drawer', by card sometimes
      -- mostly a booking that is owed something back (a club cancellation after payment, a cheaper move), if any
      if random() < 0.8 then
        select x.id into k from bookings x cross join lateral booking_money(x.id) y where x.club_id = pg_temp.club() and y.refund_due_cents > 0 order by random() limit 1;
        if found then b := k; select * into m from booking_money(b); end if;
      end if;
      amt := case when m.refund_due_cents > 0 and random() < 0.85 then 1 + floor(random() * m.refund_due_cents)::bigint else m.refund_due_cents + 50 end;
      meth := case when random() < 0.75 then 'cash' else 'card' end;
      select id into ses from cash_sessions where club_id = pg_temp.club() and closed_at is null order by random() limit 1;
      res := pg_temp.as(1, format('select owner_money_entry(%L, ''refund'', %s, %L, %L, gen_random_uuid(), %L)::text', b, amt, meth, 'handed back',
                                  case when meth = 'cash' and current_setting('cons.refund_source') = 'drawer' then ses end));
      insert into cons_log values (i, 'refund-' || meth, 1, res, res not like 'ERR%');
    elsif r < 0.78 then
      perform record_price_change(b, 20, case when random() < 0.5 then 32.5 else 15 end);
      insert into cons_log values (i, 'reprice', 0, 'recorded', false);   -- counted apart: not a desk operation
    elsif r < 0.84 then
      res := pg_temp.as(who, format('select club_cancel_booking(%L, %L)::text', b, random() < 0.5));
      insert into cons_log values (i, 'cancel', who, case when res like 'ERR%' then res else 'done' end, false);
    elsif r < 0.87 then
      -- the club changes its cut-off (C10: decisions already taken must not move)
      update clubs set cancel_cutoff_hours = (array[0, 2, 6, 12, 24, 48])[1 + floor(random() * 6)::int] where id = pg_temp.club();
      insert into cons_log values (i, 'cutoff', 1, 'done', false);
    elsif r < 0.91 then
      begin
        update bookings set status = 'no_show' where id = b and status = 'confirmed';
        insert into cons_log values (i, 'no_show', 0, 'done', false);
      exception when others then insert into cons_log values (i, 'no_show', 0, 'ERR ' || sqlerrm, false); end;
    else
      -- the drawer: close (exact or 5 dollars short, with a note) and reopen
      select id into ses from cash_sessions where club_id = pg_temp.club() and opened_by = pg_temp.u(who) and closed_at is null;
      if found then
        amt := (select float_cents from cash_sessions where id = ses)
             + coalesce((select sum(case when kind = 'refund' then -amount_cents else amount_cents end) from club_ledger
                          where session_id = ses and method = 'cash' and kind in ('payment', 'void', 'refund')), 0)
             - case when random() < 0.3 then 500 else 0 end;
        res := pg_temp.as(who, format('select close_cash_session(%L, %s, %L)::text', ses, greatest(amt, 0), 'short: counted twice'));
        insert into cons_log values (i, 'close', who, case when res like 'ERR%' then res else 'done' end, false);
        if res not like 'ERR%' then insert into cons_closed values (ses, coalesce((select max(id) from club_ledger), 0)); end if;
      end if;
      res := pg_temp.as(who, format('select open_cash_session(%L, 0)::text', pg_temp.club()));
      insert into cons_log values (i, 'open', who, case when res like 'ERR%' then res else 'done' end, false);
    end if;
    if i % 50 = 0 then perform pg_temp.check_all(i); end if;
  end loop;
end $$;
do $$ begin
  begin update club_ledger set amount_cents = amount_cents + 1 where id = (select min(id) from club_ledger where club_id = pg_temp.club()); insert into cons_fail values (-1, 'C5', 'an update was allowed');
  exception when others then if sqlerrm <> 'ledger_append_only' then insert into cons_fail values (-1, 'C5', sqlerrm); end if; end;
  begin delete from club_ledger where id = (select min(id) from club_ledger where club_id = pg_temp.club()); insert into cons_fail values (-1, 'C5', 'a delete was allowed');
  exception when others then if sqlerrm <> 'ledger_append_only' then insert into cons_fail values (-1, 'C5', sqlerrm); end if; end;
end $$;
select pg_temp.check_all(:ops);
select 'seed ' || :seed || ', refunds ' || :'refund_source' || ': operations ' || (select count(*) from cons_log) || ' (' || string_agg(op || ' ' || ok || '/' || n, ', ' order by op) || ')'
  from (select op, count(*) n, count(*) filter (where result not like 'ERR%') ok from cons_log group by op) x;
select 'refusals: ' || coalesce(string_agg(r || ' ' || n, ', ' order by n desc, r), 'none') from (select substr(result, 5) r, count(*) n from cons_log where result like 'ERR%' group by 1) x;
select 'ledger rows ' || count(*) || ', kinds ' || string_agg(distinct kind, ',') || ', drawers closed ' || (select count(*) from cash_sessions where club_id = pg_temp.club() and closed_at is not null)
       || ', cancellations ' || (select count(*) from bookings where club_id = pg_temp.club() and status = 'cancelled')
       || ' (owed ' || (select count(*) from bookings where club_id = pg_temp.club() and status = 'cancelled' and cancel_owes) || ')'
  from club_ledger where club_id = pg_temp.club();
select 'FAIL ' || step || ' ' || chk || ' ' || detail from cons_fail order by step, chk limit 20;
select case when exists (select 1 from cons_fail) then 'CONSERVATION: FAIL (' || (select count(*) from cons_fail) || ')' else 'CONSERVATION: PASS (C1-C12)' end;
