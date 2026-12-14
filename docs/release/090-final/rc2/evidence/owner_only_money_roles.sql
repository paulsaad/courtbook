-- Evidence only (rolled back): each owner-only money operation called as a receptionist, a manager and the owner of
-- the same club, on the final numbered schema. "refused" = the database refused the CALLER; anything else = let through.
\set ON_ERROR_STOP 1
begin;
create temp table r (who text, op text, res text);
grant all on r to authenticated;
insert into auth.users (id, phone) values ('ee000000-0000-4000-8000-000000000001','+96179990001'),('ee000000-0000-4000-8000-000000000002','+96179990002'),('ee000000-0000-4000-8000-000000000003','+96179990003');
insert into club_staff (club_id, profile_id, role) select id, 'ee000000-0000-4000-8000-000000000001', 'receptionist' from clubs where slug='batroun';
insert into club_staff (club_id, profile_id, role) select id, 'ee000000-0000-4000-8000-000000000002', 'manager' from clubs where slug='batroun';
insert into club_staff (club_id, profile_id, role) select id, 'ee000000-0000-4000-8000-000000000003', 'owner' from clubs where slug='batroun';
-- one real refund owed at the club, one booking to post an owner entry against
create temp table fx as select (select id from clubs where slug='batroun') club,
  (select id from bookings where club_id=(select id from clubs where slug='batroun') order by created_at desc limit 1) bk;
grant select on fx to authenticated;
-- a real refund owed at the club (as 105 in run.sh), and a drawer the receptionist opened
insert into payments (booking_id, profile_id, club_id, provider, amount_usd, fee_usd, total_usd, status, paid_at, collected)
  select bk, (select player_id from bookings where id = bk), club, 'whish', 40, 1, 41, 'refund_due', now(), true from fx;
create temp table fx2 as select (select id from payments where club_id = (select club from fx) and status = 'refund_due' and provider = 'whish' order by created_at desc limit 1) pay;
grant select on fx2 to authenticated;
select set_config('request.jwt.claim.sub', 'ee000000-0000-4000-8000-000000000001', true); set local role authenticated;
create temp table fx3 as select open_cash_session((select club from fx), 1000) sess;
reset role;
grant select on fx3 to authenticated;
create function pg_temp.call(who uuid, label text, q text) returns void language plpgsql as $f$
declare res text;
begin
  perform set_config('request.jwt.claim.sub', who::text, true); execute 'set local role authenticated';
  begin execute q into res; res := 'let through (' || coalesce(left(res, 30), 'no value') || ')';
  exception when others then res := case when sqlerrm in ('forbidden','not_authenticated') or sqlerrm like 'permission denied%' then 'refused: ' || sqlerrm else 'let through, then business refusal: ' || sqlerrm end;
  end;
  execute 'reset role';
  insert into r values (case who when 'ee000000-0000-4000-8000-000000000001' then 'receptionist' when 'ee000000-0000-4000-8000-000000000002' then 'manager' else 'owner' end, label, res);
end $f$;
do $$ declare w uuid; c uuid := (select club from fx); b uuid := (select bk from fx); begin
  foreach w in array array['ee000000-0000-4000-8000-000000000001','ee000000-0000-4000-8000-000000000002','ee000000-0000-4000-8000-000000000003']::uuid[] loop
    perform pg_temp.call(w, 'payments_summary', format('select count(*)::text from payments_summary(%L) where club_id = %L', date_trunc('month', now())::date, c));
    perform pg_temp.call(w, 'payments_list', format('select count(*)::text from payments_list(%L, %L)', c, date_trunc('month', now())::date));
    perform pg_temp.call(w, 'refunds_due (one owed)', format('select count(*)::text from refunds_due() where payment_id = %L', (select pay from fx2)));
    perform pg_temp.call(w, 'club_balances', format('select count(*)::text from club_balances() where club_id = %L', c));
    perform pg_temp.call(w, 'mark_refunded (real refund owed)', format('select coalesce(mark_refunded(%L)::text, ''done'')', (select pay from fx2)));
    perform pg_temp.call(w, 'owner_money_entry (waiver)', format('select owner_money_entry(%L, ''waiver'', 100, null, ''evidence'', gen_random_uuid(), null)::text', b));
    perform pg_temp.call(w, 'owner_close_cash_session (the receptionist''s open drawer)', format('select owner_close_cash_session(%L, 1000, ''evidence'', null, gen_random_uuid())::text', (select sess from fx3)));
  end loop; end $$;
select op, string_agg(who || ': ' || res, ' | ' order by case who when 'receptionist' then 1 when 'manager' then 2 else 3 end) from r group by op order by op;
rollback;
