#!/usr/bin/env bash
# WS25 (9 Dec): the free-pilot configuration matrix (docs/payments/PAYMENT-MODES-9DEC.md FP1-FP14), every mode on one
# database at once: a real club at the desk, a demo club simulated then fee_online, a real club fee_online with fee 0.
# On a scratch copy of courtbook_test. LOCAL ONLY. Nothing real: the provider is the simulated one, or a session
# setting naming a provider for the refusal checks only.
#   PSQL="sudo -u postgres psql" bash supabase/tests/payments/free_pilot_matrix.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
SRC=courtbook_test; DB=courtbook_free_pilot
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB template $SRC" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
q() { $PSQL -X -q -At -d $DB -v ON_ERROR_STOP=1 -c "$1" 2>&1 | grep -vE '^(CONTEXT|PL/pgSQL|SQL statement)' | sed 's/^.*ERROR:  /ERR /'; }
status=0; n=0
expect() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; status=1; fi; }

ADMIN=33333333-3333-3333-3333-333333333333
$PSQL -X -q -d $DB -v ON_ERROR_STOP=1 >/dev/null <<'SQL' || { echo "fixtures failed"; exit 2; }
update app_settings set value = 'allowed' where key = 'legacy_booking';     -- the door state is set per check below
update clubs set active = true, max_upcoming_bookings = 20, booking_window_days = 30 where slug in ('batroun', 'other', 'closed');
update courts set active = true where club_id = (select id from clubs where slug = 'closed');
-- the third club has no price rule of its own: the 'other' club's club-wide rules, copied
insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label, sort)
select (select id from clubs where slug = 'closed'), null, weekday_mask, start_time, end_time, price_usd, label, sort
  from price_rules where club_id = (select id from clubs where slug = 'other') and court_id is null;
update clubs set payment_mode = 'simulated', service_fee_usd = 1 where slug = 'batroun';
update clubs set payment_mode = 'at_desk' where slug in ('other', 'closed');
create schema zz;
insert into auth.users (id, phone) select ('fb000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, '+96173' || lpad(g::text, 6, '0')
  from generate_series(1, 8) g on conflict do nothing;
update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app', name = coalesce(name, 'FP')
 where id::text like 'fb000000-%';
create function zz.as_user(p uuid, sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', p::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute sql into r;
  execute 'reset role';
  return r;
exception when others then
  execute 'reset role';
  return jsonb_build_object('error', sqlerrm);
end $$;
create function zz.court(slug text, n text) returns uuid language sql as $$
  insert into courts (club_id, name, sport, sort) select id, 'zz-fp-' || n, 'padel', 900 from clubs where clubs.slug = court.slug returning id $$;
create function zz.at(days int, hh text) returns timestamptz language sql as $$
  select ((current_date + days)::timestamp + hh::time) at time zone 'Asia/Beirut' $$;
create function zz.quote(p uuid, c uuid, days int) returns jsonb language sql as $$
  select zz.as_user(p, format('select booking_quote(%L, %L, %L)', c, zz.at(days, '10:00'), zz.at(days, '11:00'))) $$;
create function zz.reserve(p uuid, c uuid, days int, quote jsonb) returns jsonb language sql as $$
  select zz.as_user(p, format('select reserve_quoted(%L, %L, %L, gen_random_uuid(), %L::jsonb)', c, zz.at(days, '10:00'), zz.at(days, '11:00'), quote)) $$;
SQL
P() { echo "fb000000-0000-4000-8000-$(printf %012d "$1")"; }
CR=$(q "select zz.court('other', 'desk')"); CS=$(q "select zz.court('batroun', 'sim')"); CZ=$(q "select zz.court('closed', 'fee0')")

# FP1-FP2 real club at the desk
Q1=$(q "select zz.quote('$(P 1)', '$CR', 3)")
expect "FP1 real club at the desk: fee 0, online 0, at club = price, mode at_desk" \
  "$(q "select (q->>'payment_mode') || '|' || ((q->>'platform_fee')::numeric = 0) || '|' || ((q->>'online_amount')::numeric = 0) || '|' || ((q->>'at_club_amount')::numeric = (q->>'court_price')::numeric) from (select '$Q1'::jsonb q) x")" "at_desk|true|true|true"
R1=$(q "select zz.reserve('$(P 1)', '$CR', 3, '$Q1')")
B1=$(q "select '$R1'::jsonb->>'booking_id'")
expect "FP2 ... reserved with that quote: booked, confirmed, no payment row, no attempt" \
  "$(q "select ('$R1'::jsonb->>'result') || '|' || (select status from bookings where id = '$B1') || '|' || (select count(*) from payments where booking_id = '$B1') || '|' || (select count(*) from payment_attempts a join payments p on p.id = a.payment_id where p.booking_id = '$B1')")" "booked|confirmed|0|0"

# FP3 demo club simulated
Q3=$(q "select zz.quote('$(P 2)', '$CS', 3)"); R3=$(q "select zz.reserve('$(P 2)', '$CS', 3, '$Q3')")
expect "FP3 demo club simulated: held, one pending payment for price + fee" \
  "$(q "select ('$R3'::jsonb->>'result') || '|' || p.status || '|' || (p.total_usd = ('$Q3'::jsonb->>'court_price')::numeric + ('$Q3'::jsonb->>'platform_fee')::numeric) from payments p where p.booking_id = ('$R3'::jsonb->>'booking_id')::uuid")" "held|pending|true"

# FP4-FP6: fee_online. The door must be closed for a real club; the demo club takes a simulated fee.
q "update app_settings set value = 'refused' where key = 'legacy_booking'" >/dev/null
q "update clubs set payment_mode = 'fee_online', service_fee_usd = 0 where slug = 'closed'" >/dev/null
q "update clubs set payment_mode = 'fee_online', service_fee_usd = 2 where slug = 'batroun'" >/dev/null
Q4=$(q "select zz.quote('$(P 3)', '$CZ', 4)")
expect "FP4a real club fee_online with fee 0 and the SIMULATED provider: refused (a real club online needs a real provider, even at fee 0)" \
  "$(q "select zz.reserve('$(P 3)', '$CZ', 4, '$Q4')->>'error'")" "payments_not_configured"
# with a provider configured for the deployment (a session setting here; at fee 0 no provider is ever called)
withp() { q "select set_config('app.payment_provider', 'whish', false); $1" | tail -1; }
R4=$(withp "select zz.reserve('$(P 3)', '$CZ', 4, '$Q4')")
B4=$(q "select '$R4'::jsonb->>'booking_id'")
expect "FP4 ... with a provider configured: quote fee 0; booked, confirmed, no payment row, nothing sent to a provider" \
  "$(q "select (('$Q4'::jsonb->>'platform_fee')::numeric = 0) || '|' || ('$R4'::jsonb->>'result') || '|' || (select status from bookings where id = '$B4') || '|' || (select count(*) from payments where booking_id = '$B4')")" "true|booked|confirmed|0"
# player 4: an online attempt left unresolved at the demo club (rule P's case)
Q5=$(q "select zz.quote('$(P 4)', '$CS', 5)"); R5=$(q "select zz.reserve('$(P 4)', '$CS', 5, '$Q5')")
PAY5=$(q "select id from payments where booking_id = ('$R5'::jsonb->>'booking_id')::uuid")
AT5=$(q "select (zz.as_user('$(P 4)', format('select to_jsonb(x) from start_payment_attempt(%L, gen_random_uuid()) x', '$PAY5')))->>'attempt_id'")
expect "FP5 setup: the attempt is unresolved (player state not clear)" "$(q "select (zz.as_user('$(P 4)', 'select my_payment_state(null)'))->>'state' <> 'clear'")" "t"
Q5b=$(q "select zz.quote('$(P 4)', '$CZ', 6)")
expect "FP5 ... that player can still book the fee-0 club (rule P applies only to a fee > 0)" "$(withp "select zz.reserve('$(P 4)', '$CZ', 6, '$Q5b')->>'result'")" "booked"
CS2=$(q "select zz.court('batroun', 'sim2')"); Q6=$(q "select zz.quote('$(P 4)', '$CS2', 6)")
expect "FP6 ... but not another fee hold: other_payment_unresolved" "$(q "select zz.reserve('$(P 4)', '$CS2', 6, '$Q6')->>'error'")" "other_payment_unresolved"

# FP7-FP9, FP12: who may set a mode, and the refusals
as_admin() { q "select zz.as_user('$ADMIN', \$\$select to_jsonb(set_club_payment_mode((select id from clubs where slug = '$1'), '$2'))\$\$)->>'error'"; }
expect "FP7 real club: simulated refused" "$(as_admin other simulated)" "simulated_demo_only"
expect "FP8 real club: fee_online refused while the provider is simulated" "$(as_admin other fee_online)" "payments_not_configured"
q "update app_settings set value = 'allowed' where key = 'legacy_booking'" >/dev/null
expect "FP9 real club: fee_online refused while the legacy door is open, even with a provider named" \
  "$(q "select zz.as_user('$ADMIN', \$\$select set_config('app.payment_provider', 'whish', true); select to_jsonb(set_club_payment_mode((select id from clubs where slug = 'other'), 'fee_online'))\$\$)->>'error'" | tail -1)" "legacy_booking_open"
q "update app_settings set value = 'refused' where key = 'legacy_booking'" >/dev/null
STAFF=$(q "select s.profile_id from club_staff s join clubs c on c.id = s.club_id where c.slug = 'other' limit 1")
expect "FP12 staff and players cannot change a mode" \
  "$(q "select zz.as_user('$STAFF', \$\$select to_jsonb(set_club_payment_mode((select id from clubs where slug = 'other'), 'at_desk'))\$\$)->>'error'")|$(q "select zz.as_user('$(P 1)', \$\$select to_jsonb(set_club_payment_mode((select id from clubs where slug = 'other'), 'at_desk'))\$\$)->>'error'")" "forbidden|forbidden"

# FP10-FP11: a quote taken before the club's mode changes; the switch expires that club's holds only
CR2=$(q "select zz.court('other', 'desk2')"); Q10=$(q "select zz.quote('$(P 5)', '$CS2', 7)")
pending_other=$(q "select count(*) from bookings where status = 'pending' and club_id <> (select id from clubs where slug = 'batroun')")
pending_b=$(q "select count(*) from bookings where status = 'pending' and club_id = (select id from clubs where slug = 'batroun')")
released=$(q "select zz.as_user('$ADMIN', \$\$select to_jsonb(set_club_payment_mode((select id from clubs where slug = 'batroun'), 'at_desk'))\$\$)")
R10=$(q "select zz.reserve('$(P 5)', '$CS2', 7, '$Q10')")
expect "FP10 a quote taken before the switch: price_changed with the new quote (at_desk), nothing recorded" \
  "$(q "select ('$R10'::jsonb->>'result') || '|' || ('$R10'::jsonb->'quote'->>'payment_mode') || '|' || (select count(*) from bookings where player_id = '$(P 5)')")" "price_changed|at_desk|0"
expect "FP11 the switch expired that club's pending holds ($pending_b) and no other club's ($pending_other)" \
  "$released|$(q "select count(*) from bookings where status = 'pending' and club_id = (select id from clubs where slug = 'batroun')")|$(q "select count(*) from bookings where status = 'pending' and club_id <> (select id from clubs where slug = 'batroun')")" \
  "$pending_b|0|$pending_other"

# FP14 every quote adds up, in every mode used above
expect "FP14 every quote: total = court price + fee, online + at club = total" \
  "$(q "select count(*) from (values ('$Q1'::jsonb), ('$Q3'::jsonb), ('$Q4'::jsonb), ('$Q5'::jsonb), ('$Q5b'::jsonb), ('$Q6'::jsonb), ('$Q10'::jsonb)) v(q)
        where (q->>'total')::numeric <> (q->>'court_price')::numeric + (q->>'platform_fee')::numeric
           or (q->>'online_amount')::numeric + (q->>'at_club_amount')::numeric <> (q->>'total')::numeric")" "0"
# FP13 the independent finance check over everything above
fc=$(printf '%s\n' "begin read only;" "\\i supabase/tools/finance_check.sql" "rollback;" | $PSQL -X -q -At -F'|' -d $DB 2>&1 | grep -vE '^(BEGIN|ROLLBACK|SET)$')
expect "FP13 independent finance check after the matrix: no error row (warnings: $(echo "$fc" | awk -F'|' '$2 == "warning"' | wc -l))" \
  "$(echo "$fc" | awk -F'|' '$2 == "error" || /ERROR/' | wc -l | tr -d ' ')" "0"

echo; [ $status = 0 ] && echo "PASSED $n of $n" || echo "FAILED"
exit $status
