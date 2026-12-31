-- MatchSlot staging, READ ONLY (one SELECT; it changes nothing). 0.8.0 device fixtures dfx-080-c9.1, after the
-- 12 Dec device tests. Prints counts and yes/no only: no names, emails, phones, ids, messages or tokens.
-- Every row: section, check, expected, found, verdict (OK / CHECK / INFO). Any CHECK row: stop and send it to Main.
with
fa as (select id from (values ('de00000a-0000-4000-8000-0000000000da'::uuid), ('de00000b-0000-4000-8000-0000000000db'::uuid),
  ('de00000c-0000-4000-8000-0000000000dc'::uuid), ('de00000d-0000-4000-8000-0000000000dd'::uuid), ('de00000e-0000-4000-8000-0000000000de'::uuid)) v(id)),
fe as (select * from (values ('de00000a-0000-4000-8000-0000000000da'::uuid, 'device.alpha@courtbook.test'), ('de00000b-0000-4000-8000-0000000000db'::uuid, 'device.bravo@courtbook.test'),
  ('de00000c-0000-4000-8000-0000000000dc'::uuid, 'device.charlie@courtbook.test'), ('de00000d-0000-4000-8000-0000000000dd'::uuid, 'device.staff@courtbook.test'),
  ('de00000e-0000-4000-8000-0000000000de'::uuid, 'device.admin@courtbook.test')) v(id, email)),
fc as (select id from (values ('de0000c1-0000-4000-8000-0000000000c1'::uuid), ('de0000c2-0000-4000-8000-0000000000c2'::uuid)) v(id)),
fk as (select k.id, k.club_id from courts k where k.club_id in (select id from fc)),
-- every booking that touches the fixtures: on a fixture club or court, by or for a fixture account
fb as (select b.* from bookings b where b.club_id in (select id from fc) or b.court_id in (select id from fk)
          or b.player_id in (select id from fa) or b.created_by in (select id from fa)),
fm as (select m.* from matches m where m.organizer_id in (select id from fa) or m.club_id in (select id from fc) or m.booking_id in (select id from fb)),
fmp as (select p.* from match_players p where p.match_id in (select id from fm) or p.profile_id in (select id from fa)),
r(sec, chk, expected, found, verdict) as (
  -- A. what is there
  select 'A', 'fixture accounts (each id with its own email)', '5', (select count(*) from auth.users u join fe on fe.id = u.id and lower(u.email) = fe.email)::text, null
  union all select 'A', 'other accounts in the fixture id range', '0', (select count(*) from auth.users u where u.id::text like 'de00000_-%' and u.id not in (select id from fa))::text, null
  union all select 'A', 'fixture accounts with platform admin role', '0', (select count(*) from profiles p where p.id in (select id from fa) and 'admin' = any (p.roles))::text, null
  union all select 'A', 'fixture clubs (Device Desk at_desk, Device Fee fee_online, neither demo)', '2',
    (select count(*) from clubs c where (c.id, c.payment_mode::text, c.is_demo) in (('de0000c1-0000-4000-8000-0000000000c1'::uuid, 'at_desk', false), ('de0000c2-0000-4000-8000-0000000000c2'::uuid, 'fee_online', false)))::text, null
  union all select 'A', 'fixture courts', '5', (select count(*) from fk)::text, null
  union all select 'A', 'price rules on fixture clubs (one each: 00:00-23:59, $30)', '2 of 2',
    (select count(*) filter (where start_time = '00:00' and end_time = '23:59' and price_usd = 30) || ' of ' || count(*) from price_rules where club_id in (select id from fc)), null
  union all select 'A', 'fixture club staff (Device Staff at both, nobody else)', '2 / 0',
    (select count(*) filter (where profile_id = 'de00000d-0000-4000-8000-0000000000dd') || ' / ' || count(*) filter (where profile_id <> 'de00000d-0000-4000-8000-0000000000dd')
       from club_staff where club_id in (select id from fc)), null
  union all select 'A', 'fixture bookings by status', 'info',
    coalesce((select string_agg(status::text || ' ' || n, ', ' order by status::text) from (select status, count(*) n from fb group by 1) x), 'none'), 'INFO'
  union all select 'A', 'fixture games by status', 'info',
    coalesce((select string_agg(status::text || ' ' || n, ', ' order by status::text) from (select status, count(*) n from fm group by 1) x), 'none'), 'INFO'
  union all select 'A', 'fixture game places by status', 'info',
    coalesce((select string_agg(coalesce(status, 'null') || ' ' || n, ', ' order by status) from (select status, count(*) n from fmp group by 1) x), 'none'), 'INFO'
  -- B. reservations
  union all select 'B', 'overlapping active reservations on one court (confirmed or pending)', '0',
    (select count(*) from fb a join bookings b on b.court_id = a.court_id and b.id > a.id and b.period && a.period
      where a.status in ('confirmed', 'pending') and b.status in ('confirmed', 'pending'))::text, null
  union all select 'B', 'the same player, court and start booked more than once (active)', '0',
    (select count(*) from (select player_id, court_id, start_at from fb where status in ('confirmed', 'pending') and player_id is not null group by 1, 2, 3 having count(*) > 1) x)::text, null
  union all select 'B', 'one request id (client token) on more than one booking', '0',
    (select count(*) from (select client_token from fb where client_token is not null group by 1 having count(*) > 1) x)::text, null
  union all select 'B', 'bookings whose court is not in their club', '0', (select count(*) from fb b join courts k on k.id = b.court_id where k.club_id <> b.club_id)::text, null
  union all select 'B', 'bookings on fixture courts by a player who is not a fixture account', '0',
    (select count(*) from fb where club_id in (select id from fc) and player_id is not null and player_id not in (select id from fa))::text, null
  union all select 'B', 'fixture accounts'' bookings on a club that is not a fixture club', '0',
    (select count(*) from fb where (player_id in (select id from fa) or created_by in (select id from fa)) and club_id not in (select id from fc))::text, null
  union all select 'B', 'bookings at Device Fee Club (online payment is off: none can be made)', '0',
    (select count(*) from fb where club_id = 'de0000c2-0000-4000-8000-0000000000c2' and status in ('confirmed', 'pending'))::text, null
  union all select 'B', 'price = $30 per hour and no fee, on every fixture booking', (select count(*) from fb where club_id in (select id from fc))::text || ' of ' || (select count(*) from fb where club_id in (select id from fc))::text,
    (select count(*) filter (where price_usd = round(30 * extract(epoch from (end_at - start_at)) / 3600, 2) and coalesce(fee_usd, 0) = 0) || ' of ' || count(*) from fb where club_id in (select id from fc)), null
  union all select 'B', 'confirmed or pending with a cancellation time; cancelled without one', '0',
    (select count(*) from fb where (status in ('confirmed', 'pending') and cancelled_at is not null) or (status = 'cancelled' and cancelled_at is null))::text, null
  union all select 'B', 'unfinished holds (pending)', '0', (select count(*) from fb where status = 'pending')::text, null
  union all select 'B', 'bookings with a currency other than USD', '0', (select count(*) from fb where coalesce(currency, 'USD') <> 'USD')::text, null
  union all select 'B', 'booking confirmations recorded (0123)', 'info',
    (select count(*) from booking_confirmations where booking_id in (select id from fb))::text || ' of ' || (select count(*) from fb where source = 'app')::text || ' app bookings (any status)', 'INFO'
  -- C. cancellation and released availability
  union all select 'C', 'cancelled fixture bookings', 'info', (select count(*) from fb where status = 'cancelled')::text, 'INFO'
  union all select 'C', 'future cancelled slots not re-booked that the calendar does NOT show free again', '0',
    (select count(*) from fb c join courts k on k.id = c.court_id join clubs cl on cl.id = c.club_id
      where c.status = 'cancelled' and c.start_at > now() + interval '1 hour'
        and not exists (select 1 from bookings b where b.court_id = c.court_id and b.status in ('confirmed', 'pending') and b.period && c.period)
        and not exists (select 1 from club_slots(c.club_id, (c.start_at at time zone cl.timezone)::date, k.sport) s
                         where s.court_id = c.court_id and s.start_at = c.start_at and s.free_minutes >= extract(epoch from (c.end_at - c.start_at)) / 60))::text, null
  union all select 'C', 'open games still counting on a cancelled booking (court not marked lost)', '0',
    (select count(*) from fm m join bookings b on b.id = m.booking_id where b.status = 'cancelled' and m.status = 'open' and m.court_lost_at is null)::text, null
  union all select 'C', 'cancelled slots since re-booked (allowed: shows the slot was released)', 'info',
    (select count(*) from fb c where c.status = 'cancelled' and exists (select 1 from bookings b where b.court_id = c.court_id and b.status = 'confirmed' and b.period && c.period))::text, 'INFO'
  union all select 'C', 'cancelled by the player inside the 6 h cutoff (late cancellation, allowed with a warning)', 'info',
    (select count(*) from fb where status = 'cancelled' and cancelled_at > start_at - interval '6 hours' and cancelled_at < start_at)::text, 'INFO'
  union all select 'C', 'cancelled after the booking had started', '0', (select count(*) from fb where status = 'cancelled' and cancelled_at >= start_at)::text, null
  -- D. games
  union all select 'D', 'fixture games at a club that is not a fixture club', '0', (select count(*) from fm where club_id is not null and club_id not in (select id from fc))::text, null
  union all select 'D', 'fixture games organised by someone who is not a fixture account', '0', (select count(*) from fm where organizer_id not in (select id from fa))::text, null
  union all select 'D', 'places in fixture games held by non-fixture accounts, or fixture accounts in real games', '0',
    (select count(*) from fmp where profile_id not in (select id from fa) or match_id not in (select id from fm where organizer_id in (select id from fa)))::text, null
  union all select 'D', 'games with more accepted players than places', '0',
    (select count(*) from fm m where m.players_needed < (select count(*) from match_players p where p.match_id = m.id and p.status = 'accepted'))::text, null
  union all select 'D', 'organiser listed as a player in their own game', '0',
    (select count(*) from fmp p join fm m on m.id = p.match_id where p.profile_id = m.organizer_id)::text, null
  union all select 'D', 'games linked to a booking that is not the organiser''s, or on another club or time', '0',
    (select count(*) from fm m join bookings b on b.id = m.booking_id where b.player_id is distinct from m.organizer_id or b.club_id <> m.club_id or b.start_at <> m.start_at)::text, null
  union all select 'D', 'requests still pending with a decision time, or declined without one', '0',
    (select count(*) from fmp where (status = 'pending' and decided_at is not null) or (status = 'declined' and decided_at is null))::text, null
  union all select 'D', 'chat messages in fixture games by someone not in the game (organiser or accepted)', '0',
    (select count(*) from match_messages x join fm m on m.id = x.match_id
      where x.profile_id <> m.organizer_id and not exists (select 1 from match_players p where p.match_id = m.id and p.profile_id = x.profile_id and p.status = 'accepted'))::text, null
  union all select 'D', 'chat messages in fixture games', 'info', (select count(*) from match_messages where match_id in (select id from fm))::text, 'INFO'
  -- E. money
  union all select 'E', 'payments for fixture bookings, accounts or clubs', '0',
    (select count(*) from payments where booking_id in (select id from fb) or profile_id in (select id from fa) or club_id in (select id from fc))::text, null
  union all select 'E', 'payment attempts / fee charges / payouts', '0 / 0 / 0',
    (select count(*) from payment_attempts x where to_jsonb(x)::text ~ 'de0000(0[a-e]|c[12])-0000-4000-8000-0000000000(d[a-e]|c[12])')::text || ' / ' ||
    (select count(*) from fee_charges x where to_jsonb(x)::text ~ 'de0000(0[a-e]|c[12])-0000-4000-8000-0000000000(d[a-e]|c[12])')::text || ' / ' ||
    (select count(*) from club_payouts where club_id in (select id from fc))::text, null
  union all select 'E', 'credit transactions of fixture accounts; bookings paid with credit', '0 / 0',
    (select count(*) from credit_transactions x where to_jsonb(x)::text ~ 'de00000[a-e]-0000-4000-8000-0000000000d[a-e]')::text || ' / ' || (select count(*) from fb where credit_tx_id is not null)::text, null
  -- F. push and devices (push delivery is off)
  union all select 'F', 'push delivery setting', 'off', coalesce((select value from app_settings where key = 'push_delivery'), 'missing'), null
  union all select 'F', 'push devices registered to fixture accounts', '0', (select count(*) from push_devices where profile_id in (select id from fa))::text, null
  union all select 'F', 'other push records naming fixture accounts (accounts, challenges, ledger, outbox)', '0',
    ((select count(*) from push_accounts x where to_jsonb(x)::text ~ 'de00000[a-e]-0000-4000-8000-0000000000d[a-e]')
     + (select count(*) from push_token_challenges x where to_jsonb(x)::text ~ 'de00000[a-e]-0000-4000-8000-0000000000d[a-e]')
     + (select count(*) from push_challenge_ledger x where to_jsonb(x)::text ~ 'de00000[a-e]-0000-4000-8000-0000000000d[a-e]')
     + (select count(*) from push_outbox x where to_jsonb(x)::text ~ 'de00000[a-e]-0000-4000-8000-0000000000d[a-e]'))::text, null
  -- G. links to real records (the workflow's device_fixtures_check also runs the full closure over every table)
  union all select 'G', 'notifications between a fixture and a real account', '0',
    (select count(*) from notifications n where (n.profile_id in (select id from fa)) <> (coalesce(n.actor_id, n.profile_id) in (select id from fa))
       or (n.match_id in (select id from fm) and n.profile_id not in (select id from fa))
       or (n.booking_id in (select id from fb) and n.profile_id not in (select id from fa)))::text, null
  union all select 'G', 'favourites, player blocks, court blocks and reports between fixture and real', '0',
    ((select count(*) from club_favourites x where (x.club_id in (select id from fc)) <> (x.profile_id in (select id from fa)))
     + (select count(*) from player_blocks x where (x.blocker_id in (select id from fa)) <> (x.blocked_id in (select id from fa)))
     + (select count(*) from blocks x where (x.club_id in (select id from fc) and x.created_by is not null and x.created_by not in (select id from fa))
                                         or (x.created_by in (select id from fa) and x.club_id not in (select id from fc)))
     + (select count(*) from reports x where (x.reporter_id in (select id from fa)) <> (coalesce(x.profile_id, x.reporter_id) in (select id from fa))
                                          or (x.match_id in (select id from fm) and x.reporter_id not in (select id from fa))))::text, null
  union all select 'G', 'fixture accounts on real club staff; real accounts on fixture club staff', '0',
    (select count(*) from club_staff where (profile_id in (select id from fa)) <> (club_id in (select id from fc)))::text, null
  union all select 'G', 'files stored by fixture accounts', '0',
    (select count(*) from storage.objects o where coalesce(to_jsonb(o) ->> 'owner_id', to_jsonb(o) ->> 'owner', '') in (select id::text from fa))::text, null
  -- H. sign-in state (for retirement)
  union all select 'H', 'fixture accounts retired (banned)', 'info',
    (select count(*) filter (where banned_until >= now() + interval '99 years') || ' of ' || count(*) from auth.users where id in (select id from fa)), 'INFO'
  union all select 'H', 'fixture sessions / refresh tokens now', 'info',
    (select count(*) from auth.sessions where user_id in (select id from fa))::text || ' / ' || (select count(*) from auth.refresh_tokens where user_id in (select id::text from fa))::text, 'INFO'
)
select sec as section, chk as "check", expected, found,
       coalesce(verdict, case when found = expected then 'OK' else 'CHECK' end) as verdict
  from r order by sec, verdict desc, chk;
