-- WS4/WS5 (overnight 16 Dec): an INDEPENDENT check of a database left by a sustained round (a snapshot of it), written
-- apart from the simulator's own invariants and reading the raw tables, not the functions under test (except the owner's
-- report, which is what is being compared). Club: :club (default Cedars). One line per check: name|violations.
\set ON_ERROR_STOP 1
\if :{?club} \else \set club '''c9000000-0000-4000-8000-0000000c0001''' \endif
select 'V1 live bookings overlapping on one court|' || count(*) from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id
  and a.status in ('confirmed','pending') and b.status in ('confirmed','pending') and tstzrange(a.start_at, a.end_at) && tstzrange(b.start_at, b.end_at) where a.club_id = :club;
select 'V2 voids that are not the exact negative of one payment on the same booking|' || count(*) from club_ledger v
  where v.club_id = :club and v.kind = 'void' and not exists (select 1 from club_ledger p where p.id = v.voids_id and p.kind = 'payment' and p.booking_id = v.booking_id and p.amount_cents = -v.amount_cents);
select 'V2b payments voided more than once|' || count(*) from (select voids_id from club_ledger where club_id = :club and kind = 'void' group by 1 having count(*) > 1) x;
select 'V3 closed drawers whose expected is not float + net cash (raw)|' || count(*) from cash_sessions s
  where s.club_id = :club and s.closed_at is not null and s.expected_cents <> s.float_cents + coalesce((select sum(case when kind = 'refund' then -amount_cents else amount_cents end)
     from club_ledger l where l.session_id = s.id and l.method = 'cash' and l.kind in ('payment','void','refund')), 0);
select 'V4 entries recorded in a drawer after it closed|' || count(*) from club_ledger l join cash_sessions s on s.id = l.session_id where l.club_id = :club and s.closed_at is not null and l.recorded_at > s.closed_at;
select 'V5 entries recorded by someone who is not staff of the club|' || count(*) from club_ledger l where l.club_id = :club
  and not exists (select 1 from club_staff s where s.club_id = l.club_id and s.profile_id = l.recorded_by)
  and l.recorded_by <> 'c9000000-0000-4000-8000-00000000a0c4';   -- the roles profile's churned receptionist (removed and re-added)
select 'V6 waivers or adjustments not by the owner|' || count(*) from club_ledger l where l.club_id = :club and l.kind in ('waiver','adjustment')
  and not exists (select 1 from club_staff s where s.club_id = l.club_id and s.profile_id = l.recorded_by and s.role = 'owner');
select 'V7 request ids used by more than one ledger row|' || count(*) from (select request_id from club_ledger where club_id = :club and request_id is not null and kind <> 'void' group by 1 having count(*) > 1) x;
select 'V8 walk-in requests mapped to more than one booking, or a booking to more than one request|' || ((select count(*) from (select request_id from staff_book_requests where club_id = :club group by 1 having count(*) > 1) a)
  + (select count(*) from (select booking_id from staff_book_requests where club_id = :club and booking_id is not null group by 1 having count(*) > 1) b));
select 'V9 reservation tokens on more than one booking|' || count(*) from (select client_token from bookings where club_id = :club and client_token is not null group by 1 having count(*) > 1) x;
select 'V10 status and cancellation time disagree|' || count(*) from bookings where club_id = :club and ((status = 'cancelled') <> (cancelled_at is not null));
select 'V11 amounts or currency out of rule (payment <= 0, void >= 0, not USD)|' || count(*) from club_ledger where club_id = :club and ((kind = 'payment' and amount_cents <= 0) or (kind = 'void' and amount_cents >= 0) or currency <> 'USD');
-- V12 the owner's report, day by day, against the raw ledger (Beirut days), over every day the ledger has
create temp table raw as select (recorded_at at time zone 'Asia/Beirut')::date d,
  coalesce(sum(amount_cents) filter (where kind in ('payment','void')), 0) rec, coalesce(sum(amount_cents) filter (where kind = 'refund'), 0) ref,
  coalesce(sum(amount_cents) filter (where kind = 'waiver'), 0) wai, coalesce(sum(amount_cents) filter (where kind = 'adjustment'), 0) adj
  from club_ledger where club_id = :club group by 1;
select greatest(min(d), (now() at time zone 'Asia/Beirut')::date - 92) lo, max(d) hi from raw \gset
create temp table rep (day date, cash_received_cents bigint, card_received_cents bigint, refunds_at_club_cents bigint, waived_cents bigint, adjustments_cents bigint);
grant insert on rep to authenticated;
select set_config('request.jwt.claim.sub', 'c9000000-0000-4000-8000-00000000a001', false);
set role authenticated;
insert into rep select day, cash_received_cents, card_received_cents, refunds_at_club_cents, waived_cents, adjustments_cents from club_period_report(:club, :'lo', :'hi');
reset role;
select 'V12 report days that differ from the raw ledger (received, refunds, waivers, adjustments; a day missing on either side counts)|' || count(*)
  from (select * from raw where d >= (now() at time zone 'Asia/Beirut')::date - 92) r full join rep p on p.day = r.d
  where (coalesce(p.cash_received_cents, 0) + coalesce(p.card_received_cents, 0), coalesce(p.refunds_at_club_cents, 0), coalesce(p.waived_cents, 0), coalesce(p.adjustments_cents, 0))
        is distinct from (coalesce(r.rec, 0), coalesce(r.ref, 0), coalesce(r.wai, 0), coalesce(r.adj, 0));
select 'V12b days checked|' || count(*) from raw where d >= (now() at time zone 'Asia/Beirut')::date - 92;
select 'V13 ledger rows|' || count(*) from club_ledger where club_id = :club;
-- V4d (16 Dec, L-6): the entries V4 counts, with how long after closed_at each was recorded. close_cash_session sets
-- closed_at = now() (its transaction's start); a payment that held the drawer FOR SHARE commits first and is counted.
select 'V4d entry ' || l.id || ' recorded ' || round(extract(epoch from l.recorded_at - s.closed_at)::numeric, 3) || ' s after closed_at; counted in expected: '
       || (s.expected_cents = s.float_cents + (select coalesce(sum(case when kind = 'refund' then -amount_cents else amount_cents end), 0) from club_ledger
            where session_id = s.id and method = 'cash' and kind in ('payment', 'void', 'refund')))
  from club_ledger l join cash_sessions s on s.id = l.session_id where l.club_id = :club and s.closed_at is not null and l.recorded_at > s.closed_at;
