-- Exposure audit (Main, 19 Dec; closed-test blocker B5, Aux's C6). READ ONLY: run with default_transaction_read_only = on
-- (.github/scripts/run-check.sh <db> this-file all), so nothing can be written.
--
-- Question: what of a REAL person's data can an ordinary new player see on staging? The check acts as a brand-new
-- signed-in player (a random account id with no profile, no role, no club, no game, no booking), through the same
-- row-level security and public functions the app and website use, then classifies everything it could see by owner:
--   test   = an address @courtbook.test or a plus-address of MatchSlot's contact mailbox (demo-093, ct-094 fixtures);
--   other  = every other account (Paul's own accounts are in this group: the report names them by id prefix).
-- What a new player can reach about other people, by design (src: player_names, can_see_player_photo, RLS):
--   the organiser's name of any upcoming open game at a visible club; after onboarding and joining such a game, the
--   names, photos and chat of its organiser AND of every other accepted player (also my_recent_players afterwards);
--   listed coaches (name, bio, WhatsApp); visible clubs (name, address, contact phone). The games are chosen with the
--   viewer's own access; their people are read server-side, since they become readable only after joining.
--   supabase/tests/staging/exposure_audit.sh E5 proves the coverage by actually onboarding and joining as a tester.
-- The workflow log is public: this prints NO name, email, phone or text, only counts and the first 8 characters of ids.
-- Rows: item | ok | detail. "ok" false means: a real (non-test) person is reachable; Paul decides each.
do $$
declare
  me uuid := gen_random_uuid();
  v_profiles int; v_bookings int; v_clubs uuid[]; v_organizers uuid[]; v_players uuid[]; v_coaches uuid[]; v_games uuid[];
begin
  -- the role and the account id hold only inside this block's transaction; the results are kept for the query below
  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub', me::text, true);
  select count(*) into v_profiles from profiles where id <> me;
  select count(*) into v_bookings from bookings;
  select coalesce(array_agg(id), '{}') into v_clubs from clubs;
  select coalesce(array_agg(id), '{}') into v_games from matches
   where status = 'open' and start_at > now() and club_id_visible_to_me(club_id);
  select coalesce(array_agg(distinct c.id), '{}') into v_coaches from coaches_directory(null, null) d join coaches c on c.id = d.coach_id;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', true);
  -- 19 Dec (Paul: "after onboarding and joining, other participants too"): who a tester meets is read here, outside the
  -- viewer's access, because a game's accepted players become readable only AFTER joining it (match_players RLS:
  -- is_accepted_in_match). Every game the new player can see and join counts; its organiser and every accepted player
  -- are what the tester then reaches (player_names, can_see_player_photo, the game's chat, my_recent_players).
  select coalesce(array_agg(distinct organizer_id), '{}') into v_organizers from matches where id = any(v_games);
  select coalesce(array_agg(distinct profile_id), '{}') into v_players from match_players where match_id = any(v_games) and status = 'accepted';
  perform set_config('xa.profiles', v_profiles::text, false), set_config('xa.bookings', v_bookings::text, false),
          set_config('xa.clubs', v_clubs::text, false), set_config('xa.games', v_games::text, false),
          set_config('xa.organizers', v_organizers::text, false), set_config('xa.players', v_players::text, false),
          set_config('xa.coaches', v_coaches::text, false);
end $$;

with u as (
  select u.id, (coalesce(u.email, '') like '%@courtbook.test' or coalesce(u.email, '') ~ '^matchslot\.contact\+[a-z0-9-]+@gmail\.com$') as test
  from auth.users u
), real_ as (select id from u where not test),
g as (select id, club_id, organizer_id from matches where id = any(current_setting('xa.games')::uuid[])),
organizers as (select unnest(current_setting('xa.organizers')::uuid[]) as id),
players as (select unnest(current_setting('xa.players')::uuid[]) as id),
coaches_ as (select c.id, c.profile_id from coaches c where c.id = any(current_setting('xa.coaches')::uuid[])),
clubs_ as (select c.* from clubs c where c.id = any(current_setting('xa.clubs')::uuid[]))
select 'X1 other people''s profiles readable directly', current_setting('xa.profiles')::int = 0, current_setting('xa.profiles')
union all
select 'X2 other people''s bookings readable directly', current_setting('xa.bookings')::int = 0, current_setting('xa.bookings')
union all
select 'X3 clubs a new player sees (information)', true,
       format('%s: %s test fixture (demo-093/ct-094/090), %s demo flag, %s other; not fixtures: %s', count(*),
              count(*) filter (where fixture_generation is not null), count(*) filter (where fixture_generation is null and is_demo),
              count(*) filter (where fixture_generation is null and not is_demo),
              coalesce(string_agg(left(id::text, 8) || case when active then '' else ' inactive' end
                                   || case when coalesce(contact_phone, '') <> '' then ' with phone' else '' end
                                   || ' staff:' || (select count(*) from club_staff s where s.club_id = clubs_.id and s.profile_id in (select id from real_)) || ' real',
                                   ', ') filter (where fixture_generation is null), '-'))
from clubs_
union all
select 'X4 upcoming open games a new player sees that a REAL account organises (name shown)',
       count(*) = 0, format('%s games: %s', count(*), coalesce(string_agg(left(g.id::text, 8) || ' by ' || left(g.organizer_id::text, 8), ', '), '-'))
from g where g.organizer_id in (select id from real_)
union all
select 'X5 REAL accounts a new player meets by joining one of those games (names, photos after joining)',
       count(*) = 0, format('%s: %s', count(*), coalesce(string_agg(left(id::text, 8), ', '), '-'))
from (select id from organizers union select id from players) x where id in (select id from real_)
union all
select 'X6 chat messages by REAL accounts in games a new player can join (read after joining)',
       count(*) = 0, format('%s messages in %s games', count(*), count(distinct m.match_id))
from match_messages m where m.match_id in (select id from g) and m.deleted_at is null and m.profile_id in (select id from real_)
union all
select 'X7 REAL accounts with a published photo that a new player could see after joining',
       count(*) = 0, format('%s', count(*))
from player_photos p where p.profile_id in (select id from real_)
  and p.profile_id in (select id from organizers union select id from players)
union all
select 'X8 listed coaches (Find a coach) whose account is REAL (name, bio, WhatsApp shown)',
       count(*) = 0, format('%s: %s', count(*), coalesce(string_agg(left(c.id::text, 8) || ' (account ' || left(c.profile_id::text, 8)
                                                                     || case when coalesce(c2.whatsapp, '') <> '' then ', WhatsApp' else '' end || ')', ', '), '-'))
from coaches_ c join coaches c2 on c2.id = c.id where c.profile_id in (select id from real_)
union all
select 'X9 REAL accounts with a profile name (seen only through X4/X5/X8 or as a club''s customer by its staff)', true,
       format('%s of %s real accounts', count(*) filter (where coalesce(p.name, '') <> ''), count(*))
from real_ r left join profiles p on p.id = r.id
union all
-- 23 Dec (Paul: identify the exact game to clean up): each joinable game that reaches a REAL account, with its club (test
-- fixtures only reach here: X3), its start in Lebanon time, its organiser and the REAL accounts in it or in its chat.
-- Information only; X4-X6 decide. Ids as 8-character prefixes; no name, e-mail, phone or message text.
select 'X5d games that reach a REAL account (information): game, club, start (Lebanon), organiser, REAL players, REAL messages', true,
       coalesce(string_agg(d.line, '; ' order by d.start_at), '-')
from (select g.id, m.start_at,
             format('%s at %s, %s, organiser %s (%s), REAL players: %s, REAL messages: %s live / %s deleted%s',
                    left(g.id::text, 8), c.name, to_char(m.start_at at time zone 'Asia/Beirut', 'Dy DD Mon HH24:MI'),
                    left(g.organizer_id::text, 8), case when g.organizer_id in (select id from real_) then 'REAL' else 'test' end,
                    coalesce((select string_agg(left(mp.profile_id::text, 8), ', ') from match_players mp
                               where mp.match_id = g.id and mp.status = 'accepted' and mp.profile_id in (select id from real_)), 'none'),
                    (select count(*) from match_messages x where x.match_id = g.id and x.deleted_at is null and x.profile_id in (select id from real_)),
                    (select count(*) from match_messages x where x.match_id = g.id and x.deleted_at is not null and x.profile_id in (select id from real_)),
                    coalesce(' (by ' || (select string_agg(distinct left(x.profile_id::text, 8), ', ') from match_messages x
                                          where x.match_id = g.id and x.profile_id in (select id from real_)) || ')', '')) as line
        from g join matches m on m.id = g.id join clubs c on c.id = g.club_id
       where g.organizer_id in (select id from real_)
          or exists (select 1 from match_players mp where mp.match_id = g.id and mp.status = 'accepted' and mp.profile_id in (select id from real_))
          or exists (select 1 from match_messages x where x.match_id = g.id and x.profile_id in (select id from real_))) d
union all
-- 23 Dec: a deleted message keeps its author's NAME in the thread ("Message deleted" under the name: conversation_messages
-- returns profiles.name for every message), so deleting the text alone does not hide who wrote it. Information only.
-- 26 Dec (stage s15): from 0166 on, conversation_messages returns a deleted message's author to nobody but the author
-- (0167 does the same for the old list and the table, 0168 for chat notices), so X6b is 0 once 0166 is applied.
select 'X6b deleted messages by REAL accounts that still show the author''s name to a new player after joining (information)', true,
       case when position('x.deleted_at is not null and x.profile_id <> me then null else p.name'
                          in (select prosrc from pg_proc where oid = 'public.conversation_messages(uuid,bigint,bigint,integer)'::regprocedure)) > 0
            then format('0 messages: deleted messages carry no author (0166); %s deleted by REAL accounts in %s games', count(*), count(distinct m.match_id))
            else format('%s messages in %s games', count(*), count(distinct m.match_id)) end
from match_messages m where m.match_id in (select id from g) and m.deleted_at is not null and m.profile_id in (select id from real_);
