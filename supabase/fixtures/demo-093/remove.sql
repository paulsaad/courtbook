-- demo-093 remove (19 Dec, WS7): takes the demo club off when the review period ends. ONE transaction.
--   psql -v reviewer=<id> -f remove.sql
-- Cancels the demo's upcoming bookings, games and lessons, takes the staff off, unlists the coach, hides the club.
-- Money rows and logs stay as they are (never edited). The five sign-ins are closed separately (Supabase Auth, workflow).
\set ON_ERROR_STOP 1
begin;
select set_config('demo.reviewer', :'reviewer', true) \g /dev/null
do $$
declare rv uuid := current_setting('demo.reviewer')::uuid; club uuid; coach uuid; nb int; ng int; nl int; target text;
begin
  target := coalesce(current_setting('courtbook.fixture_target', true), '');
  if not ((target = 'staging-reviewed' and coalesce(current_setting('courtbook.fixture_authorized', true), '') = 'remove the demo club on staging'
           and to_regclass('staging_meta.applied') is not null)
          or (target = 'local-disposable' and current_database() like 'demo093%')) then
    raise exception 'refusing: demo-093 is removed only in a marked local scratch database, or on staging through the reviewed workflow with Paul''s phrase';
  end if;
  select id into club from clubs where fixture_generation = 'dfx-093-demo.1-g1' and active for update;
  if club is null then raise notice 'demo-093: nothing to remove'; return; end if;
  if not exists (select 1 from club_staff where club_id = club and profile_id = rv and role = 'owner') then raise exception 'refusing: that is not the demo club''s reviewer'; end if;
  select id into coach from coaches where profile_id = rv;
  perform set_config('club090.cancel_after_arrival', 'on', true);
  update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club'
   where club_id = club and status in ('confirmed', 'pending') and start_at > now();
  get diagnostics nb = row_count;
  perform set_config('club090.cancel_after_arrival', 'off', true);
  update matches set status = 'cancelled' where club_id = club and status <> 'cancelled' and start_at > now();
  get diagnostics ng = row_count;
  update lessons set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Demo ended', rev = rev + 1, updated_at = now()
   where coach_id = coach and status <> 'cancelled' and lower(during) > now();
  get diagnostics nl = row_count;
  update coaches set active = false where id = coach;
  delete from club_staff where club_id = club;
  update clubs set active = false, unpublished_at = coalesce(unpublished_at, now()), unpublished_reason = 'demo-093 removed', fixture_retired_at = now() where id = club;
  raise notice 'demo-093 removed: club hidden, % bookings, % games, % lessons cancelled, coach unlisted', nb, ng, nl;
end $$;
commit;
