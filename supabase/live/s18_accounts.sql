-- Stage s18 (0175), who it touches: READ ONLY (Main, 29 Dec; prepared, never run). How many accounts lose access the moment
-- the gate is on, and whether any is in the reversible 24 hours. Account ids as 8 characters; no name, address or phone
-- (the log is public). Reports only: every row ends in OK; STOP only when a request is overdue or a record can't be read.
with d as (select distinct on (subject_id) subject_id, status, requested_at, requested_via, closing_at, held_reason, attempts from account_deletions where status <> 'cancelled' order by subject_id, requested_at desc),
     live as (select d.*, exists (select 1 from auth.users u where u.id = d.subject_id) as has_signin from d)
select 'accounts on this database, all', (select count(*)::text from profiles), 'OK'
union all select 'no longer able to use the app once the gate is on', (select count(*)::text from live), 'OK'
union all select '… of these, still with a sign-in (the others were deleted already: nothing changes for them)', (select count(*)::text from live where has_signin), 'OK'
union all select 'in the reversible 24 hours now (requested): each to be named to Paul before 0175',
  (select count(*) || coalesce(': ' || string_agg(left(subject_id::text, 8) || ' by ' || requested_via || ', ' || greatest(0, round(24 - extract(epoch from now() - requested_at) / 3600))::text || ' h left', '; '), '') from live where status = 'requested'), 'OK'
union all select 'being closed now (closing, closed, data_removed)', (select count(*)::text from live where status in ('closing', 'closed', 'data_removed')), 'OK'
union all select 'held for a review (held)', (select count(*)::text from live where status = 'held'), 'OK'
union all select 'requests older than 24 h still not processed', (select count(*)::text from live where status = 'requested' and requested_at < now() - interval '25 hours'),
  case when exists (select 1 from live where status = 'requested' and requested_at < now() - interval '25 hours') then 'STOP' else 'OK' end
union all select 'requests made in the last 30 days: app / website', (select count(*) filter (where requested_via = 'app') || ' / ' || count(*) filter (where requested_via = 'web') from account_deletions where requested_at > now() - interval '30 days'), 'OK'
union all select '… taken back with Keep my account', (select count(*)::text from account_deletions where status = 'cancelled' and cancelled_at > now() - interval '30 days'), 'OK'
union all select 'could make a 24-hour request: active accounts with an Apple Hide My Email address (website only; no app offers it)',
  (select count(*)::text from auth.users u where lower(split_part(u.email, '@', 2)) in ('privaterelay.appleid.com', 'private.icloud.com') and not exists (select 1 from live l where l.subject_id = u.id)), 'OK'
union all select '… of these, signed in within the last 14 days', (select count(*)::text from auth.users u where lower(split_part(u.email, '@', 2)) in ('privaterelay.appleid.com', 'private.icloud.com') and u.last_sign_in_at > now() - interval '14 days' and not exists (select 1 from live l where l.subject_id = u.id)), 'OK'
union all select 'automatic deletion ran in the last hour', coalesce((select to_char(max(last_run_at) at time zone 'Asia/Beirut', 'DD Mon HH24:MI') from deletion_worker), 'never'), 'OK';
