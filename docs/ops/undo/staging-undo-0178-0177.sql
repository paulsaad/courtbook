-- EMERGENCY UNDO of 0178 and 0177 on STAGING (Main, 30 Dec). For Paul, with a GO: Supabase -> project courtbook STAGING ->
-- SQL Editor -> paste all -> Run. One transaction: everything or nothing. It refuses any database but staging, any state where
-- something after 0178 is applied, and a new sport that is switched on or used (then: switch it off instead). No player data
-- is changed. Before it: put the staging website back to the version before the 12 sports. Expected answer: one row, "undone".
begin;
set local lock_timeout = '5s';
do $$ begin
  if to_regclass('staging_meta.applied') is null then raise exception 'this is not the staging database: nothing done'; end if;
  if (select max(name collate "C") from staging_meta.applied) not in ('0177_sport_capabilities.sql', '0178_s19_internal_helper_grants.sql') then
    raise exception 'the last applied file is %, not 0177 or 0178: nothing done', (select max(name collate "C") from staging_meta.applied); end if;
end $$;
-- 0178 changed no structure: nothing to undo there.
-- Undo 0177 (sport capabilities), one transaction (psql -1). Refused, changing nothing, once one of the four new sports is
-- switched on or used anywhere: switch it off instead (history stays). The eight existing sports are as before 0177.
do $$
declare four constant text[] := array['personal_training', 'skiing', 'swimming', 'yoga']; used text;
begin
  select string_agg(w, ', ') into used from (
    select 'switched on: ' || code w from sports where code = any(four) and active
    union all select 'courts' where exists (select 1 from courts where sport = any(four))
    union all select 'games' where exists (select 1 from matches where sport = any(four))
    union all select 'levels' where exists (select 1 from player_levels where sport = any(four))
    union all select 'players' where exists (select 1 from profiles where sports::text[] && four)
    union all select 'coaches' where exists (select 1 from coaches where sports::text[] && four)
    union all select 'offerings' where exists (select 1 from coach_offerings where sport = any(four))
    union all select 'lessons' where exists (select 1 from lessons where sport = any(four))
    union all select 'lesson requests' where exists (select 1 from lesson_requests where sport = any(four))
    union all select 'club applications' where exists (select 1 from club_applications where sports::text[] && four)) q;
  if used is not null then raise exception '0177 undo refused: a new sport is in use (%)', used; end if;
  if exists (select 1 from sports where code <> all(four) and (facility is distinct from 'court' or not has_lessons or not has_games or not has_levels)) then
    raise exception '0177 undo refused: an admin has changed what an existing sport allows; put it back first';
  end if;
end $$;
drop trigger if exists sport_capability_courts on courts;
drop trigger if exists sport_capability_matches on matches;
drop trigger if exists sport_capability_coaches on coaches;
drop trigger if exists sport_capability_offerings on coach_offerings;
drop trigger if exists sport_capability_lessons on lessons;
drop trigger if exists sport_capability_lesson_requests on lesson_requests;
drop trigger if exists sport_capability_levels on player_levels;
drop trigger if exists sport_capability_club_apps on club_applications;
drop function if exists admin_sport_usage();
drop function if exists sport_capability_guard();
drop function if exists sport_capable(text, text);
delete from sports where code in ('personal_training', 'skiing', 'swimming', 'yoga');
alter table sports drop constraint if exists sports_games_need_facility, drop constraint if exists sports_facility_known, drop constraint if exists sports_icon_format;
alter table sports drop column if exists facility, drop column if exists has_lessons, drop column if exists has_games, drop column if exists has_levels, drop column if exists icon;
delete from staging_meta.applied where name in ('0177_sport_capabilities.sql', '0178_s19_internal_helper_grants.sql');
commit;
select 'undone: staging is at ' || max(name collate "C") as result from staging_meta.applied;
