-- 0128 (number provisional; assigned at integration, after 0127 if P-323 is approved): desk walk-in request ids.
-- Defect (#319, reproduced): after a lost answer the desk decides "did my walk-in land?" by looking for a booking with
-- the same court, time and name (desk_walk_in_landed). That heuristic attributes another receptionist's booking to the
-- asker (#319 scenarios 1, 3, 4), shows "slot taken" after the asker's own success (5, 6), and, when the booking was
-- moved meanwhile, says "not saved" so the receptionist books again: two bookings for one customer (7).
-- Fix: the desk sends one request id per submission (the same id for every retry of that submission). The database
-- records, in the booking's own transaction, which account asked, a digest of WHAT was asked and the booking created.
--   * same id + same account + same request -> that booking, whatever happened to it since (moved, cancelled, ended):
--     never a second one (replayed = true);
--   * same id with other details, or from another account -> request_conflict: nothing booked, nothing revealed;
--   * authorization is checked on EVERY call, replays included (removed staff get forbidden), so a request id is
--     never a credential: it identifies an operation, it does not grant one.
-- The old staff_book stays unchanged for builds that send no id. No existing row changes.

create table if not exists staff_book_requests (
  club_id         uuid not null references clubs(id) on delete cascade,
  request_id      uuid not null,
  created_by      uuid not null,
  payload_sha256  bytea not null,                 -- sha256 of the normalized request (a JSON array: §3, 7 Dec)
  requested_start timestamptz not null,           -- what was asked (kept when the booking later moves): retention
  booking_id      uuid references bookings(id) on delete cascade,   -- null: WITHDRAWN by the desk (Discard, §4) before it landed
  created_at      timestamptz not null default now(),
  primary key (club_id, request_id)
);
alter table staff_book_requests enable row level security;   -- no policy: definer functions only
revoke all on staff_book_requests from public, anon, authenticated;

-- one normalization for the digest: the instant (not its text form), name with inner spaces collapsed, phone trimmed.
-- Review §3 (7 Dec): serialized as a JSON array, not joined with '|': a separator inside a guest's name or phone can no
-- longer make two different requests share a digest ("A|B" + "C" vs "A" + "B|C"); a missing value is JSON null, not ''.
create or replace function staff_book_payload(p_court uuid, p_start timestamptz, p_end timestamptz, p_name text, p_phone text)
returns bytea language sql immutable set search_path = public as $$
  select sha256(convert_to(jsonb_build_array(
    p_court, extract(epoch from p_start), extract(epoch from p_end),
    nullif(regexp_replace(btrim(p_name), '\s+', ' ', 'g'), ''), nullif(btrim(p_phone), ''))::text, 'UTF8'))
$$;
revoke all on function staff_book_payload(uuid, timestamptz, timestamptz, text, text) from public, anon, authenticated;

create or replace function staff_book_req(p_club uuid, p_court uuid, p_start timestamptz, p_end timestamptz, p_name text,
                                          p_phone text, p_request uuid)
returns table (booking_id uuid, booking_status text, court_id uuid, start_at timestamptz, end_at timestamptz, replayed boolean)
language plpgsql security definer set search_path = public as $$
declare r staff_book_requests%rowtype; v uuid; pl bytea := staff_book_payload(p_court, p_start, p_end, p_name, p_phone);
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_request is null then raise exception 'request_required'; end if;
  if not (is_staff_of(p_club) or is_admin()) then raise exception 'forbidden'; end if;   -- every call, replays included
  -- a double click, or a retry racing the first call: the second waits for the first, then sees its row
  perform pg_advisory_xact_lock(hashtextextended('staff_book_req:' || p_club::text || ':' || p_request::text, 0));
  select * into r from staff_book_requests q where q.club_id = p_club and q.request_id = p_request;
  if found then
    if r.created_by is distinct from auth.uid() then raise exception 'request_conflict'; end if;
    if r.booking_id is null then raise exception 'request_withdrawn'; end if;   -- §4: discarded by the desk; nothing booked
    if r.payload_sha256 <> pl then raise exception 'request_conflict'; end if;
    return query select b.id, b.status::text, b.court_id, b.start_at, b.end_at, true from bookings b where b.id = r.booking_id;
    return;
  end if;
  v := staff_book(p_club, p_court, p_start, p_end, p_name, p_phone);   -- the unchanged rules, locks and refusals
  insert into staff_book_requests (club_id, request_id, created_by, payload_sha256, requested_start, booking_id)
  values (p_club, p_request, auth.uid(), pl, p_start, v);
  -- bounded tidy-up (no worker needed): a request matters only while a retry could still book its slot. staff_book
  -- refuses starts over 2 hours old (walk_in_too_old), so a row whose asked start is a day gone, kept at least 7 days,
  -- can never be replayed into a second booking once removed.
  delete from staff_book_requests d
   where (d.club_id, d.request_id) in (select o.club_id, o.request_id from staff_book_requests o
                                        where o.created_at < now() - interval '7 days' and o.requested_start < now() - interval '1 day'
                                        limit 20 for update skip locked);
  return query select b.id, b.status::text, b.court_id, b.start_at, b.end_at, false from bookings b where b.id = v;
end $$;
revoke all on function staff_book_req(uuid, uuid, timestamptz, timestamptz, text, text, uuid) from public, anon;
grant execute on function staff_book_req(uuid, uuid, timestamptz, timestamptz, text, text, uuid) to authenticated;

-- What became of MY request (the desk after a lost answer, without retrying): the asker only, staff of that club only.
create or replace function desk_request_outcome(p_club uuid, p_request uuid)
returns table (booking_id uuid, booking_status text, court_id uuid, start_at timestamptz, end_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not (is_staff_of(p_club) or is_admin()) then raise exception 'not_found'; end if;
  return query select b.id, b.status::text, b.court_id, b.start_at, b.end_at
    from staff_book_requests q join bookings b on b.id = q.booking_id
   where q.club_id = p_club and q.request_id = p_request and q.created_by = auth.uid();
end $$;
revoke all on function desk_request_outcome(uuid, uuid) from public, anon;
grant execute on function desk_request_outcome(uuid, uuid) to authenticated;

-- §4 (7 Dec): Discard, without the risk of a duplicate. The desk shows "Discard" only for a submission the database says
-- it never received; but an answer can be lost while its request is still on its way. This records the withdrawal under
-- the same per-request lock staff_book_req holds while booking: if the request already landed, its booking is returned
-- (not discarded: the desk says so); otherwise the id is closed, and a request arriving later is refused with
-- request_withdrawn instead of booking a walk-in the receptionist has just re-entered somewhere else. Asker only, staff
-- of that club only (authorization re-checked).
create or replace function desk_withdraw_request(p_club uuid, p_request uuid)
returns table (booking_id uuid, booking_status text, court_id uuid, start_at timestamptz, end_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare r staff_book_requests%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_request is null then raise exception 'request_required'; end if;
  if not (is_staff_of(p_club) or is_admin()) then raise exception 'forbidden'; end if;
  perform pg_advisory_xact_lock(hashtextextended('staff_book_req:' || p_club::text || ':' || p_request::text, 0));
  select * into r from staff_book_requests q where q.club_id = p_club and q.request_id = p_request;
  if found then
    if r.created_by is distinct from auth.uid() then raise exception 'request_conflict'; end if;
    return query select b.id, b.status::text, b.court_id, b.start_at, b.end_at from bookings b where b.id = r.booking_id;
    return;   -- landed: returned (or already withdrawn: nothing)
  end if;
  insert into staff_book_requests (club_id, request_id, created_by, payload_sha256, requested_start, booking_id)
  values (p_club, p_request, auth.uid(), '\x'::bytea, now(), null);
end $$;
revoke all on function desk_withdraw_request(uuid, uuid) from public, anon;
grant execute on function desk_withdraw_request(uuid, uuid) to authenticated;
