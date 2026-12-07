-- WS7 evidence: ledger conservation under a long random sequence of desk and owner operations (PROTOTYPE, disposable
-- database proto_club_roles; never a real one). A fixed seed (:seed) drives 600 operations by two receptionists and the
-- owner: walk-ins, partial and full payments in cash and card, voids, waivers, adjustments, refunds, price changes
-- (moves), cancellations by the club and by the player, no-shows, drawers closed (exact and short) and reopened.
-- Every operation goes through the prototype's functions as the person doing it; a refused operation is counted.
-- After every 50 operations, and at the end, the invariants are checked on the whole club:
--   C1 per booking: the ledger's sums by kind are exactly booking_money's paid / refunded / waived / adjusted
--   C2 per booking: outstanding and refund due are never both above zero, never negative
--   C3 the report over the whole period: cash + other received = net payments in the ledger; refunds and adjustments
--      equal too (nothing counted twice, nothing lost at a day boundary)
--   C4 every closed drawer: expected = float + net cash recorded in it; difference = counted - expected
--   C5 the ledger only grows: as many rows as operations recorded; no row changed (a checksum of earlier rows)
--   C6 money kept by the club (paid − refunded) never exceeds what is owed after credits, unless the excess is shown as owed back
--   C7 what is still owed takes into account what was handed back (paid − refunded)
\set ON_ERROR_STOP 1
select setseed(:seed / 1000000.0);
create temp table cons_log (step int, op text, who int, result text);
create temp table cons_fail (step int, chk text, detail text);
create function pg_temp.u(n int) returns uuid language sql as $$ select ('e7c00000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.club() returns uuid language sql as $$ select id from clubs where slug = 'zz-cons' $$;
-- as a person: returns the result text or 'ERR <message>'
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

insert into auth.users (id, phone) select pg_temp.u(n), '+9617668000' || lpad(n::text, 2, '0') from generate_series(1, 5) n;
update profiles set name = 'zz c ' || right(id::text, 1), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id::text like 'e7c00000-%';
insert into clubs (name, slug, timezone, slot_minutes, open_time, close_time, min_booking_minutes, max_booking_minutes, booking_window_days, cancel_cutoff_hours, payment_mode, active, is_demo)
  select 'Conservation Club', 'zz-cons', timezone, 30, '07:00', '23:00', 60, 120, 30, 6, 'at_desk', true, true from clubs where slug = 'batroun';
insert into club_staff (club_id, profile_id, role) values (pg_temp.club(), pg_temp.u(1), 'owner'), (pg_temp.club(), pg_temp.u(3), 'receptionist'), (pg_temp.club(), pg_temp.u(4), 'receptionist');
insert into courts (club_id, name, sport, sort) select pg_temp.club(), 'zz-c-' || n, 'padel', 960 + n from generate_series(1, 8) n;
insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) values
  (pg_temp.club(), null, 127, '00:00', '17:00', 20, 'day'), (pg_temp.club(), null, 127, '17:00', '23:59', 32.5, 'evening');
select pg_temp.as(3, format('select open_cash_session(%L, 5000)::text', pg_temp.club())), pg_temp.as(4, format('select open_cash_session(%L, 0)::text', pg_temp.club())) \g /dev/null

-- the checks (C5 keeps a checksum of the rows that existed at the previous check)
create temp table cons_seen (n bigint, h text);
insert into cons_seen values (0, md5(''));
create function pg_temp.check_all(step int) returns void language plpgsql as $f$
declare bad int; prev record; rep record; led record;
begin
  -- C1, C2, C6
  insert into cons_fail select step, 'C1', b.id || ' ' || m.paid_cents || '/' || l.p || ' ' || m.refunded_cents || '/' || l.r || ' ' || m.waived_cents || '/' || l.w || ' ' || m.adjusted_cents || '/' || l.a
    from bookings b cross join lateral booking_money(b.id) m
    cross join lateral (select coalesce(sum(amount_cents) filter (where kind in ('payment', 'void')), 0) p, coalesce(sum(amount_cents) filter (where kind = 'refund'), 0) r,
                               coalesce(sum(amount_cents) filter (where kind = 'waiver'), 0) w, coalesce(sum(amount_cents) filter (where kind = 'adjustment'), 0) a
                          from club_ledger where booking_id = b.id) l
   where b.club_id = pg_temp.club() and (m.paid_cents, m.refunded_cents, m.waived_cents, m.adjusted_cents) is distinct from (l.p, l.r, l.w, l.a);
  insert into cons_fail select step, 'C2', b.id || ' outstanding ' || m.outstanding_cents || ' refund due ' || m.refund_due_cents
    from bookings b cross join lateral booking_money(b.id) m
   where b.club_id = pg_temp.club() and (m.outstanding_cents < 0 or m.refund_due_cents < 0 or (m.outstanding_cents > 0 and m.refund_due_cents > 0));
  insert into cons_fail select step, 'C6', b.id || format(' kept %s (paid %s − refunded %s) > owed %s + owed back %s', m.paid_cents - m.refunded_cents, m.paid_cents, m.refunded_cents,
         greatest(m.due_cents - m.waived_cents - m.adjusted_cents, 0), m.refund_due_cents)
    from bookings b cross join lateral booking_money(b.id) m
   where b.club_id = pg_temp.club() and m.paid_cents - m.refunded_cents > greatest(m.due_cents - m.waived_cents - m.adjusted_cents, 0) + m.refund_due_cents;
  -- C7: what is owed counts what was handed back. Received (paid − refunded) plus credits (waived + adjusted) against
  -- what is due: a positive balance is owed by the player, a negative one is owed back to them
  insert into cons_fail select step, 'C7', b.id || format(' due %s paid %s refunded %s waived %s adjusted %s: outstanding %s (should be %s), refund due %s',
         m.due_cents, m.paid_cents, m.refunded_cents, m.waived_cents, m.adjusted_cents, m.outstanding_cents,
         greatest(m.due_cents - (m.paid_cents - m.refunded_cents) - m.waived_cents - m.adjusted_cents, 0), m.refund_due_cents)
    from bookings b cross join lateral booking_money(b.id) m
   where b.club_id = pg_temp.club() and m.outstanding_cents <> greatest(m.due_cents - (m.paid_cents - m.refunded_cents) - m.waived_cents - m.adjusted_cents, 0);
  -- C3: the report, as the owner, over every day the ledger touches
  perform set_config('request.jwt.claim.sub', pg_temp.u(1)::text, true);
  select coalesce(sum(cash_received_cents + other_received_cents), 0) rec, coalesce(sum(refunds_at_club_cents), 0) ref, coalesce(sum(adjustments_cents), 0) adj into rep
    from club_period_report(pg_temp.club(), current_date - 1, current_date + 1);
  perform set_config('request.jwt.claim.sub', '', true);
  select coalesce(sum(amount_cents) filter (where kind in ('payment', 'void')), 0) rec, coalesce(sum(amount_cents) filter (where kind = 'refund'), 0) ref,
         coalesce(sum(amount_cents) filter (where kind = 'adjustment'), 0) adj into led
    from club_ledger where club_id = pg_temp.club();
  if (rep.rec, rep.ref, rep.adj) is distinct from (led.rec, led.ref, led.adj) then
    insert into cons_fail values (step, 'C3', format('report %s/%s/%s ledger %s/%s/%s', rep.rec, rep.ref, rep.adj, led.rec, led.ref, led.adj));
  end if;
  -- C4
  insert into cons_fail select step, 'C4', s.id || ' expected ' || s.expected_cents || ' recomputed ' || (s.float_cents + coalesce(x.c, 0))
    from cash_sessions s left join lateral (select sum(amount_cents) c from club_ledger where session_id = s.id and method = 'cash' and kind in ('payment', 'void')) x on true
   where s.club_id = pg_temp.club() and s.closed_at is not null and s.expected_cents <> s.float_cents + coalesce(x.c, 0);
  -- C5: the rows that existed last time are unchanged, and the count matches what was recorded
  select * into prev from cons_seen;
  if (select md5(coalesce(string_agg(l::text, '|' order by id), '')) from (select * from club_ledger where club_id = pg_temp.club() order by id limit prev.n) l) <> prev.h then
    insert into cons_fail values (step, 'C5', 'an earlier ledger row changed');
  end if;
  if (select count(*) from club_ledger where club_id = pg_temp.club()) <> (select count(*) from cons_log where result ~ '^(rec|ok)') then
    insert into cons_fail values (step, 'C5', format('ledger rows %s, recorded operations %s', (select count(*) from club_ledger where club_id = pg_temp.club()), (select count(*) from cons_log where result ~ '^(rec|ok)')));
  end if;
  update cons_seen set n = (select count(*) from club_ledger where club_id = pg_temp.club()),
                       h = (select md5(coalesce(string_agg(l::text, '|' order by id), '')) from (select * from club_ledger where club_id = pg_temp.club() order by id) l);
end $f$;

-- 600 random operations
do $$
declare i int; r float; who int; b uuid; k uuid; t timestamptz; m record; e record; res text; amt bigint; ses uuid; d int; slot int;
begin
  for i in 1 .. 600 loop
    r := random(); who := case when random() < 0.5 then 3 else 4 end;
    if r < 0.22 or not exists (select 1 from bookings where club_id = pg_temp.club()) then
      -- a walk-in on a random free slot, days +1..+6 (or today later)
      d := floor(random() * 6)::int; slot := floor(random() * 30)::int;
      select id into k from courts where club_id = pg_temp.club() order by random() limit 1;
      t := ((current_date + d)::timestamp + time '07:00' + make_interval(mins => slot * 30)) at time zone 'Asia/Beirut';
      res := pg_temp.as(who, format('select staff_book(%L, %L, %L, %L, %L, null)::text', pg_temp.club(), k, t, t + interval '1 hour', 'zz walk-in ' || i));
      insert into cons_log values (i, 'book', who, case when res like 'ERR%' then res else 'booked' end);
      continue;
    end if;
    select x.id into b from bookings x where x.club_id = pg_temp.club() order by random() limit 1;
    select * into m from booking_money(b);
    if r < 0.50 then   -- a payment: part or all of what is owed (sometimes more, which must be refused)
      amt := case when m.outstanding_cents > 0 and random() < 0.9 then 1 + floor(random() * m.outstanding_cents)::bigint else m.outstanding_cents + 100 end;
      res := pg_temp.as(who, format('select entry_id::text from record_reception_payment(%L, %s, %L, gen_random_uuid())', b, amt, case when random() < 0.7 then 'cash' else 'card' end));
      insert into cons_log values (i, 'pay', who, case when res like 'ERR%' then res else 'recorded' end);
    elsif r < 0.60 then   -- a void of the person's own recent payment
      select l.* into e from club_ledger l where l.club_id = pg_temp.club() and l.kind = 'payment' and l.recorded_by = pg_temp.u(who)
        and not exists (select 1 from club_ledger v where v.voids_id = l.id) order by random() limit 1;
      if found then res := pg_temp.as(who, format('select void_reception_payment(%s, %L, gen_random_uuid())::text', e.id, 'wrong amount'));
                    insert into cons_log values (i, 'void', who, case when res like 'ERR%' then res else 'recorded' end); end if;
    elsif r < 0.66 then   -- the owner waives part of what is owed
      res := pg_temp.as(1, format('select owner_money_entry(%L, ''waiver'', %s, null, %L, gen_random_uuid())::text', b, greatest(1, floor(m.outstanding_cents * random())::bigint), 'goodwill'));
      insert into cons_log values (i, 'waive', 1, case when res like 'ERR%' then res else 'recorded' end);
    elsif r < 0.71 then   -- the owner adjusts (+/-)
      res := pg_temp.as(1, format('select owner_money_entry(%L, ''adjustment'', %s, null, %L, gen_random_uuid())::text', b, (case when random() < 0.5 then -1 else 1 end) * (1 + floor(random() * 500))::bigint, 'correction'));
      insert into cons_log values (i, 'adjust', 1, case when res like 'ERR%' then res else 'recorded' end);
    elsif r < 0.78 then   -- the owner hands back what is due (or tries more)
      amt := case when m.refund_due_cents > 0 and random() < 0.85 then 1 + floor(random() * m.refund_due_cents)::bigint else m.refund_due_cents + 50 end;
      res := pg_temp.as(1, format('select owner_money_entry(%L, ''refund'', %s, ''cash'', %L, gen_random_uuid())::text', b, amt, 'handed back'));
      insert into cons_log values (i, 'refund', 1, case when res like 'ERR%' then res else 'recorded' end);
    elsif r < 0.84 then   -- a move to a dearer or cheaper time (the price-change hook, as the move function would call it)
      perform record_price_change(b, 20, case when random() < 0.5 then 32.5 else 15 end);
      insert into cons_log values (i, 'reprice', 0, 'recorded');
    elsif r < 0.90 then   -- a cancellation: by the club (owed back) or by the player
      res := pg_temp.as(who, format('select club_cancel_booking(%L, %L)::text', b, random() < 0.5));
      insert into cons_log values (i, 'cancel', who, case when res like 'ERR%' then res else 'done' end);
    elsif r < 0.94 then   -- a no-show (only for a booking that has started: set its time back, test data)
      begin
        update bookings set status = 'no_show' where id = b and status = 'confirmed';
        insert into cons_log values (i, 'no_show', 0, 'done');
      exception when others then insert into cons_log values (i, 'no_show', 0, 'ERR ' || sqlerrm); end;
    else   -- the drawer: close (exact, or short with a note) and reopen
      select id into ses from cash_sessions where club_id = pg_temp.club() and opened_by = pg_temp.u(who) and closed_at is null;
      if found then
        amt := (select float_cents from cash_sessions where id = ses) + coalesce((select sum(amount_cents) from club_ledger where session_id = ses and method = 'cash' and kind in ('payment', 'void')), 0)
               - case when random() < 0.3 then 500 else 0 end;   -- counted: exact, or 5 dollars short (a note is then required)
        res := pg_temp.as(who, format('select close_cash_session(%L, %s, %L)::text', ses, greatest(amt, 0), 'short: counted twice'));
        insert into cons_log values (i, 'close', who, case when res like 'ERR%' then res else 'done' end);
      end if;
      res := pg_temp.as(who, format('select open_cash_session(%L, 0)::text', pg_temp.club()));
      insert into cons_log values (i, 'open', who, case when res like 'ERR%' then res else 'done' end);
    end if;
    if i % 50 = 0 then perform pg_temp.check_all(i); end if;
  end loop;
end $$;
-- the ledger refuses a change and a deletion, whoever asks (append-only)
do $$ begin
  begin update club_ledger set amount_cents = amount_cents + 1 where id = (select min(id) from club_ledger where club_id = pg_temp.club()); insert into cons_fail values (601, 'C5', 'an update was allowed');
  exception when others then if sqlerrm <> 'ledger_append_only' then insert into cons_fail values (601, 'C5', sqlerrm); end if; end;
  begin delete from club_ledger where id = (select min(id) from club_ledger where club_id = pg_temp.club()); insert into cons_fail values (601, 'C5', 'a delete was allowed');
  exception when others then if sqlerrm <> 'ledger_append_only' then insert into cons_fail values (601, 'C5', sqlerrm); end if; end;
end $$;
select pg_temp.check_all(600);
-- the summary: how much happened, and every check that failed
select 'operations ' || (select count(*) from cons_log) || ' (tried/done: ' || string_agg(op || ' ' || n || '/' || ok, ', ' order by op) || ')' from
  (select op, count(*) n, count(*) filter (where result not like 'ERR%') ok from cons_log group by op) x;
select 'refusals: ' || coalesce(string_agg(r || ' ' || n, ', ' order by n desc), 'none') from (select substr(result, 5) r, count(*) n from cons_log where result like 'ERR%' group by 1) x;
select 'ledger rows ' || count(*) || ', kinds ' || string_agg(distinct kind, ',') || ', drawers closed ' || (select count(*) from cash_sessions where club_id = pg_temp.club() and closed_at is not null)
  from club_ledger where club_id = pg_temp.club();
select 'FAIL ' || step || ' ' || chk || ' ' || detail from cons_fail order by step, chk;
select case when exists (select 1 from cons_fail) then 'CONSERVATION: FAIL' else 'CONSERVATION: PASS (C1-C7 after every 50 of 600 operations)' end;
