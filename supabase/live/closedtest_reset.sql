-- MatchSlot 0.9.0 closed test (WS10): weekly reset of the demo clubs on STAGING (at most once a week, announced to
-- testers). PREPARED, NEVER RUN: each run needs Paul's GO. Touches only the ct-* demo clubs:
--   * upcoming bookings there are cancelled by the club (cause 'club': nobody owes anything; slots free again);
--   * date closures and blocks from today on are removed; the weekly hours, rules and prices go back to the seed;
--   * hidden demo clubs are published again.
-- Past bookings, reports, accounts and testers' roles are kept (they are the test's record). Refuses unless staging.
--   psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -f supabase/live/closedtest_reset.sql
\set ON_ERROR_STOP on
begin;
do $$ begin
  if to_regclass('staging_meta.applied') is null then raise exception 'REFUSED: no staging marker: this is not staging'; end if;
  if not exists (select 1 from staging_meta.applied where name = '0153_s9_internal_helper_grants.sql') then raise exception 'REFUSED: stage s9 is not applied here'; end if;
end $$;
create temporary table ct on commit drop as select c.id, c.slug, (select s.profile_id from club_staff s where s.club_id = c.id and s.role = 'owner' limit 1) owner_id,
  case c.slug when 'ct-padel-tripoli' then 20 when 'ct-tennis-batroun' then 15 else 12 end::numeric price
  from clubs c where c.slug in ('ct-padel-tripoli', 'ct-tennis-batroun', 'ct-squash-byblos');
update bookings set status = 'cancelled', cancelled_cause = 'club', cancelled_at = now()
 where club_id in (select id from ct) and status not in ('cancelled') and start_at > now();
delete from blocks where club_id in (select id from ct) and end_at > now();
delete from club_date_hours where club_id in (select id from ct) and on_date >= current_date;
delete from club_weekly_hours where club_id in (select id from ct);
grant select on ct to authenticated;
-- rules, prices and publication as the owner, through the app's functions
select id as c1, owner_id as o1 from ct where slug = 'ct-padel-tripoli' \gset
set local role authenticated;
select set_config('request.jwt.claim.sub', :'o1', true);
select update_club_settings(c.id, '08:00', '23:00', 30, 60, 120, 6, 10, 14, 'Test venue: bookings are not real', c.town_id, c.lat, c.lng) from clubs c join ct on ct.id = c.id;
select set_club_base_prices(ct.id, ct.price, '[]'::jsonb, true) from ct;
select club_set_published(ct.id, true, null) from ct;
reset role;
select c.slug, c.active, coalesce(club_publish_blockers(c.id), 'ready') setup, c.cancel_cutoff_hours notice,
       (select count(*) from bookings b where b.club_id = c.id and b.start_at > now() and b.status <> 'cancelled') upcoming
  from clubs c join ct on ct.id = c.id order by c.slug;
commit;
