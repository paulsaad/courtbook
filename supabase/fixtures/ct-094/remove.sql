-- ct-094 remove (Main, 19 Dec): takes the closed-test environment off when the test ends. ONE transaction.
--   psql -v owner=<id> -v coach1..coach6=<id> -f remove.sql
-- Cancels every upcoming booking and game at the six test clubs (testers' too: the club cancels, so they are told),
-- unlists the six coaches, takes the staff off and hides the clubs. Past records and logs stay as they are. The
-- fourteen sign-ins' sessions are ended by the workflow; the sign-ins themselves stay until Paul says otherwise.
\set ON_ERROR_STOP 1
begin;
select set_config('ct.owner', :'owner', true),
       set_config('ct.coaches', array[:'coach1', :'coach2', :'coach3', :'coach4', :'coach5', :'coach6']::text, true) \g /dev/null
do $$
declare ow uuid := current_setting('ct.owner')::uuid; coach uuid[] := current_setting('ct.coaches')::uuid[];
        clubs_ uuid[]; nb int; ng int; nc int; target text;
begin
  target := coalesce(current_setting('courtbook.fixture_target', true), '');
  if not ((target = 'staging-reviewed' and coalesce(current_setting('courtbook.fixture_authorized', true), '') = 'remove the closed-test environment on staging'
           and to_regclass('staging_meta.applied') is not null)
          or (target = 'local-disposable' and current_database() like 'ct094%')) then
    raise exception 'refusing: ct-094 is removed only in a marked local scratch database, or on staging through the reviewed workflow with Paul''s phrase';
  end if;
  select array_agg(id) into clubs_ from (select id from clubs where fixture_generation = 'dfx-094-ct.1-g1' and active for update) x;
  if clubs_ is null then raise notice 'ct-094: nothing to remove'; return; end if;
  if exists (select 1 from unnest(clubs_) x(c) where not exists (select 1 from club_staff s where s.club_id = x.c and s.profile_id = ow and s.role = 'owner')) then
    raise exception 'refusing: those are not the closed-test clubs (owner mismatch)';
  end if;
  perform set_config('club090.cancel_after_arrival', 'on', true);
  update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club'
   where club_id = any(clubs_) and status in ('confirmed', 'pending') and start_at > now();
  get diagnostics nb = row_count;
  perform set_config('club090.cancel_after_arrival', 'off', true);
  update matches set status = 'cancelled' where club_id = any(clubs_) and status <> 'cancelled' and start_at > now();
  get diagnostics ng = row_count;
  update coaches set active = false where profile_id = any(coach) and active;
  get diagnostics nc = row_count;
  delete from club_staff where club_id = any(clubs_);
  update clubs set active = false, unpublished_at = coalesce(unpublished_at, now()), unpublished_reason = 'ct-094 closed test ended',
                   fixture_retired_at = now() where id = any(clubs_);
  raise notice 'ct-094 removed: 6 clubs hidden, % bookings and % games cancelled, % coaches unlisted', nb, ng, nc;
end $$;
commit;
