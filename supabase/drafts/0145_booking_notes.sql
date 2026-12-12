-- 0145 (DRAFT, 10 Dec night) — private desk-only booking notes (Paul approved development, 10 Dec; NOT activated).
-- Never in supabase/migrations; applied only to local scratch databases until Paul approves 0.9.0.
--
-- What a note is: a short free-text remark by the club's staff about ONE booking ("paid half by phone", "bring the
-- spare racket"). Rules:
-- * Who: staff of the booking's own club, any rank (receptionist and up). Nobody else: not the player, not another
--   club's staff, not anon. A platform admin reads them only under D-A1 (club_can), audited like every admin access.
-- * Never player-facing: the notes live in their own table with row-level security on and NO policy, no grant to
--   anon or authenticated; only these definer functions read or write them, and no player-facing function reads the
--   table (booking_notes.sh proves both, including every function a player can call).
-- * Append-only: a note is never edited. A correction is a new note. A note can be withdrawn by its author within
--   24 h, or by an owner at any time: the text is erased, the row stays (who wrote it, when, who withdrew it, when).
-- * Retention (D-BN1): the text is erased 400 days after the booking ends (purge_booking_notes, for the worker), and
--   at once when the player's account is closed: the deletion pipeline (0.8.0 delete_account_data) anonymises every
--   booking of the closing player (player_id → null, "Former player"); the trigger below erases the notes of each such
--   booking in the same transaction (B7, wired 11 Dec). The audit row (who, when, length) stays. Notes about a walk-in
--   guest (no account) follow the 400-day rule only. A staff member's account closure keeps the notes they wrote (the
--   club's record): their name is no longer shown (0152 staff_display_name: "(closed account)").
-- * Size: 1 to 500 characters after trimming; at most 50 live notes per booking.
-- * Idempotent: a request id per add; the same request again answers the first note.

create table if not exists booking_notes (
  id          bigint generated always as identity primary key,
  booking_id  uuid not null references bookings(id) on delete cascade,
  club_id     uuid not null references clubs(id),
  body        text,                                    -- null once withdrawn or purged
  length      int not null check (length between 1 and 500),
  created_by  uuid not null,
  created_at  timestamptz not null default clock_timestamp(),
  request_id  uuid not null unique,
  withdrawn_at timestamptz, withdrawn_by uuid,
  purged_at   timestamptz,
  check ((body is null) = (withdrawn_at is not null or purged_at is not null))
);
create index if not exists booking_notes_booking on booking_notes (booking_id, created_at);
alter table booking_notes enable row level security;          -- no policy: definer functions only
revoke all on booking_notes from public, anon, authenticated;
revoke all on sequence booking_notes_id_seq from public, anon, authenticated;

-- add a note (receptionist and up, at the booking's club)
create or replace function add_booking_note(p_booking uuid, p_body text, p_request uuid)
returns bigint language plpgsql security definer set search_path = public as $$
declare b bookings%rowtype; t text := btrim(coalesce(p_body, '')); id_ bigint; prev booking_notes%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_request is null then raise exception 'request_required'; end if;
  select * into b from bookings where id = p_booking for no key update;   -- one writer of a booking's notes at a time
  if not found then raise exception 'forbidden'; end if;                   -- no difference between "none" and "not yours"
  perform require_club_rank(b.club_id, 1);
  -- WS2 (review round 2): no new note on a booking whose customer was removed (a closed account, or a guest's removal
  -- request): a note could put back what the removal erased. The row lock above orders this against the removal: a
  -- removal that committed first is seen here (refused); a note that committed first is erased by the removal.
  if b.customer_removed_at is not null then raise exception 'customer_removed'; end if;
  select * into prev from booking_notes where request_id = p_request;
  if found then
    if prev.booking_id <> p_booking or prev.created_by <> auth.uid() or prev.length <> length(t) then raise exception 'request_conflict'; end if;
    return prev.id;                                                         -- the same request again: the first note
  end if;
  if length(t) = 0 then raise exception 'note_empty'; end if;
  if length(t) > 500 then raise exception 'note_too_long'; end if;
  if (select count(*) from booking_notes where booking_id = p_booking and body is not null) >= 50 then raise exception 'too_many_notes'; end if;
  insert into booking_notes (booking_id, club_id, body, length, created_by, request_id)
  values (p_booking, b.club_id, t, length(t), auth.uid(), p_request) returning id into id_;
  return id_;
end $$;

-- a booking's notes, oldest first (receptionist and up, at the booking's club); withdrawn ones without their text
create or replace function booking_notes_list(p_booking uuid)
returns table (note_id bigint, body text, created_at timestamptz, created_by_name text, mine boolean,
               withdrawn_at timestamptz, withdrawn_by_name text, purged boolean, can_withdraw boolean)
language plpgsql stable security definer set search_path = public as $$
declare c uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select club_id into c from bookings where id = p_booking;
  if not found or not club_rank_at_least(c, 1) then raise exception 'forbidden'; end if;
  return query
  select n.id, n.body, n.created_at, coalesce(p.name, '(closed account)'), n.created_by = auth.uid(),
         n.withdrawn_at, w.name, n.purged_at is not null,
         n.body is not null and ((n.created_by = auth.uid() and n.created_at > now() - interval '24 hours') or club_rank_at_least(c, 3))
    from booking_notes n left join profiles p on p.id = n.created_by left join profiles w on w.id = n.withdrawn_by
   where n.booking_id = p_booking order by n.created_at, n.id;
end $$;

-- withdraw a note: its author within 24 h, or an owner; the text is erased, the row stays
create or replace function withdraw_booking_note(p_note bigint)
returns void language plpgsql security definer set search_path = public as $$
declare n booking_notes%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into n from booking_notes where id = p_note for update;
  if not found then raise exception 'forbidden'; end if;
  perform require_club_rank(n.club_id, 1);
  if n.body is null then return; end if;                                    -- already withdrawn or purged: nothing to do
  if not ((n.created_by = auth.uid() and n.created_at > now() - interval '24 hours') or club_rank_at_least(n.club_id, 3)) then
    raise exception 'too_late_ask_owner';
  end if;
  update booking_notes set body = null, withdrawn_at = clock_timestamp(), withdrawn_by = auth.uid() where id = p_note;
end $$;

-- retention: erase the text of notes on bookings that ended before p_before (worker: p_before = now() - 400 days),
-- or of every booking of one player (account closing). Returns the number erased. Service role only.
-- WS2: at most p_limit notes per call (the worker calls it again next run: idempotent, oldest first).
drop function if exists purge_booking_notes(timestamptz, uuid);
create or replace function purge_booking_notes(p_before timestamptz, p_player uuid default null, p_limit int default 5000)
returns int language plpgsql security definer set search_path = public as $$
declare k int;
begin
  update booking_notes n set body = null, purged_at = clock_timestamp()
   where n.id in (select n2.id from booking_notes n2 join bookings b on b.id = n2.booking_id
                   where n2.body is not null
                     and ((p_player is null and b.end_at < p_before) or (p_player is not null and b.player_id = p_player))
                   order by b.end_at, n2.id limit greatest(coalesce(p_limit, 5000), 1));
  get diagnostics k = row_count;
  return k;
end $$;

-- WS2: the mark that a booking's customer was removed (a closed account, or a guest's removal request, 0151). Set once,
-- by the database, never by a client (no signed-in role writes bookings directly); add_booking_note refuses after it.
alter table bookings add column if not exists customer_removed_at timestamptz;
create or replace function bookings_mark_customer_removed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.player_id is not null and new.player_id is null then new.customer_removed_at := coalesce(new.customer_removed_at, clock_timestamp()); end if;
  if old.customer_removed_at is not null then new.customer_removed_at := old.customer_removed_at; end if;   -- never cleared
  return new;
end $$;
revoke all on function bookings_mark_customer_removed() from public, anon, authenticated;
drop trigger if exists bookings_mark_customer_removed on bookings;
create trigger bookings_mark_customer_removed before update on bookings for each row execute function bookings_mark_customer_removed();
-- the bookings of accounts closed before this draft (player gone, 'Former player'): marked now
update bookings set customer_removed_at = coalesce(cancelled_at, created_at)
 where player_id is null and guest_name = 'Former player' and customer_removed_at is null;

-- the privacy erasure of ONE booking: its notes' text, and the free-text reasons of its ledger rows (0141 allows only
-- that change, only under this flag). Amounts, methods, timestamps, references and the audit rows stay. Internal.
create or replace function booking_privacy_erase(p_booking uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int; l int;
begin
  update booking_notes set body = null, purged_at = clock_timestamp() where booking_id = p_booking and body is not null;
  get diagnostics n = row_count;
  perform set_config('club090.privacy_redaction', 'on', true);
  update club_ledger set reason = '[removed on request]' where booking_id = p_booking and reason is not null and reason <> '[removed on request]';
  get diagnostics l = row_count;
  perform set_config('club090.privacy_redaction', 'off', true);
  return jsonb_build_object('notes', n, 'ledger_reasons', l);
end $$;
revoke all on function booking_privacy_erase(uuid) from public, anon, authenticated;

-- Campaign IV (WS3, WS4): once a booking's customer is removed, a new ledger row on it (a payment correction, a void,
-- a refund, a waiver, an adjustment, a price change) may carry only a reason from this reviewed list: free text could
-- put the name back. The booking row is read FOR SHARE, so a removal running at that moment is waited for and seen.
create or replace function ledger_reason_codes() returns text[] language sql immutable as $$
  select array['charged twice', 'wrong amount', 'wrong method', 'wrong booking', 'customer request', 'goodwill',
               'price correction', 'refund at the club', 'no-show fee', 'other'] $$;
create or replace function club_ledger_reason_after_removal() returns trigger
language plpgsql security definer set search_path = public as $$
declare removed timestamptz;
begin
  if new.booking_id is null or new.reason is null then return new; end if;
  select customer_removed_at into removed from bookings where id = new.booking_id for share;
  if removed is not null and not (lower(btrim(new.reason)) = any (ledger_reason_codes())) then
    raise exception 'reason_not_allowed_after_removal' using detail = array_to_string(ledger_reason_codes(), ', ');
  end if;
  return new;
end $$;
revoke all on function club_ledger_reason_after_removal() from public, anon, authenticated;
drop trigger if exists club_ledger_reason_after_removal on club_ledger;
create trigger club_ledger_reason_after_removal before insert on club_ledger for each row execute function club_ledger_reason_after_removal();

-- B7: a booking whose player account is closed loses its notes' text at once (the anonymisation is the signal: nothing
-- else sets a booking's player to nobody); WS2: and its ledger reasons' text
create or replace function booking_notes_purge_on_closure() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform booking_privacy_erase(new.id);
  return null;
end $$;
revoke all on function booking_notes_purge_on_closure() from public, anon, authenticated;
drop trigger if exists booking_notes_purge_on_closure on bookings;
create trigger booking_notes_purge_on_closure after update of player_id on bookings
  for each row when (old.player_id is not null and new.player_id is null) execute function booking_notes_purge_on_closure();

-- WS2: the 400-day retention runs in the existing 15-minute worker (/api/internal/deletions/retry, after the push
-- retention), not on a schedule of its own. Each run records itself; club_retention_health() says when it last ran and
-- whether anything is overdue (a note past 400 days + 1 day still holding text), for the monitoring and the admin page.
create table if not exists club_retention_runs (
  id boolean primary key default true check (id),
  last_run_at timestamptz, last_ok_at timestamptz, last_counts jsonb, last_error text
);
alter table club_retention_runs enable row level security;
revoke all on club_retention_runs from public, anon, authenticated;
create or replace function club_retention_maintenance(p_limit int default 5000) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k int; r jsonb;
begin
  if auth.uid() is not null then raise exception 'forbidden'; end if;     -- the worker (service role) only
  k := purge_booking_notes(now() - interval '400 days', null, p_limit);
  r := jsonb_build_object('notes_purged', k,
         'notes_overdue', (select count(*) from booking_notes n join bookings b on b.id = n.booking_id
                            where n.body is not null and b.end_at < now() - interval '401 days'));
  insert into club_retention_runs (id, last_run_at, last_ok_at, last_counts, last_error) values (true, now(), now(), r, null)
  on conflict (id) do update set last_run_at = now(), last_ok_at = now(), last_counts = r, last_error = null;
  return r;
end $$;
create or replace function record_club_retention_failure(p_code text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then raise exception 'forbidden'; end if;
  insert into club_retention_runs (id, last_run_at, last_error) values (true, now(), left(coalesce(p_code, 'error'), 40))
  on conflict (id) do update set last_run_at = now(), last_error = left(coalesce(p_code, 'error'), 40);
end $$;
create or replace function club_retention_health() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object('last_run_at', (select last_run_at from club_retention_runs), 'last_ok_at', (select last_ok_at from club_retention_runs),
    'last_error', (select last_error from club_retention_runs), 'last_counts', (select last_counts from club_retention_runs),
    'stale', coalesce((select last_ok_at < now() - interval '2 hours' from club_retention_runs), true),
    'notes_overdue', (select count(*) from booking_notes n join bookings b on b.id = n.booking_id
                       where n.body is not null and b.end_at < now() - interval '401 days'));
end $$;
revoke all on function club_retention_maintenance(int), record_club_retention_failure(text), club_retention_health() from public, anon, authenticated;
grant execute on function club_retention_maintenance(int), record_club_retention_failure(text) to service_role;
grant execute on function club_retention_health() to authenticated, service_role;

revoke all on function add_booking_note(uuid, text, uuid), booking_notes_list(uuid), withdraw_booking_note(bigint),
                       purge_booking_notes(timestamptz, uuid, int) from public, anon, authenticated;
grant execute on function add_booking_note(uuid, text, uuid), booking_notes_list(uuid), withdraw_booking_note(bigint) to authenticated;
grant execute on function purge_booking_notes(timestamptz, uuid, int) to service_role;
