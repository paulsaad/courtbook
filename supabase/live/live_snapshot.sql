-- Live data snapshot — READ ONLY (SELECT only). Counts and md5 digests of the rows the rollout must not change, for a
-- before/after comparison (run "check" before the first step and after the last). Prints item|value. No personal data:
-- ids only inside digests, never names, emails or phone numbers. Valid from 0077 on (account deletions from 0079).
-- Based on data_snapshot.sql (staging-step1-checks), without its staging-only row.
select 'bookings', count(*) || ' rows · ' || coalesce(md5(string_agg(concat_ws(',', id, status, court_id, club_id, player_id, start_at, end_at,
  price_usd, fee_usd, source, cancelled_at, guest_name, hold_expires_at), ';' order by id)), '-') from bookings
union all select 'bookings by status', coalesce(string_agg(s || '=' || n, ' ' order by s), '-')
  from (select status::text s, count(*) n from bookings group by status) x
union all select 'upcoming bookings (not cancelled)', count(*)::text from bookings where status <> 'cancelled' and start_at > now()
union all select 'payments', count(*) || ' rows · ' || coalesce(md5(string_agg(concat_ws(',', id, booking_id, status, amount_usd, fee_usd,
  provider, provider_ref, collected, note), ';' order by id)), '-') from payments
union all select 'payments by status', coalesce(string_agg(s || '=' || n, ' ' order by s), '-')
  from (select status::text s, count(*) n from payments group by status) x
union all select 'profiles', count(*) || ' rows · ' || coalesce(md5(string_agg(id::text, ';' order by id)), '-') from profiles
union all select 'auth users', count(*) || ' rows · ' || coalesce(md5(string_agg(id::text, ';' order by id)), '-') from auth.users
union all select 'clubs and courts', (select count(*) from clubs) || ' clubs (' || (select count(*) from clubs where is_demo) || ' demo, '
  || (select count(*) from clubs where active and not is_demo) || ' published real), ' || (select count(*) from courts) || ' courts · '
  || md5((select string_agg(concat_ws(',', id, active, payment_mode, service_fee_usd), ';' order by id) from clubs)
      || (select coalesce(string_agg(concat_ws(',', id, active), ';' order by id), '') from courts))
union all select 'calendar blocks', count(*) || ' rows · ' || coalesce(md5(string_agg(concat_ws(',', id, court_id, period), ';' order by id)), '-') from blocks
union all select 'account_deletions', case when to_regclass('public.account_deletions') is null then 'none (before 0079)'
  else (xpath('/row/n/text()', query_to_xml('select count(*) || '' rows'' as n from account_deletions', false, false, '')))[1]::text end;
