-- ct-094 refresh (Main, 19 Dec). ONE transaction, safe at any time (idempotent). Weekly while testers are active: it
-- fills the next fourteen days (the clubs' booking window), so a week later the next seven are still covered.
--   psql -v owner=<id> -v desk=<id> -v player1..player6=<id> -f refresh.sql
-- For each of the next fourteen days, makes sure each closed-test club looks used without filling it up:
--   - desk walk-ins: about a quarter of the evening court-hours (18:00–22:00) and two daytime hours, made by the desk
--     account through staff_book_req. Customers are "(test)" names with numbers in Ofcom's TV-drama range
--     (+44 7700 900xxx: never allocated to a person). A slot a tester has already taken is simply skipped: the
--     database's exclusion constraint refuses the overlap and this script moves on.
--   - open games: four upcoming open games per club over the next fourteen days, posted by the test players
--     (join mode "open", so a tester can join at once). Some already have a second test player.
-- Nothing a tester made is changed. Past items stay as history.
\set ON_ERROR_STOP 1
begin;
select set_config('ct.desk', :'desk', true), set_config('ct.owner', :'owner', true),
       set_config('ct.players', array[:'player1', :'player2', :'player3', :'player4', :'player5', :'player6']::text, true) \g /dev/null
do $$
declare
  dk uuid := current_setting('ct.desk')::uuid; ow uuid := current_setting('ct.owner')::uuid;
  pl uuid[] := current_setting('ct.players')::uuid[];
  tz constant text := 'Asia/Beirut';
  d0 date := (now() at time zone tz)::date; d date; dd int;
  cl record; ct record; s timestamptz; h int; n_walk int := 0; n_skip int := 0; n_game int := 0; n_gskip int := 0; target text; m uuid; org uuid; sp sport;
  guests constant text[] := array['Walk-in Sami (test)', 'Walk-in Nadia (test)', 'Walk-in Fadi (test)', 'Walk-in Carla (test)',
                                  'Walk-in Tony (test)', 'Walk-in Dana (test)', 'Walk-in Bilal (test)', 'Walk-in Yara (test)'];
  g int;
begin
  target := coalesce(current_setting('courtbook.fixture_target', true), '');
  if not ((target = 'staging-reviewed' and coalesce(current_setting('courtbook.fixture_authorized', true), '') = 'refresh the closed-test environment on staging'
           and to_regclass('staging_meta.applied') is not null)
          or (target = 'local-disposable' and current_database() like 'ct094%')) then
    raise exception 'refusing: ct-094 refreshes only a marked local scratch database, or staging through the reviewed workflow with Paul''s phrase';
  end if;
  -- one refresh at a time: a second one waits here, then finds the days filled and adds nothing (no duplicate games)
  perform pg_advisory_xact_lock(hashtextextended('matchslot:ct-094:refresh', 0));
  if (select count(*) from clubs where fixture_generation = 'dfx-094-ct.1-g1' and active) <> 6 then raise exception 'refusing: the six closed-test clubs are not all live (run setup.sql)'; end if;
  if exists (select 1 from clubs c where c.fixture_generation = 'dfx-094-ct.1-g1'
              and not exists (select 1 from club_staff cs where cs.club_id = c.id and cs.profile_id = dk and cs.role = 'receptionist')) then
    raise exception 'refusing: the desk account is not the receptionist of every closed-test club';
  end if;
  for cl in select * from clubs where fixture_generation = 'dfx-094-ct.1-g1' and active order by slug loop
    for dd in 0..13 loop
      d := d0 + dd;
      -- walk-ins: only for a day that has none yet (so a second run the same day adds nothing)
      if not exists (select 1 from bookings b where b.club_id = cl.id and b.source = 'staff' and b.created_by = dk
                      and (b.start_at at time zone tz)::date = d) then
        for ct in select k.*, row_number() over (order by k.sort) as rn from courts k where k.club_id = cl.id and k.active order by k.sort loop
          -- evening: one hour per court, at a time that differs by court and day; daytime: the first court, 10:00 on even days
          foreach h in array array[18 + ((ct.rn::int + dd) % 4)] || case when ct.rn = 1 and dd % 2 = 0 then array[10] else array[]::int[] end loop
            s := (d + make_time(h, 0, 0)) at time zone tz;
            continue when s < now() + interval '1 hour' or (s at time zone tz)::time >= cl.close_time - interval '1 hour';
            g := 1 + (abs(hashtext(cl.slug || ct.name || d::text || h::text)) % array_length(guests, 1));
            begin
              execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', dk::text, true);
              perform staff_book_req(cl.id, ct.id, s, s + interval '60 minutes', guests[g], '+44 7700 900' || lpad((100 + g * 7 + ct.rn::int)::text, 3, '0'), gen_random_uuid());
              execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
              n_walk := n_walk + 1;
            exception when others then   -- taken by a tester (exclusion), closed, or outside the club's rules: skip it
              execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
              n_skip := n_skip + 1;
            end;
          end loop;
        end loop;
      end if;
    end loop;
    -- open games: one on each of four days spread over the next fourteen days (2, 5, 9 and 12 days ahead), for any of
    -- those days that has no test game yet at this club
    for dd in 1..4 loop
      continue when exists (select 1 from matches x where x.club_id = cl.id and x.organizer_id = any(pl) and x.status <> 'cancelled'
                  and (x.start_at at time zone tz)::date = d0 + (array[2, 5, 9, 12])[dd]);
      select k.sport into sp from courts k where k.club_id = cl.id and k.active order by k.sort offset ((dd - 1) % (select count(*) from courts where club_id = cl.id and active)) limit 1;
      -- organizer: the test player with the fewest upcoming games (post_match allows ten each), ties rotated by a hash;
      -- a fixed hash pick put 13 on one player for a 26 Dec run, and post_match's too_many_games would roll it all back
      select u.p into org from unnest(pl) with ordinality u(p, i)
        order by (select count(*) from matches x where x.organizer_id = u.p and x.status <> 'cancelled' and x.start_at > now()),
                 (u.i + abs(hashtext(cl.slug || dd::text || d0::text))) % 6
        limit 1;
      s := ((d0 + (array[2, 5, 9, 12])[dd]) + make_time(19 + (dd % 2), 0, 0)) at time zone tz;
      begin   -- a game that cannot be posted (a limit, a block between test players) is skipped, never the whole refresh
      execute 'set local role authenticated'; perform set_config('request.jwt.claim.sub', org::text, true);
      m := post_match(cl.id, sp, s, s + interval '90 minutes', 2, 6, case when sp = 'football' then 6 else 3 end,
                      case when sp = 'football' then 'Five-a-side, friendly pace (test game)' else 'Friendly game, all levels welcome (test game)' end, null, 'open');
      execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
      if dd % 2 = 1 then   -- a second test player joins every other game
        execute 'set local role authenticated';
        perform set_config('request.jwt.claim.sub', pl[1 + ((array_position(pl, org)) % 6)]::text, true);
        perform join_match(m);
        execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
      end if;
      n_game := n_game + 1;
      exception when others then
        execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true);
        n_gskip := n_gskip + 1;
      end;
    end loop;
  end loop;
  raise notice 'ct-094 refreshed (%): % desk walk-ins added, % slots skipped, % games posted, % games skipped', d0, n_walk, n_skip, n_game, n_gskip;
end $$;
commit;
