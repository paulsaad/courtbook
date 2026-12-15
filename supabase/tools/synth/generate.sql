-- Deterministic synthetic MatchSlot data (campaign WS5). Run ONLY through generate.sh, which refuses anything but a
-- local scratch database. Same preset + seed + base date → the same rows (ids, names, times, states); `checksum.sql`
-- proves it.
--
-- Everything goes in through the real schema with its triggers ON (slot validation, blocks, age checks, chat guards,
-- confirmation ledger, notices), and the money through the real functions (reserve_quoted, start_payment_attempt,
-- record_attempt_result), so the result obeys the same rules as production data: the read-only finance check
-- (supabase/tools/finance_check.sql) must find nothing in it.
--
-- psql variables (generate.sh sets them from the preset):
--   :clubs :courts :players :staff_per_club :coaches :days :occupancy (0-100) :fee_clubs (every Nth club takes fees
--   online) :paid (paid bookings per fee club) :games :messages :seed :base (a date, 'YYYY-MM-DD')
-- Names are fictional and marked: clubs "Synth Club 0001", players "Synth Player 00001", phones +961 79 9xxxxx (a range
-- this generator owns), emails none. Ids are derived from md5('synth:<kind>:<n>'): stable, and recognisably synthetic
-- (they all start with the generator's prefix below).
\set ON_ERROR_STOP 1

select setseed(:seed / 1000000000.0);
create or replace function pg_temp.sid(kind text, n int) returns uuid language sql immutable as $$
  select ('5ee' || substr(md5('synth:' || kind || ':' || n), 4, 5) || '-' || substr(md5('synth:' || kind || ':' || n), 9, 4) || '-4' ||
          substr(md5('synth:' || kind || ':' || n), 14, 3) || '-8' || substr(md5('synth:' || kind || ':' || n), 18, 3) || '-' ||
          substr(md5('synth:' || kind || ':' || n), 21, 12))::uuid $$;
-- a pseudo-random integer in [0, m) for (seed, kind, n): no dependence on row order or on random()
select set_config('synth.seed', :'seed', false);
create or replace function pg_temp.h(kind text, n int, m int) returns int language sql stable as $$
  select (abs(('x' || substr(md5('h:' || current_setting('synth.seed') || ':' || kind || ':' || n), 1, 8))::bit(32)::int) % m) $$;
create temp table synth_params as select :'base'::date as base;
select set_config('synth.paid', :'paid', false), set_config('synth.players', :'players', false);

-- ------------------------------------------------------------------ people
insert into auth.users (id, phone)
select pg_temp.sid('player', n), '+9617999' || lpad(n::text, 4, '0') from generate_series(1, :players) n
union all select pg_temp.sid('staff', n), '+9617998' || lpad(n::text, 4, '0') from generate_series(1, :clubs * :staff_per_club) n
union all select pg_temp.sid('coach', n), '+9617997' || lpad(n::text, 4, '0') from generate_series(1, :coaches) n
union all select pg_temp.sid('admin', 1), '+96179960001';
update profiles p set name = 'Synth ' || case when p.id = pg_temp.sid('admin', 1) then 'Admin' else 'Person' end,
       rules_accepted_at = (select base from synth_params) - 30, age_confirmed_at = (select base from synth_params) - 30, age_confirmed_via = 'web'
 where p.id in (select pg_temp.sid('player', n) from generate_series(1, :players) n
                union all select pg_temp.sid('staff', n) from generate_series(1, :clubs * :staff_per_club) n
                union all select pg_temp.sid('coach', n) from generate_series(1, :coaches) n union all select pg_temp.sid('admin', 1));
update profiles set name = 'Synth Player ' || lpad(n::text, 5, '0'), sports = array[(array['padel', 'tennis', 'squash', 'football'])[1 + pg_temp.h('psport', n, 4)]]::sport[]
  from generate_series(1, :players) n where id = pg_temp.sid('player', n);
update profiles set name = 'Synth Staff ' || lpad(n::text, 4, '0') from generate_series(1, :clubs * :staff_per_club) n where id = pg_temp.sid('staff', n);
update profiles set name = 'Synth Coach ' || lpad(n::text, 4, '0') from generate_series(1, :coaches) n where id = pg_temp.sid('coach', n);
update profiles set roles = '{player,admin}' where id = pg_temp.sid('admin', 1);
insert into player_levels (profile_id, sport, level)
select pg_temp.sid('player', n), s.code, 1 + pg_temp.h('lvl' || s.code, n, 7)
  from generate_series(1, :players) n cross join (values ('padel'::sport), ('tennis'::sport)) s(code)
on conflict do nothing;

-- ------------------------------------------------------------------ clubs, courts, prices, hours, staff, coaches
insert into clubs (id, name, slug, timezone, slot_minutes, open_time, close_time, min_booking_minutes, max_booking_minutes, booking_window_days,
                   cancel_cutoff_hours, payment_mode, service_fee_usd, hold_minutes, max_upcoming_bookings, town_id, active, is_demo, description)
select pg_temp.sid('club', n), 'Synth Club ' || lpad(n::text, 4, '0'), 'synth-club-' || n, 'Asia/Beirut',
       case when pg_temp.h('slot', n, 4) = 0 then 60 else 30 end,
       (array['07:00', '08:00', '09:00', '06:30'])[1 + pg_temp.h('open', n, 4)]::time,
       (array['22:00', '23:00', '23:30', '21:00'])[1 + pg_temp.h('close', n, 4)]::time,
       60, case when pg_temp.h('max', n, 3) = 0 then 120 else 180 end, greatest(:days, 7),
       (array[3, 6, 12, 24])[1 + pg_temp.h('cut', n, 4)],
       case when :fee_clubs > 0 and n % :fee_clubs = 0 then 'fee_online' else 'at_desk' end,
       case when :fee_clubs > 0 and n % :fee_clubs = 0 then 1.00 else 0 end, 10, 20,
       (select t.id from towns t order by t.name_en, t.id offset pg_temp.h('town', n, (select count(*)::int from towns)) limit 1),
       true, :fee_clubs > 0 and n % :fee_clubs = 0, 'Synthetic test club (generated).'
  from generate_series(1, :clubs) n;
insert into courts (id, club_id, name, sport, sort, active)
select pg_temp.sid('court', (c - 1) * :courts + k), pg_temp.sid('club', c), 'Court ' || k,
       (array['padel', 'padel', 'tennis', 'padel', 'squash', 'tennis', 'football', 'padel'])[1 + (k - 1) % 8]::sport, k, true
  from generate_series(1, :clubs) c, generate_series(1, :courts) k;
insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label)
select pg_temp.sid('club', c), null::uuid, 127, '00:00'::time, '17:00'::time, 15 + 5 * pg_temp.h('pday', c, 4), 'day' from generate_series(1, :clubs) c
union all
select pg_temp.sid('club', c), null::uuid, 127, '17:00'::time, '23:59'::time, 25 + 5 * pg_temp.h('peve', c, 4), 'evening' from generate_series(1, :clubs) c;
insert into club_staff (club_id, profile_id, role)
-- 0.9.0 (club roles, 0136: owner, manager, receptionist): the first of each club is a manager, the rest receptionists;
-- before 0.9.0 (manager, staff) as before. Same people and order either way, so the data stays deterministic.
select pg_temp.sid('club', 1 + (n - 1) / :staff_per_club), pg_temp.sid('staff', n), case when (n - 1) % :staff_per_club = 0 then 'manager'
         when to_regclass('public.club_access_log') is not null then 'receptionist' else 'staff' end
  from generate_series(1, :clubs * :staff_per_club) n;
insert into coaches (profile_id, sports, price_usd, bio, active)
select pg_temp.sid('coach', n), array[(array['padel', 'tennis', 'squash'])[1 + pg_temp.h('csport', n, 3)]]::sport[], 20 + 5 * pg_temp.h('cprice', n, 5),
       'Synthetic coach (generated).', true from generate_series(1, :coaches) n;

-- ------------------------------------------------------------------ desk bookings, player bookings and blocks
-- Candidate starts on each court's grid, three hours apart (so two candidates never overlap); each is used with
-- probability :occupancy, for 60 minutes or 60 + one slot (always on the club's grid).
create temp table synth_cands as
select c.id club, k.id court, k.sport, d, g,
       ((s.base + d)::timestamp + c.open_time + make_interval(mins => g * 180 + c.slot_minutes * pg_temp.h('off', d * 1000 + g, 2))) at time zone c.timezone as st,
       case when pg_temp.h('len', hashtext(k.id::text) + d * 31 + g, 2) = 0 then 60 else 60 + c.slot_minutes end as mins,
       pg_temp.h('occ', hashtext(k.id::text) + d * 97 + g, 100) as roll, hashtext(k.id::text) + d * 97 + g as key
  from clubs c join courts k on k.club_id = c.id, synth_params s,
       generate_series(0, :days - 1) d, generate_series(0, 5) g
 where c.slug like 'synth-club-%'
   and ((s.base + d)::timestamp + c.open_time + make_interval(mins => g * 180 + 60 + 2 * c.slot_minutes)) <= (s.base + d)::timestamp + c.close_time;
-- a few blocks (maintenance) on the candidates not used for bookings
insert into blocks (club_id, court_id, start_at, end_at, reason, created_by)
select club, court, st, st + interval '60 minutes', 'maintenance', pg_temp.sid('admin', 1)
  from synth_cands where roll >= :occupancy and pg_temp.h('blk', key, 25) = 0 and st > now();
-- desk walk-ins (guests), confirmed; some cancelled
insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, guest_phone, created_by, price_usd, fee_usd, cancelled_at)
select club, court, st, st + make_interval(mins => mins), case when pg_temp.h('cx', key, 12) = 0 then 'cancelled' else 'confirmed' end::booking_status,
       'staff', 'Synth Guest ' || lpad((abs(key) % 100000)::text, 5, '0'), null,
       (select profile_id from club_staff cs where cs.club_id = club order by profile_id limit 1), 20, 0,
       case when pg_temp.h('cx', key, 12) = 0 then now() end
  from synth_cands where roll < :occupancy and pg_temp.h('who', key, 3) = 0 and st > now()
on conflict do nothing;
-- player bookings at the desk-paying clubs (app source), confirmed
insert into bookings (club_id, court_id, start_at, end_at, status, source, player_id, created_by, price_usd, fee_usd)
select x.club, x.court, x.st, x.st + make_interval(mins => x.mins), 'confirmed', 'app', p, p, 20, 0
  from synth_cands x join clubs c on c.id = x.club,
       lateral (select pg_temp.sid('player', 1 + pg_temp.h('pl', x.key, :players)) p) pp
 where x.roll < :occupancy and pg_temp.h('who', x.key, 3) <> 0 and x.st > now() and c.payment_mode = 'at_desk'
on conflict do nothing;   -- candidates never overlap, and desk and player bookings take different candidates

-- ------------------------------------------------------------------ money: fee-online clubs, through the real functions
-- :paid holds per fee club: reserve_quoted as the player, start_payment_attempt, the simulated provider's success recorded by
-- record_attempt_result; one in five is released before paying (expired payment, nothing taken). Fee clubs are demo
-- clubs, as the rules require for simulated money (a real club takes fees online only with a real provider, 0105):
-- the simulated provider collects nothing (collected = false).
do $$
declare r record; v_b uuid; v_p uuid; v_a uuid; v_q jsonb; i int := 0;
begin
  for r in select x.*, pg_temp.sid('player', 1 + pg_temp.h('fpl', x.key, (select count(*)::int from profiles where name like 'Synth Player %'))) p
             from synth_cands x join clubs c on c.id = x.club
            where c.payment_mode = 'fee_online' and x.d >= 1 and x.st > now()
              and not exists (select 1 from bookings b where b.court_id = x.court and b.status in ('confirmed', 'pending') and b.period && tstzrange(x.st, x.st + make_interval(mins => x.mins)))
            order by x.club, x.key loop
    exit when i >= (select count(*) from clubs where payment_mode = 'fee_online' and slug like 'synth-club-%') * current_setting('synth.paid')::int;
    begin
      perform set_config('request.jwt.claim.sub', r.p::text, true);
      if exists (select 1 from bookings where player_id = r.p and status = 'pending') then continue; end if;
      -- 9 Dec (WS9): the accepted-price path (booking_quote → reserve_quoted), as every supported client books, so the
      -- generator works with the legacy door closed; reserve_quoted runs the same reviewed core as hold_slot did
      v_q := reserve_quoted(r.court, r.st, r.st + make_interval(mins => r.mins), md5('synth:hold:' || r.key)::uuid,
                            booking_quote(r.court, r.st, r.st + make_interval(mins => r.mins)));
      if v_q->>'result' <> 'held' then continue; end if;
      v_b := (v_q->>'booking_id')::uuid; v_p := (v_q->>'payment_id')::uuid;
      if v_p is null then continue; end if;
      if pg_temp.h('rel', r.key, 5) = 0 then perform release_hold(v_b); i := i + 1; continue; end if;
      select attempt_id into v_a from start_payment_attempt(v_p, md5('synth:pay:' || r.key)::uuid);
      perform set_config('request.jwt.claim.sub', '', true);
      perform record_attempt_result(v_a, 'succeeded', 'SIM-' || substr(md5('synth:ref:' || r.key), 1, 12), 1.00, 'USD');
      i := i + 1;
    exception when others then
      perform set_config('request.jwt.claim.sub', '', true);   -- a refused hold (limits, window): skipped, as a player would be
    end;
  end loop;
end $$;

-- ------------------------------------------------------------------ games and their chats (notifications follow from triggers)
create temp table synth_games as
select row_number() over (order by b.start_at, c.slug, k.sort)::int n, b.id booking, b.club_id club, b.player_id organiser, b.start_at, b.end_at, k.sport
  from bookings b join courts k on k.id = b.court_id join clubs c on c.id = b.club_id
 where c.slug like 'synth-club-%' and b.status = 'confirmed' and b.player_id is not null and k.sport in ('padel', 'tennis')
   and not exists (select 1 from matches m where m.booking_id = b.id)
 order by b.start_at, c.slug, k.sort limit :games;
insert into matches (id, club_id, sport, organizer_id, start_at, end_at, level, players_needed, status, booking_id, note, join_mode)
select pg_temp.sid('game', n), club, sport, organiser, start_at, end_at, null, case when sport = 'padel' then 3 else 1 end, 'open', booking,
       'Synthetic game (generated).', case when n % 4 = 0 then 'approval' else 'open' end
  from synth_games;
insert into match_players (match_id, profile_id, status)
select pg_temp.sid('game', g.n), pg_temp.sid('player', 1 + pg_temp.h('mp', g.n * 10 + j, current_setting('synth.players')::int)),
       case when g.n % 4 = 0 and j = 2 then 'pending' else 'accepted' end
  from synth_games g, generate_series(1, 2) j
 where pg_temp.sid('player', 1 + pg_temp.h('mp', g.n * 10 + j, current_setting('synth.players')::int)) <> g.organiser
on conflict do nothing;
insert into match_messages (match_id, profile_id, body)
select pg_temp.sid('game', g.n), who, 'Synthetic message ' || m || ' (generated).'
  from (select n, row_number() over (order by n) rk from synth_games) gg join synth_games g using (n),
       generate_series(1, greatest(1, :messages / greatest(1, :games))) m,
       lateral (select coalesce((select mp.profile_id from match_players mp where mp.match_id = pg_temp.sid('game', g.n) and mp.status = 'accepted'
                                 order by mp.profile_id offset (m % 2) limit 1), g.organiser) who) w
 order by g.n, m;
