-- Checks that every loaded device state is exactly the state its file describes (run by load.sh after loading).
\set ON_ERROR_STOP 1
select set_config('device.scenarios', :'scenarios', false) as ignored \gset
-- 0123: a booking's confirmation notice is written at COMMIT (deferred constraint trigger bookings_confirmation). Main's
-- staging workflow loads and verifies in ONE transaction, so the confirmations of this load are fired here first, as
-- commit would fire them (same function, same rules: a booking confirmed and cancelled in this transaction gets none),
-- and the trigger is deferred again for the rest of the transaction. Locally (separate sessions) nothing is pending.
do $$ begin
  if exists (select 1 from pg_trigger where tgname = 'bookings_confirmation' and tgrelid = 'public.bookings'::regclass) then
    execute 'set constraints bookings_confirmation immediate';
    execute 'set constraints bookings_confirmation deferred';
  end if;
end $$;
do $$
declare
  s text[] := string_to_array(current_setting('device.scenarios'), ' ');
  DA uuid := 'de00000a-0000-4000-8000-0000000000da'; DB uuid := 'de00000b-0000-4000-8000-0000000000db'; DC uuid := 'de00000c-0000-4000-8000-0000000000dc';
  n int; r record;
  procedure_ok text[] := '{}';
begin
  if current_setting('courtbook.fixture_target', true) is distinct from 'local-disposable'
     and not (current_setting('courtbook.fixture_target', true) = 'staging-reviewed' and to_regclass('staging_meta.applied') is not null) then
    raise exception 'refusing: not the local disposable database nor the reviewed staging workflow';
  end if;
  if 'booking' = any(s) then
    select count(*) filter (where status = 'confirmed' and start_at > now()) as up, count(*) filter (where status = 'confirmed' and end_at < now()) as past, count(*) filter (where status = 'cancelled') as cxl
      into r from bookings where client_token::text like 'de00b00_%' or id = 'de00b003-0000-4000-8000-00000000b003';
    if r.up <> 2 or r.past <> 1 or r.cxl <> 1 then raise exception 'booking: % upcoming, % past, % cancelled (want 2, 1, 1)', r.up, r.past, r.cxl; end if;
  end if;
  if 'cancellation' = any(s) then
    select count(*) filter (where status = 'confirmed') as ok, count(*) filter (where status = 'cancelled') as cxl into r from bookings where client_token::text like 'de00c00_%';
    if r.ok <> 2 or r.cxl <> 1 then raise exception 'cancellation: % confirmed, % cancelled (want 2, 1)', r.ok, r.cxl; end if;
    select count(*) into n from notifications nt join bookings b on b.id = nt.booking_id where b.client_token = 'de00c003-0000-4000-8000-00000000c003' and nt.profile_id = DA and nt.read_at is null;
    if n < 1 then raise exception 'cancellation: no unread notice of the club cancellation'; end if;
  end if;
  if 'matchmaking' = any(s) then
    select m.status, m.closed_reason, (select count(*) from match_players p where p.match_id = m.id and p.status = 'accepted') as acc
      into r from matches m where m.client_token = 'de00a501-0000-4000-8000-00000000a501';
    if r is null or r.status <> 'closed' or r.closed_reason <> 'full' or r.acc <> 1 then raise exception 'matchmaking full: %', r; end if;
    select m.status, m.closed_reason, (select count(*) from match_players p where p.match_id = m.id and p.status = 'accepted' and p.profile_id = DC) as acc
      into r from matches m where m.client_token = 'de00a502-0000-4000-8000-00000000a502';
    if r is null or r.status <> 'closed' or r.closed_reason <> 'organizer' or r.acc <> 1 then raise exception 'matchmaking private: %', r; end if;
    select m.status, m.players_needed, (select count(*) from match_players p where p.match_id = m.id) as anyone
      into r from matches m where m.client_token = 'de00a503-0000-4000-8000-00000000a503';
    if r is null or r.status <> 'open' or r.players_needed <> 1 or r.anyone <> 0 then raise exception 'matchmaking last place: %', r; end if;
    select m.status, b.status as bk, m.booking_id is not null as linked into r
      from matches m join bookings b on b.id = m.booking_id where m.client_token = 'de00a504-0000-4000-8000-00000000a504';
    if r is null or r.status <> 'open' or r.bk <> 'confirmed' or not r.linked then raise exception 'matchmaking linked: %', r; end if;
  end if;
  if 'payment' = any(s) then
    select b.status, p.status as pay, p.total_usd, b.hold_expires_at > now() + interval '20 minutes' as long_hold,
           (select count(*) from payment_attempts a where a.payment_id = p.id) as attempts
      into r from bookings b join payments p on p.booking_id = b.id where b.client_token = 'de00f001-0000-4000-8000-00000000f001';
    if r is null or r.status <> 'pending' or r.pay <> 'pending' or r.total_usd <> 2 or not r.long_hold or r.attempts <> 0 then raise exception 'payment: %', r; end if;
  end if;
  if 'payment-uncertain' = any(s) then
    select b.status, p.status as pay, a.status as att, a.end_reason into r
      from bookings b join payments p on p.booking_id = b.id join payment_attempts a on a.payment_id = p.id where b.client_token = 'de00f002-0000-4000-8000-00000000f002';
    if r is null or r.status <> 'expired' or r.att <> 'expired' or r.end_reason <> 'unknown_timeout' then raise exception 'payment-uncertain: %', r; end if;
    if exists (select 1 from payment_attempts a join payments p on p.id = a.payment_id where p.profile_id = DB and a.status in ('starting', 'open')) then
      raise exception 'payment-uncertain: an attempt is still open'; end if;
  end if;
  if 'same-payment' = any(s) then
    select b.status, b.hold_expires_at > now() as live, a.status as att, a.end_reason into r
      from bookings b join payments p on p.booking_id = b.id join payment_attempts a on a.payment_id = p.id where b.client_token = 'de00f005-0000-4000-8000-00000000f005';
    if r is null or r.status <> 'pending' or not r.live or r.att <> 'expired' or r.end_reason <> 'unknown_timeout' then raise exception 'same-payment: %', r; end if;
  end if;
  if 'refund' = any(s) then
    select string_agg(p.status::text, ',' order by b.client_token) into r from bookings b join payments p on p.booking_id = b.id where b.client_token in ('de00f003-0000-4000-8000-00000000f003', 'de00f004-0000-4000-8000-00000000f004');
    if r.string_agg is distinct from 'refund_due,refunded' then raise exception 'refund: payments %, want refund_due,refunded', r.string_agg; end if;
  end if;
  if 'game-creation' = any(s) then
    select count(*) into n from bookings b where b.client_token = 'de00a001-0000-4000-8000-00000000a001' and b.status = 'confirmed' and not exists (select 1 from matches m where m.booking_id = b.id);
    if n <> 1 then raise exception 'game-creation: want one confirmed booking without a game'; end if;
  end if;
  if 'join-requests' = any(s) then
    select count(*) into n from match_players mp join matches m on m.id = mp.match_id where m.client_token = 'de00a101-0000-4000-8000-00000000a101' and mp.status = 'pending' and mp.profile_id in (DB, DC);
    if n <> 2 then raise exception 'join-requests: % pending requests, want 2', n; end if;
  end if;
  if 'chat' = any(s) then
    select count(*) into n from match_messages mm join matches m on m.id = mm.match_id where m.client_token = 'de00a201-0000-4000-8000-00000000a201' and mm.deleted_at is null;
    if n <> 24 then raise exception 'chat: % messages, want 24', n; end if;
  end if;
  if 'notifications' = any(s) then
    select array_agg(distinct kind order by kind) as k into r from notifications where profile_id = DB and read_at is null;
    if not (r.k @> array['booking_cancelled', 'booking_confirmed', 'join_accepted']) then raise exception 'notifications: Bravo has %, want booking_confirmed, booking_cancelled, join_accepted', r.k; end if;
  end if;
  if 'account-switching' = any(s) then
    select count(*) into n from bookings where player_id = DC and status = 'confirmed' and client_token = 'de00a401-0000-4000-8000-00000000a401';
    if n <> 1 then raise exception 'account-switching: Charlie has no booking of their own'; end if;
  end if;
  if 'profile-photos' = any(s) then
    if not exists (select 1 from player_photos where profile_id = DA) or not exists (select 1 from player_photo_pending where profile_id = DB)
       or not exists (select 1 from player_photo_declined where profile_id = DC) then raise exception 'profile-photos: a state is missing'; end if;
  end if;
  raise notice 'device states verified: %', array_to_string(s, ', ');
end $$;
