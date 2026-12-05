-- Booking notices health (0115): READ ONLY. Fails (STOP) when any notice could not be written in the last 24 hours.
-- staging-db action notices_health. Shows where, which kind and the SQLSTATE only (no personal data).
select 'H1 notice failures in the last 24 hours',
  coalesce((select string_agg(source || '/' || coalesce(kind, '-') || '/' || sqlstate || ' x' || n, '; ')
              from (select source, kind, sqlstate, count(*) n from notice_failures where at > now() - interval '24 hours' group by 1, 2, 3) x), 'none'),
  case when not exists (select 1 from notice_failures where at > now() - interval '24 hours') then 'OK' else 'STOP' end
union all
select 'H2 notice failures in the last 90 days (information)',
  (select count(*)::text from notice_failures), 'OK';
