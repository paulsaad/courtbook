-- M2 (0086), the deletion retry worker check. READ ONLY. No account ids, no emails.
--
-- The caller must say what it expects; the check fails (psql exits non-zero) when the database disagrees:
--   -v expect=active    the schedule is meant to be running. FAILS on: 0086 not applied; no heartbeat; a heartbeat
--                       older than max_minutes (default 35: two missed 15-minute runs plus margin); a heartbeat in the
--                       future; the app's deletion gate closed; any deletion needing attention.
--   -v expect=disabled  the schedule is intentionally off. FAILS if the worker ran within the last max_minutes
--                       (something is still invoking it). Run it at least max_minutes after switching the schedule off.
--                       A stale or missing heartbeat, a closed gate and waiting deletions are expected and pass.
--   anything else, or nothing: FAILS. There is no "just report" mode, so a green run always means something.
-- Optional: -v max_minutes=N (16..180).
-- A green 'active' run proves the worker ran recently. It does NOT prove the schedule will keep running (a timed
-- "Enable for 1 Hour" passes too); see docs/release/staging-g2-deletion-worker.md for the permanence checks.
\pset footer off
\if :{?expect}
\else
  \set expect ''
\endif
\if :{?max_minutes}
\else
  \set max_minutes 35
\endif
select set_config('m86.expect', :'expect', false) as expect, set_config('m86.max_minutes', :'max_minutes', false) as max_minutes;
select to_regclass('public.deletion_worker') is not null as has_0086 \gset
\if :has_0086
  select last_run_at, round(extract(epoch from now() - last_run_at) / 60) as minutes_ago,
         deletion_processing_active() as app_deletion_open, last_counts
    from deletion_worker;
  select 'no heartbeat recorded yet' as worker where not exists (select 1 from deletion_worker where last_run_at is not null);
  select status, count(*) as records, count(*) filter (where last_error is not null) as with_error,
         min(coalesce(closing_at, requested_at)) as oldest
    from account_deletions where status not in ('done', 'cancelled') group by status order by status;
  select count(*) as needing_attention from deletions_needing_attention();
\else
  select '0086 is not applied here' as status;
\endif

do $$
declare
  e text := current_setting('m86.expect');
  mx_text text := current_setting('m86.max_minutes');
  mx int;
  has_0086 boolean := to_regclass('public.deletion_worker') is not null;
  last_run timestamptz;
  age_min numeric;
  gate boolean;
  attention int;
begin
  if e not in ('active', 'disabled') then
    raise exception 'WORKER CHECK FAIL: say what you expect: -v expect=active or -v expect=disabled (got "%")', e;
  end if;
  if mx_text !~ '^[0-9]{1,3}$' or mx_text::int not between 16 and 180 then
    raise exception 'WORKER CHECK FAIL: max_minutes must be a whole number from 16 to 180 (got "%")', mx_text;
  end if;
  mx := mx_text::int;

  if not has_0086 then
    if e = 'active' then raise exception 'WORKER CHECK FAIL (expected active): 0086 is not applied, so there is no worker'; end if;
    raise notice 'WORKER CHECK PASS (expected disabled): 0086 is not applied, so there is no worker';
    return;
  end if;

  execute 'select last_run_at from deletion_worker' into last_run;
  execute 'select deletion_processing_active()' into gate;
  execute 'select count(*) from deletions_needing_attention()' into attention;
  age_min := round(extract(epoch from now() - last_run) / 60, 1);

  if e = 'active' then
    if last_run is null then
      raise exception 'WORKER CHECK FAIL (expected active): no heartbeat has ever been recorded';
    elsif last_run > now() + interval '2 minutes' then
      raise exception 'WORKER CHECK FAIL (expected active): the heartbeat is in the future (% min); check the clocks', -age_min;
    elsif age_min > mx then
      raise exception 'WORKER CHECK FAIL (expected active): last run % min ago, more than % min; the schedule is not running', age_min, mx;
    elsif not gate then
      raise exception 'WORKER CHECK FAIL (expected active): the heartbeat is % min old but the app deletion gate is closed', age_min;
    elsif attention > 0 then
      raise exception 'WORKER CHECK FAIL (expected active): the worker runs (last % min ago) but % deletion(s) need attention', age_min, attention;
    end if;
    raise notice 'WORKER CHECK PASS (expected active): last run % min ago (limit % min), gate open, nothing needs attention', age_min, mx;
  else
    if last_run is not null and age_min <= mx then
      raise exception 'WORKER CHECK FAIL (expected disabled): the worker ran % min ago (within % min); something is still invoking it, or it was switched off less than % min ago', age_min, mx, mx;
    end if;
    raise notice 'WORKER CHECK PASS (expected disabled): %; gate %; % deletion(s) waiting for attention',
      case when last_run is null then 'no heartbeat ever' else 'last run ' || age_min || ' min ago' end,
      case when gate then 'open' else 'closed' end, attention;
  end if;
end $$;
