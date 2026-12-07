-- PROTOTYPE (7 Dec, §6): an idempotency key for desk walk-in bookings. NOT a migration: it is applied only to a
-- disposable local database by test.sh, and is not in supabase/migrations. Approval needed before it becomes one.
--
-- Design (docs in README.md):
--  * the desk generates one request id (UUID) per booking attempt (one per form submission, reused by every retry of
--    that attempt, a new one for a new attempt);
--  * staff_book_requests records, per (club, request id): who asked, a digest of WHAT was asked (court, start, end,
--    name, phone), the booking created, and when. It is written in the same transaction as the booking;
--  * a repeat of the same id by the same account with the same payload returns THAT booking, whatever happened to it
--    since (moved, cancelled): never a second booking; with another payload or by another account: refused
--    ('request_conflict'), never someone else's booking;
--  * the lookup after a lost answer is the same call (a retry), or desk_request_outcome for display only.
create table if not exists staff_book_requests (
  club_id     uuid not null references clubs(id) on delete cascade,
  request_id  uuid not null,
  created_by  uuid not null,
  payload     text not null,          -- md5 of court|start|end|name|phone, normalized
  booking_id  uuid not null references bookings(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (club_id, request_id)
);
alter table staff_book_requests enable row level security;
revoke all on staff_book_requests from public, anon, authenticated;

create or replace function staff_book_payload(p_court uuid, p_start timestamptz, p_end timestamptz, p_name text, p_phone text)
returns text language sql immutable as $$
  select md5(p_court::text || '|' || p_start::text || '|' || p_end::text || '|' || coalesce(nullif(btrim(p_name), ''), '') || '|' || coalesce(nullif(btrim(p_phone), ''), ''))
$$;

-- The new entry point (the old staff_book stays for old builds). Returns the booking and whether this was a replay.
create or replace function staff_book_req(p_club uuid, p_court uuid, p_start timestamptz, p_end timestamptz, p_name text,
                                          p_phone text, p_request uuid)
returns table (booking_id uuid, booking_status text, replayed boolean)
language plpgsql security definer set search_path = public as $$
declare r staff_book_requests%rowtype; v uuid; pl text := staff_book_payload(p_court, p_start, p_end, p_name, p_phone);
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_request is null then raise exception 'request_required'; end if;
  if not (is_staff_of(p_club) or is_admin()) then raise exception 'forbidden'; end if;   -- re-checked on every attempt
  -- serialize attempts with the same id (a double click, a retry racing the first): the second waits for the first
  perform pg_advisory_xact_lock(hashtextextended(p_club::text || p_request::text, 0));
  select * into r from staff_book_requests q where q.club_id = p_club and q.request_id = p_request;
  if found then
    if r.created_by <> auth.uid() or r.payload <> pl then raise exception 'request_conflict'; end if;
    return query select r.booking_id, (select b.status::text from bookings b where b.id = r.booking_id), true;
    return;
  end if;
  v := staff_book(p_club, p_court, p_start, p_end, p_name, p_phone);      -- unchanged rules, locks and refusals
  insert into staff_book_requests (club_id, request_id, created_by, payload, booking_id) values (p_club, p_request, auth.uid(), pl, v);
  return query select v, 'confirmed'::text, false;
end $$;
revoke all on function staff_book_req(uuid, uuid, timestamptz, timestamptz, text, text, uuid) from public, anon;
grant execute on function staff_book_req(uuid, uuid, timestamptz, timestamptz, text, text, uuid) to authenticated;

-- Display only: what became of my request (the desk after a lost answer, when it does not retry). The asker only.
create or replace function desk_request_outcome(p_club uuid, p_request uuid)
returns table (booking_id uuid, booking_status text, court_id uuid, start_at timestamptz, end_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not is_staff_of(p_club) then raise exception 'not_found'; end if;
  return query select b.id, b.status::text, b.court_id, b.start_at, b.end_at
    from staff_book_requests q join bookings b on b.id = q.booking_id
   where q.club_id = p_club and q.request_id = p_request and q.created_by = auth.uid();
end $$;
revoke all on function desk_request_outcome(uuid, uuid) from public, anon;
grant execute on function desk_request_outcome(uuid, uuid) to authenticated;

-- retention: request ids matter for minutes; kept 7 days for the desk's audit, then deleted by the 15-minute worker
create or replace function prune_staff_book_requests() returns int language sql security definer set search_path = public as $$
  with d as (delete from staff_book_requests where created_at < now() - interval '7 days' returning 1) select count(*)::int from d
$$;
revoke all on function prune_staff_book_requests() from public, anon, authenticated;
grant execute on function prune_staff_book_requests() to service_role;
