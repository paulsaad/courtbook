-- ALL 12 SPORTS ON, PRODUCTION only. Its own GO (docs/ops/SPORTS-ACTIVATION.md). One transaction; safe to run again.
-- Production starts with 7 of the 12 on: table tennis is off there too, and has no Arabic name yet. So five are switched on.
-- Supabase -> LIVE project -> SQL Editor -> paste -> Run. Expected: 12 rows, all "on".
begin;
do $$ begin
  if to_regclass('staging_meta.applied') is not null then raise exception 'this is staging, which the closed-test app shares: nothing done'; end if;
  if to_regclass('release_meta.applied') is null or not exists (select 1 from release_meta.applied where name like '0178\_%') then raise exception 'production is not at 0178: nothing done'; end if;
  if (select count(*) from sports s join (values
        ('personal_training', null, true, false, false), ('yoga', null, true, false, false), ('skiing', null, true, false, true),
        ('swimming', 'lane', true, false, true), ('table_tennis', 'court', true, true, true)) w(code, facility, lessons, games, levels)
      on s.code::text = w.code and s.facility is not distinct from w.facility and s.has_lessons = w.lessons and s.has_games = w.games and s.has_levels = w.levels) <> 5 then
    raise exception 'the rules of the five sports are not the approved ones: nothing done'; end if;
  update sports set name_ar = 'كرة الطاولة' where code::text = 'table_tennis' and coalesce(trim(name_ar), '') = '';
  update sports set active = true where code::text in ('table_tennis', 'personal_training', 'yoga', 'skiing', 'swimming') and not active;
  if (select count(*) from sports where active and code::text <> 'other' and coalesce(trim(name_ar), '') <> '') <> 12 then
    raise exception 'not exactly 12 sports with both names: nothing done'; end if;
end $$;
commit;
select name_en, name_ar, case when active then 'on' else 'off' end as state, coalesce(facility, 'no court') as booked_as,
       has_lessons as lessons, has_games as games, has_levels as levels from sports where code::text <> 'other' order by sort_order, name_en;
