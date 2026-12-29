-- 0177 — stage s19 (Main, 29 Dec; Paul: the 12 sports as proposed, right after Release B): activities with their own
-- capabilities, managed by admins, enforced here. From the reviewed draft dev/126 (27 Dec). The four new sports arrive
-- INACTIVE and are switched on by an admin only once the website and the apps in use support them.
-- Undo: supabase/rollback/0177_down.sql. No BEGIN or COMMIT of its own (applied with psql -1).
--
--   sports.facility    — what a club books for it: 'court' | 'lane' | 'pitch' | 'table' (the word the screens use);
--                        null = not bookable at clubs (no courts, no club application listing it)  [Aux's contract]
--   sports.has_lessons — coaches may offer it and give lessons in it (at a club with approval, or at another place)
--   sports.has_games   — players may post games (matchmaking) for it
--   sports.has_levels  — players state a level for it (beginner–advanced)
--   sports.icon        — the app's pictogram key chosen by the admin (null: the sport's own drawing or the plain mark)
-- Each is independent. The eight existing sports keep everything they have today ('court', all on). What is checked
-- here, on every path (direct writes and every function), never only in the screens:
--   * a new court, or a court changed to this sport, needs a facility (sport_no_courts)
--   * a new game, or a game changed to this sport, needs has_games (sport_no_games)
--   * a coach adding this sport, a new offering, a new lesson or a new lesson request needs has_lessons
--     (sport_no_lessons)
--   * a club application listing it needs a facility (club_app_sport); existing applications are not re-judged
--   * a new player level, or one changed to this sport, needs has_levels (sport_no_levels)
-- A capability switched OFF later blocks only NEW courts, games, offerings, lessons and requests; what exists stays
-- readable and usable (the same rule as deactivation, 0100): bookings, lessons, payments, games and profiles are never
-- touched by a catalogue change. The checks read the sports row FOR SHARE, so an admin change and a new row are
-- serialised: an admin switch-off that commits first is seen by the new row; one that comes later waits for it.
-- The four new activities are added INACTIVE (nothing changes for anyone until an admin activates them):
--   personal_training, yoga: lessons, no levels;  skiing: lessons with levels;  swimming: lanes and lessons with levels,
--   no games (configurable). The eight existing sports: 'court', lessons, games and levels, as today.

alter table sports add column if not exists facility    text default 'court';
alter table sports add column if not exists has_lessons boolean not null default true;
alter table sports add column if not exists has_games   boolean not null default true;
alter table sports add column if not exists has_levels  boolean not null default true;
alter table sports add column if not exists icon text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'sports_facility_known') then
    alter table sports add constraint sports_facility_known check (facility is null or facility in ('court', 'lane', 'pitch', 'table'));
  end if;
  -- games are posted at a club (post_match: club_required), so an activity with games is one booked at clubs (Aux's
  -- app rule, 27 Dec night; the website follows). Existing rows all have facility 'court', so this holds when added.
  if not exists (select 1 from pg_constraint where conname = 'sports_games_need_facility') then
    alter table sports add constraint sports_games_need_facility check (not has_games or facility is not null);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sports_icon_format') then
    alter table sports add constraint sports_icon_format check (icon is null or icon ~ '^[a-z][a-z0-9_]{0,31}$');
  end if;
end $$;

-- the one rule, read under a share lock (serialised with an admin's change of that row)
create or replace function sport_capable(p_sport text, p_cap text) returns boolean
language plpgsql security definer set search_path = public as $$
declare s sports%rowtype;
begin
  select * into s from sports where code = p_sport for share;
  if not found then raise exception 'unknown_sport'; end if;
  if not s.active then raise exception 'sport_inactive'; end if;
  return case p_cap when 'courts' then s.facility is not null when 'lessons' then s.has_lessons when 'games' then s.has_games
                    when 'levels' then s.has_levels end;
end $$;
revoke all on function sport_capable(text, text) from public, anon, authenticated;

create or replace function sport_capability_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_new text[]; v_old text[]; c text;
begin
  if tg_table_name = 'coaches' then
    v_new := coalesce(new.sports::text[], '{}');
    v_old := case when tg_op = 'UPDATE' then coalesce(old.sports::text[], '{}') else '{}' end;
    foreach c in array v_new loop
      if (c = any(v_old)) is not true and not sport_capable(c, 'lessons') then raise exception 'sport_no_lessons'; end if;
    end loop;
    return new;
  end if;
  if tg_table_name = 'club_applications' then
    v_new := coalesce(new.sports, '{}');
    v_old := case when tg_op = 'UPDATE' then coalesce(old.sports, '{}') else '{}' end;
    foreach c in array v_new loop
      if (c = any(v_old)) is not true then
        if not exists (select 1 from sports where code = c) then raise exception 'club_app_sport'; end if;
        if not sport_capable(c, 'courts') then raise exception 'club_app_sport'; end if;
      end if;
    end loop;
    return new;
  end if;
  if tg_op = 'INSERT' or new.sport is distinct from old.sport then
    if tg_table_name = 'courts' and not sport_capable(new.sport, 'courts') then raise exception 'sport_no_courts'; end if;
    if tg_table_name = 'matches' and not sport_capable(new.sport, 'games') then raise exception 'sport_no_games'; end if;
    if tg_table_name in ('coach_offerings', 'lessons', 'lesson_requests') and not sport_capable(new.sport::text, 'lessons') then
      raise exception 'sport_no_lessons';
    end if;
    if tg_table_name = 'player_levels' and not sport_capable(new.sport, 'levels') then raise exception 'sport_no_levels'; end if;
  end if;
  return new;
end $$;
revoke all on function sport_capability_guard() from public, anon, authenticated;

drop trigger if exists sport_capability_courts on courts;
create trigger sport_capability_courts before insert or update of sport on courts for each row execute function sport_capability_guard();
drop trigger if exists sport_capability_matches on matches;
create trigger sport_capability_matches before insert or update of sport on matches for each row execute function sport_capability_guard();
drop trigger if exists sport_capability_coaches on coaches;
create trigger sport_capability_coaches before insert or update of sports on coaches for each row execute function sport_capability_guard();
drop trigger if exists sport_capability_offerings on coach_offerings;
create trigger sport_capability_offerings before insert or update of sport on coach_offerings for each row execute function sport_capability_guard();
drop trigger if exists sport_capability_lessons on lessons;
create trigger sport_capability_lessons before insert or update of sport on lessons for each row execute function sport_capability_guard();
drop trigger if exists sport_capability_lesson_requests on lesson_requests;
create trigger sport_capability_lesson_requests before insert or update of sport on lesson_requests for each row execute function sport_capability_guard();
drop trigger if exists sport_capability_levels on player_levels;
create trigger sport_capability_levels before insert or update of sport on player_levels for each row execute function sport_capability_guard();
drop trigger if exists sport_capability_club_apps on club_applications;
create trigger sport_capability_club_apps before insert or update of sports on club_applications for each row execute function sport_capability_guard();

-- the admin dashboard: how much each activity is used (counts only; no names, no ids), for admins only
create or replace function admin_sport_usage() returns table (code text, players bigint, coaches bigint, courts bigint,
  games bigint, offerings bigint, lessons bigint, bookings bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return query
  select s.code::text,
    (select count(*) from profiles p where s.code = any(p.sports)),
    (select count(*) from coaches c where s.code = any(c.sports)),
    (select count(*) from courts k where k.sport = s.code),
    (select count(*) from matches m where m.sport = s.code),
    (select count(*) from coach_offerings o where o.sport = s.code),
    (select count(*) from lessons l where l.sport = s.code),
    (select count(*) from bookings b join courts k on k.id = b.court_id where k.sport = s.code)
  from sports s order by s.sort_order, s.code;
end $$;
revoke all on function admin_sport_usage() from public, anon;
grant execute on function admin_sport_usage() to authenticated;   -- refuses anyone but an admin

-- the four activities: inactive until an admin activates them
insert into sports (code, name_en, name_ar, sort_order, active, aliases, facility, has_lessons, has_games, has_levels, icon) values
  ('personal_training', 'Personal training', 'التدريب الشخصي', 90, false, '{"fitness","gym"}', null,   true, false, false, 'personal_training'),
  ('skiing',            'Skiing',            'التزلج',          91, false, '{"ski"}',           null,   true, false, true,  'skiing'),
  ('swimming',          'Swimming',          'السباحة',         92, false, '{"swim","pool"}',   'lane', true, false, true,  'swimming'),
  ('yoga',              'Yoga',              'اليوغا',          93, false, '{}',                null,   true, false, false, 'yoga')
on conflict (code) do nothing;
