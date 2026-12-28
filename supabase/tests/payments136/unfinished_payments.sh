#!/usr/bin/env bash
# DRAFT my_unfinished_payments (Main, 28 Dec): every booking money may still reach, for its owner only. LOCAL ONLY.
# One pending hold per player at most (index one_pending_hold_per_player), so the hold without an attempt is the other player's.
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh && PSQL="sudo -u postgres psql" bash supabase/tests/payments136/unfinished_payments.sh
set -u; cd "$(dirname "$0")/../../.."; PSQL=${PSQL:-psql}; T=courtbook_unf
$PSQL -X -q -c "drop database if exists $T" -c "create database $T template courtbook_test" || exit 2
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f supabase/drafts/136-unfinished-payments/my_unfinished_payments.sql || { echo "draft did not apply"; exit 2; }
out=$($PSQL -X -At -d $T -v ON_ERROR_STOP=1 2>&1 <<'SQL'
\set QUIET on
set client_min_messages = warning;
create temp table ids as select gen_random_uuid() a, gen_random_uuid() b, gen_random_uuid() c;
grant select on ids to public;
insert into auth.users (id, email) select a, 'a@unf.test' from ids union all select b, 'b@unf.test' from ids union all select c, 'c@unf.test' from ids;
create temp table made (tag text, booking uuid, payment uuid);
grant select on made to public;
do $$
declare club uuid := (select id from clubs where slug = 'batroun'); court uuid; i int := 0; r record; bk uuid; pay uuid;
begin
  set local session_replication_role = replica;   -- rows are placed directly: only the listing is under test
  select id into court from courts where club_id = club limit 1;
  for r in select * from (values ('held_attempt','pending','pending','open'), ('expired_open','expired','expired','open'),
      ('expired_unknown','expired','expired','unknown'), ('expired_failed','expired','expired','failed'), ('paid','confirmed','paid','ok'), ('others','pending','pending',null)) v(tag, bs, ps, att) loop
    i := i + 1; bk := gen_random_uuid(); pay := gen_random_uuid();
    insert into bookings (id, club_id, court_id, player_id, start_at, end_at, status, hold_expires_at, price_usd, source)
      values (bk, club, court, (select case when r.tag = 'others' then b else a end from ids), now() + make_interval(days => 40 + i), now() + make_interval(days => 40 + i, hours => 1), r.bs::booking_status, now() - interval '1 hour', 20, 'app');
    insert into payments (id, booking_id, club_id, profile_id, status, amount_usd, fee_usd, total_usd, provider) values (pay, bk, club, (select case when r.tag = 'others' then b else a end from ids), r.ps::payment_status, 0, 1, 1, 'whish');
    if r.att is not null then
      insert into payment_attempts (payment_id, club_id, attempt_no, request_key, provider, status, amount_usd, currency, end_reason, outcome, provider_ref, provider_final_at)
        values (pay, club, 1, gen_random_uuid(), 'whish', case r.att when 'open' then 'open' when 'unknown' then 'expired' when 'failed' then 'failed' else 'succeeded' end, 1, 'USD',
          case r.att when 'unknown' then 'unknown_timeout' when 'failed' then 'provider_failed' end, case when r.att = 'ok' then 'confirmed' end, case when r.att = 'ok' then 'R' end, case when r.att in ('failed', 'ok') then now() end);
    end if;
    insert into made values (r.tag, bk, pay);
  end loop;
end $$;
create function pg_temp.seen(p uuid) returns text language plpgsql as $$ declare s text; begin
  perform set_config('request.jwt.claim.sub', p::text, true);
  select string_agg(m.tag || '=' || u.state, ' ' order by m.tag) into s from my_unfinished_payments() u join made m on m.booking = u.booking_id and m.payment = u.payment_id; return coalesce(s, 'none'); end $$;
select 'A ' || pg_temp.seen(a) from ids; select 'B ' || pg_temp.seen(b) from ids; select 'C ' || pg_temp.seen(c) from ids;
select 'ANON ' || has_function_privilege('anon', 'my_unfinished_payments()', 'execute')::text;
SQL
)
pass=0; fail=0; ok() { if [ "$2" = "$3" ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $2"; fail=$((fail+1)); fi; }
g() { echo "$out" | grep "^$1 " | cut -d' ' -f2-; }
ok "every held booking, and every ended one whose attempt has no final answer; not the settled ones" "$(g A)" "expired_open=unsettled expired_unknown=unsettled held_attempt=held"
ok "another player sees only their own" "$(g B)" "others=held"
ok "a player with nothing: an empty list" "$(g C)" "none"
ok "not callable signed out" "$(g ANON)" "false"
[ $fail = 0 ] || echo "$out" | head -5
$PSQL -X -q -c "drop database if exists $T"
echo "unfinished payments: $pass passed, $fail failed"; [ $fail = 0 ]
