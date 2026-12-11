-- 0151 (DRAFT, 11 Dec, WS4) — the club's customer workspace: phone search that understands how Lebanese numbers are
-- written, paging with a total, and one customer's bookings at this club. NOT in supabase/migrations; local databases only.
-- Depends on 0140 (club_rank_at_least), 0141 (booking_money), 0142 (club_customers, club_find_bookings: REPLACED here,
-- listed in draft_definitions.sh), 0143.
--
-- Who appears: only people with a booking AT THIS CLUB (confirmed, played, no-show or cancelled), as before. There is no
-- search over MatchSlot's players: a receptionist can never find someone who never booked here.
-- Identity: a registered player is one customer (player:<id>); a walk-in is grouped by the name AND phone the desk typed
-- (guest:<name>|<phone digits>). Nothing is ever merged automatically: the same name with two phones is two customers,
-- the same phone under two names is two customers, and a walk-in who later makes an account stays a separate walk-in
-- entry next to their new player entry (linking them is a product decision, D-CU1, not made here).
-- A closed account (delete_account_data, 0086) leaves its bookings anonymised as app bookings with no player: they are
-- not a customer any more and never appear here (their bookings stay in the calendar, money and reports).

-- Digits of a phone number as people write them: Arabic-Indic (٠–٩) and Eastern Arabic-Indic (۰–۹) digits become 0–9;
-- spaces, dashes, dots, brackets and '+' are dropped; then a leading international prefix 00 or +, the country code 961
-- (when a full local number follows) and the local trunk 0 are removed. So "+961 3 123 456", "00961 3123456",
-- "03 123 456", "٠٣ ١٢٣ ٤٥٦" and "3-123-456" all become 3123456. Other countries' numbers keep their country code.
create or replace function phone_digits(p text) returns text language sql immutable strict as $$
  select regexp_replace(regexp_replace(regexp_replace(d, '^00', ''), '^961([0-9]{7,8})$', '\1'), '^0', '')
    from (select regexp_replace(translate(p, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '[^0-9]', '', 'g') d) x
$$;
revoke all on function phone_digits(text) from public, anon;
grant execute on function phone_digits(text) to authenticated;

-- What the desk TYPED in a search box, which may be only the start of a number: typed with its country code ("+961 31",
-- "0096131") the code is removed even though the rest is short; otherwise the same as phone_digits.
create or replace function phone_query(p text) returns text language sql immutable strict as $$
  select case when d ~ '^00961' then regexp_replace(substr(d, 6), '^0', '')
              when btrim(p) ~ '^\+' and d ~ '^961' then regexp_replace(substr(d, 4), '^0', '')
              else phone_digits(p) end
    from (select regexp_replace(translate(p, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '[^0-9]', '', 'g') d) x
$$;
revoke all on function phone_query(text) from public, anon;
grant execute on function phone_query(text) to authenticated;

-- Does a stored number match what was typed? The typed digits must be the START of the stored number's digits (both
-- normalised). Campaign III (WS4): matching anywhere inside the number let a full Lebanese number match an unrelated
-- foreign one ("03 123 456" inside "+1 312 345 6789"); a number is searched from its beginning, as the desk reads it.
create or replace function phone_matches(p_stored text, p_query_digits text) returns boolean language sql immutable as $$
  select coalesce(length(p_query_digits) >= 3 and starts_with(phone_digits(coalesce(p_stored, '')), p_query_digits), false)
$$;
revoke all on function phone_matches(text, text) from public, anon;
grant execute on function phone_matches(text, text) to authenticated;

-- a name search term with LIKE's wildcards escaped (a '%' or '_' typed by the desk is a character, not a wildcard)
create or replace function like_term(p text) returns text language sql immutable strict as $$
  select '%' || replace(replace(replace(btrim(p), '\', '\\'), '%', '\%'), '_', '\_') || '%'
$$;
revoke all on function like_term(text) from public, anon, authenticated;

-- The customer list. Same answer columns as 0142, plus total_matches (all matches before paging); p_offset pages it.
-- Order is stable across pages: most recent booking first, then the customer key.
drop function if exists club_customers(uuid, text, int);
create or replace function club_customers(p_club uuid, p_search text default null, p_limit int default 50, p_offset int default 0)
returns table (customer_key text, kind text, name text, phone text, bookings int, upcoming int, cancelled int, no_shows int,
               last_visit timestamptz, next_visit timestamptz, booked_min numeric, total_matches bigint)
language plpgsql stable security definer set search_path = public as $$
declare q text := btrim(coalesce(p_search, '')); qd text := phone_query(coalesce(p_search, ''));
        everyone boolean := btrim(coalesce(p_search, '')) = '';
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not club_rank_at_least(p_club, 1) then raise exception 'forbidden'; end if;
  if coalesce(p_offset, 0) < 0 then raise exception 'bad_offset'; end if;
  -- only digits and phone punctuation: a phone search (fewer than 3 digits that matter, e.g. "+961" alone, matches nobody)
  if q ~ '^[0-9٠-٩۰-۹ +().-]*$' then q := ''; end if;
  return query
  with x as (
    select b.*, case when b.player_id is not null then 'player:' || b.player_id
                     else 'guest:' || lower(btrim(coalesce(b.guest_name, ''))) || '|' || coalesce(phone_digits(b.guest_phone), '') end as k,
           case when b.player_id is not null then 'player' else 'walk_in' end as kd,
           coalesce(p.name, b.guest_name) as nm, coalesce(p.phone, b.guest_phone) as ph
      from bookings b left join profiles p on p.id = b.player_id
     where b.club_id = p_club and b.status in ('confirmed', 'no_show', 'cancelled')
       and (b.player_id is not null or b.guest_name is not null)
       and not (b.player_id is null and b.source = 'app')             -- a closed account (0086: "Former player"): no person any more
       and b.customer_removed_at is null),                             -- WS2: a removed customer (closed account, guest request) neither
  g as (
    select x.k, min(x.kd) kd, max(x.nm) nm, max(x.ph) ph,
           (count(*) filter (where x.status in ('confirmed', 'no_show')))::int bk,
           (count(*) filter (where x.status = 'confirmed' and x.start_at > now()))::int up,
           (count(*) filter (where x.status = 'cancelled'))::int cx,
           (count(*) filter (where x.status = 'no_show'))::int ns,
           max(x.start_at) filter (where x.status in ('confirmed', 'no_show') and x.start_at <= now()) lv,
           min(x.start_at) filter (where x.status = 'confirmed' and x.start_at > now()) nv,
           coalesce(sum(range_minutes(x.period)) filter (where x.status in ('confirmed', 'no_show')), 0) bm,
           max(x.start_at) ord
      from x
     where everyone                                                           -- no search: everyone
        or (length(q) >= 1 and x.nm ilike like_term(q))
        or phone_matches(x.ph, qd)
     group by x.k)
  select g.k, g.kd, g.nm, g.ph, g.bk, g.up, g.cx, g.ns, g.lv, g.nv, g.bm, count(*) over ()
    from g
   order by g.ord desc nulls last, g.k
   offset coalesce(p_offset, 0)
   limit least(greatest(coalesce(p_limit, 50), 1), 200);
end $$;
revoke all on function club_customers(uuid, text, int, int) from public, anon;
grant execute on function club_customers(uuid, text, int, int) to authenticated;

-- One customer's bookings at this club (receptionist and up), upcoming first (soonest first), then the past (most
-- recent first), paged, with the attendance and the money as booking_money says (the same figures the desk's money day
-- shows a receptionist). p_customer is a customer_key from club_customers; a key with no booking at this club returns
-- nothing — never another club's bookings, never a person who did not book here.
-- WS3 (review of #435, round 2): paid, still owed and owed back are money history: a booking whose club day is outside
-- the caller's window (club_money_day_visible: a manager or receptionist, the last 93 club days) keeps its visit, its
-- attendance and its agreed price, and shows those three as NULL with money_hidden = true (the owner sees them).
drop function if exists club_customer_bookings(uuid, text, int, int);
create or replace function club_customer_bookings(p_club uuid, p_customer text, p_limit int default 30, p_offset int default 0)
returns table (booking_id uuid, court text, start_at timestamptz, end_at timestamptz, status text, source text,
               attendance text, price_cents bigint, paid_cents bigint, outstanding_cents bigint, refund_due_cents bigint,
               upcoming boolean, total_matches bigint, money_hidden boolean)
language plpgsql stable security definer set search_path = public as $$
declare kind text := split_part(coalesce(p_customer, ''), ':', 1); rest text := substr(coalesce(p_customer, ''), length(split_part(coalesce(p_customer, ''), ':', 1)) + 2);
        pid uuid; gname text; gdigits text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not club_member_rank_at_least(p_club, 1) then raise exception 'forbidden'; end if;   -- OD-3: a customer's money history, members only
  if coalesce(p_offset, 0) < 0 then raise exception 'bad_offset'; end if;
  if kind = 'player' then
    begin pid := rest::uuid; exception when others then raise exception 'bad_customer'; end;
  elsif kind = 'guest' and position('|' in rest) > 0 then
    gname := split_part(rest, '|', 1); gdigits := substr(rest, length(gname) + 2);
  else raise exception 'bad_customer'; end if;
  return query
  with x as (
    select b.*, k.name kname from bookings b join courts k on k.id = b.court_id
     where b.club_id = p_club and b.status in ('confirmed', 'no_show', 'cancelled')
       and ((pid is not null and b.player_id = pid)
         or (pid is null and b.player_id is null and lower(btrim(coalesce(b.guest_name, ''))) = gname
             and coalesce(phone_digits(b.guest_phone), '') = gdigits)))
  select x.id, x.kname, x.start_at, x.end_at, x.status::text, x.source::text,
         case when x.status = 'no_show' then 'no_show' when x.arrived_at is not null then 'arrived'
              when x.status = 'cancelled' then 'cancelled' when x.end_at <= now() then 'not_recorded' else 'upcoming' end,
         m.price_cents, case when x.vis then m.paid_cents end, case when x.vis then m.outstanding_cents end,
         case when x.vis then m.refund_due_cents end, x.start_at > now(), count(*) over (), not x.vis
    from (select x0.*, club_money_day_visible(p_club, (x0.start_at at time zone (select timezone from clubs where id = p_club))::date) vis
            from x x0) x
    cross join lateral booking_money(x.id) m
   order by (x.start_at > now()) desc, case when x.start_at > now() then x.start_at end asc, x.start_at desc, x.id
   offset coalesce(p_offset, 0)
   limit least(greatest(coalesce(p_limit, 30), 1), 100);
end $$;
revoke all on function club_customer_bookings(uuid, text, int, int) from public, anon;
grant execute on function club_customer_bookings(uuid, text, int, int) to authenticated;

-- Find (0142's club_find_bookings) with the same phone understanding; everything else unchanged.
create or replace function club_find_bookings(p_club uuid, p_search text, p_limit int default 30, p_offset int default 0,
                                              p_from date default null, p_to date default null)
returns table (booking_id uuid, court_id uuid, court_name text, start_at timestamptz, end_at timestamptz, status text, source text,
               name text, phone text, upcoming boolean, total_matches bigint)
language plpgsql stable security definer set search_path = public as $$
declare q text := btrim(coalesce(p_search, '')); qd text := phone_query(coalesce(p_search, ''));
        tz text; lo timestamptz; hi timestamptz;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not club_rank_at_least(p_club, 1) then raise exception 'forbidden'; end if;
  if (q ~ '^[0-9٠-٩۰-۹ +().-]*$' and length(qd) < 3) or (length(q) < 2 and length(qd) < 3) then raise exception 'search_too_short'; end if;
  if q ~ '^[0-9٠-٩۰-۹ +().-]*$' then q := ''; end if;
  if p_from is not null and p_to is not null and p_to < p_from then raise exception 'bad_range'; end if;
  if coalesce(p_offset, 0) < 0 then raise exception 'bad_offset'; end if;
  select timezone into tz from clubs where id = p_club;
  lo := greatest(now() - interval '93 days', case when p_from is not null then (p_from::timestamp at time zone tz) end);
  hi := case when p_to is not null then ((p_to + 1)::timestamp at time zone tz) end;
  return query
  with x as (
    select b.id, b.court_id, k.name kname, b.start_at, b.end_at, b.status::text st, b.source::text src,
           coalesce(p.name, b.guest_name) nm, coalesce(p.phone, b.guest_phone) ph, b.start_at > now() up
      from bookings b join courts k on k.id = b.court_id left join profiles p on p.id = b.player_id
     where b.club_id = p_club and b.status in ('confirmed', 'pending', 'no_show', 'cancelled')
       and b.start_at >= lo and (hi is null or b.start_at < hi)),
  m as (
    select x.* from x
     where (length(q) >= 2 and x.nm ilike like_term(q))
        or phone_matches(x.ph, qd))
  select m.id, m.court_id, m.kname, m.start_at, m.end_at, m.st, m.src, m.nm, m.ph, m.up, count(*) over ()
    from m
   order by m.up desc, case when m.up then m.start_at end asc, m.start_at desc, m.id
   offset coalesce(p_offset, 0)
   limit least(greatest(coalesce(p_limit, 30), 1), 100);
end $$;
revoke all on function club_find_bookings(uuid, text, int, int, date, date) from public, anon;
grant execute on function club_find_bookings(uuid, text, int, int, date, date) to authenticated;

-- ------------------------------------------------------------------ WS2: a walk-in guest's removal request
-- (review of #435, round 2). A customer with no app account cannot close an account; the 400-day note retention alone
-- does not answer a removal request. An owner or manager of the club (the club keeps its desk records), or MatchSlot
-- (privacy requests that reach the platform), removes ONE guest's identifying details at ONE club, on a written
-- request reference and reason:
--   the guest's name and phone on every one of their bookings there → 'Removed customer' / none; the bookings are
--   marked customer_removed_at (no new note can be added: 0145); their notes' text and the free-text reasons of their
--   ledger rows are erased (booking_privacy_erase, the only ledger change 0141 allows).
-- Kept: the bookings (court, times, status, source, price), every ledger amount, method, kind, timestamp, request id,
-- reversal link and drawer, and the audit rows. Refused while the guest has an upcoming booking (cancel it first) or
-- money open either way (collect, hand back or waive it first, with the owner): the accounting is settled before the
-- name goes. The request itself is recorded WITHOUT the name or phone (customer_removal_requests), and in the access log.
-- the access log learns the action (0153 repeats it in its own list, which extends this one)
alter table club_access_log drop constraint if exists club_access_log_action_check;
alter table club_access_log add constraint club_access_log_action_check check (action = any (array['invited', 'invitation_revoked',
  'accepted', 'confirmed', 'role_changed', 'removed', 'left', 'transfer_requested', 'transfer_accepted', 'transfer_approved',
  'transfer_refused', 'transfer_cancelled', 'transfer_expired', 'admin_access', 'owner_assigned', 'closed_account',
  'customer_details_removed']));
create table if not exists customer_removal_requests (
  id            bigint generated always as identity primary key,
  club_id       uuid not null references clubs(id),
  kind          text not null check (kind in ('guest')),
  reference     text not null check (length(btrim(reference)) between 1 and 120),
  reason        text not null check (length(btrim(reason)) between 1 and 500),
  processed_by  uuid not null,
  processed_at  timestamptz not null default clock_timestamp(),
  bookings      int not null,
  notes_erased  int not null,
  ledger_reasons_erased int not null,
  request_id    uuid not null unique
);
alter table customer_removal_requests enable row level security;
revoke all on customer_removal_requests from public, anon, authenticated;

create or replace function club_remove_guest_details(p_club uuid, p_customer text, p_reference text, p_reason text, p_request uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare kind text := split_part(coalesce(p_customer, ''), ':', 1); rest text := substr(coalesce(p_customer, ''), length(split_part(coalesce(p_customer, ''), ':', 1)) + 2);
        gname text; gdigits text; ids uuid[]; r record; nb int := 0; nn int := 0; nl int := 0; e jsonb; prev customer_removal_requests%rowtype;
        actor_rank text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if club_member_rank_at_least(p_club, 2) then actor_rank := case club_rank(p_club) when 3 then 'owner' else 'manager' end;
  elsif is_admin() and exists (select 1 from clubs where id = p_club) then actor_rank := 'admin';
  else raise exception 'forbidden'; end if;
  if p_request is null then raise exception 'request_required'; end if;
  select * into prev from customer_removal_requests where request_id = p_request;
  if found then
    if prev.club_id <> p_club or prev.processed_by <> auth.uid() then raise exception 'request_conflict'; end if;
    return jsonb_build_object('replayed', true, 'bookings', prev.bookings, 'notes_erased', prev.notes_erased, 'ledger_reasons_erased', prev.ledger_reasons_erased);
  end if;
  if kind = 'player' then raise exception 'use_account_deletion'; end if;   -- an app account: its own closure (0086)
  if not (kind = 'guest' and position('|' in rest) > 0) then raise exception 'bad_customer'; end if;
  gname := split_part(rest, '|', 1); gdigits := substr(rest, length(gname) + 2);
  if gname = '' or gname in ('former player', 'removed customer') then raise exception 'bad_customer'; end if;
  if coalesce(btrim(p_reference), '') = '' or coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  -- the guest's bookings at this club, locked (a note being added waits for this, or this waits for it: 0145)
  select array_agg(b.id order by b.id) into ids from (
    select b.id from bookings b
     where b.club_id = p_club and b.player_id is null and b.customer_removed_at is null
       and lower(btrim(coalesce(b.guest_name, ''))) = gname and coalesce(phone_digits(b.guest_phone), '') = gdigits
     order by b.id for no key update) b;
  if ids is null then raise exception 'not_found'; end if;
  if exists (select 1 from bookings b where b.id = any(ids) and b.status in ('confirmed', 'pending') and b.end_at > now()) then
    raise exception 'has_upcoming_bookings';
  end if;
  if exists (select 1 from unnest(ids) i cross join lateral booking_money(i) m where m.outstanding_cents > 0 or m.refund_due_cents > 0) then
    raise exception 'money_open';
  end if;
  for r in select unnest(ids) id loop
    update bookings set guest_name = 'Removed customer', guest_phone = null, customer_removed_at = clock_timestamp() where id = r.id;
    e := booking_privacy_erase(r.id);
    nb := nb + 1; nn := nn + (e->>'notes')::int; nl := nl + (e->>'ledger_reasons')::int;
  end loop;
  insert into customer_removal_requests (club_id, kind, reference, reason, processed_by, bookings, notes_erased, ledger_reasons_erased, request_id)
  values (p_club, 'guest', btrim(p_reference), btrim(p_reason), auth.uid(), nb, nn, nl, p_request);
  insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, reason)
  values (auth.uid(), actor_rank, p_club, null, 'customer_details_removed', null, null, 'privacy request ' || btrim(p_reference));
  return jsonb_build_object('replayed', false, 'bookings', nb, 'notes_erased', nn, 'ledger_reasons_erased', nl);
end $$;
revoke all on function club_remove_guest_details(uuid, text, text, text, uuid) from public, anon;
grant execute on function club_remove_guest_details(uuid, text, text, text, uuid) to authenticated;

-- the requests handled at one club (owner, manager; MatchSlot): when, by whom, what was erased; never the name
create or replace function club_removal_requests(p_club uuid)
returns table (processed_at timestamptz, processed_by_name text, reference text, reason text, bookings int, notes_erased int, ledger_reasons_erased int)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not (club_member_rank_at_least(p_club, 2) or is_admin()) then raise exception 'forbidden'; end if;
  return query select r.processed_at, staff_display_name(r.processed_by), r.reference, r.reason, r.bookings, r.notes_erased, r.ledger_reasons_erased
    from customer_removal_requests r where r.club_id = p_club order by r.processed_at desc, r.id desc limit 200;
end $$;
revoke all on function club_removal_requests(uuid) from public, anon;
grant execute on function club_removal_requests(uuid) to authenticated;
