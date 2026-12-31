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
-- 13 Dec (review of #441 at 84c9c0d6): the rule itself works on DIGITS, so that club_customers' grouped path, which
-- normalises each distinct stored number once, applies the very same rule (phone_digits_match) and not a copy of it.
create or replace function phone_digits_match(p_digits text, p_query_digits text) returns boolean language sql immutable as $$
  select coalesce(length(p_query_digits) >= 3 and starts_with(coalesce(p_digits, ''), p_query_digits), false)
$$;
revoke all on function phone_digits_match(text, text) from public, anon;
grant execute on function phone_digits_match(text, text) to authenticated;
create or replace function phone_matches(p_stored text, p_query_digits text) returns boolean language sql immutable as $$
  select phone_digits_match(phone_digits(coalesce(p_stored, '')), p_query_digits)
$$;
revoke all on function phone_matches(text, text) from public, anon;
grant execute on function phone_matches(text, text) to authenticated;

-- a name search term with LIKE's wildcards escaped (a '%' or '_' typed by the desk is a character, not a wildcard)
create or replace function like_term(p text) returns text language sql immutable strict as $$
  select '%' || replace(replace(replace(btrim(p), '\', '\\'), '%', '\%'), '_', '\_') || '%'
$$;
revoke all on function like_term(text) from public, anon, authenticated;

-- F-A1 (13 Dec): customer lists with phone numbers read by a platform admin who is NOT a member of the club. D-A1 keeps
-- admin reads (support), but: (1) every such read is recorded in admin_support_access, as the desk calendar's reads are
-- (0125 m1_admin_support), and (2) phones are masked to their last 3 digits, and a walk-in's customer key (which carries
-- the phone's digits) is replaced by an opaque one. Members (any rank) see exactly what they saw before. An admin who is
-- also a member of that club is a member here. Nothing new is granted to anyone.
-- Review of #458 (13 Dec), so that a hidden number cannot be rebuilt:
--  * no phone search for such an admin: a search made only of digits is refused (phone_search_members_only), and digits
--    inside a mixed search are ignored (name only). A prefix search answered "is there a customer whose number starts
--    with …" one digit at a time; even an exact-number search with the last 3 digits shown leaves about 1,000 guesses
--    for a Lebanese number. Members keep the phone search unchanged.
--  * the customer key is the row's position in the answer ('masked:<n>'), not a hash: md5(name|digits) could be
--    recomputed from the returned name and a guessed number. Ties in the order are broken by md5 of the key instead of
--    the key itself (the key's text order would compare the digits).
--  * club_recent_guests gives such an admin no phone at all (the walk-in form copies a suggestion's phone into a new
--    booking: a masked one would be stored); desk_bookings and desk_booking (0125's calendar reads) mask it.
alter table admin_support_access drop constraint if exists admin_support_access_action_check;
alter table admin_support_access add constraint admin_support_access_action_check check (action in (
  'admin_booking_summary', 'desk_bookings', 'desk_cancelled_bookings', 'desk_occupancy', 'desk_booking', 'desk_payment_states',
  'club_cancel_booking', 'club_customers', 'club_find_bookings', 'club_booking_contacts', 'club_recent_guests'));
-- true = mask for this caller (and the read is recorded); false = a member of the club. Callers have checked access first.
-- p_booking: the booking a single-booking read concerns (desk_booking), recorded as 0125 recorded it.
create or replace function admin_customer_read(p_club uuid, p_action text, p_booking uuid default null) returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  if not club_powers_barred(auth.uid())
     and exists (select 1 from club_staff where club_id = p_club and profile_id = auth.uid()) then return false; end if;
  perform m1_admin_support(p_action, p_club, p_booking);
  return true;
end $$;
revoke all on function admin_customer_read(uuid, text, uuid) from public, anon, authenticated;
create or replace function mask_phone(p text) returns text language sql immutable set search_path = public as $$
  select case when p is null then null when length(regexp_replace(p, '\D', '', 'g')) <= 3 then '•••'
              else '•••' || right(regexp_replace(p, '\D', '', 'g'), 3) end $$;
revoke all on function mask_phone(text) from public, anon, authenticated;

-- The customer list. Same answer columns as 0142, plus total_matches (all matches before paging); p_offset pages it.
-- Order is stable across pages: most recent booking first, then the customer key.
drop function if exists club_customers(uuid, text, int);
create or replace function club_customers(p_club uuid, p_search text default null, p_limit int default 50, p_offset int default 0)
returns table (customer_key text, kind text, name text, phone text, bookings int, upcoming int, cancelled int, no_shows int,
               last_visit timestamptz, next_visit timestamptz, booked_min numeric, total_matches bigint)
language plpgsql volatile security definer set search_path = public as $$
declare q text := btrim(coalesce(p_search, '')); qd text := phone_query(coalesce(p_search, ''));
        everyone boolean := btrim(coalesce(p_search, '')) = ''; masked boolean;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not club_rank_at_least(p_club, 1) then raise exception 'forbidden'; end if;
  if coalesce(p_offset, 0) < 0 then raise exception 'bad_offset'; end if;
  masked := admin_customer_read(p_club, 'club_customers');   -- F-A1
  if masked then                                               -- F-A1 (review of #458): no phone search, no digits
    if q <> '' and q ~ '^[0-9٠-٩۰-۹ +().-]*$' then raise exception 'phone_search_members_only'; end if;
    qd := '';
  end if;
  -- only digits and phone punctuation: a phone search (fewer than 3 digits that matter, e.g. "+961" alone, matches nobody)
  if q ~ '^[0-9٠-٩۰-۹ +().-]*$' then q := ''; end if;
  -- 13 Dec (performance; the same answer, proved row for row by supabase/tests/club090/customers_equivalence.sh):
  -- normalising a stored phone costs a few regular expressions; doing it for every booking made the full list and the
  -- phone searches of a 64,000-booking club take 0.4-0.55 s. The full list and a pure phone search (q emptied above)
  -- take the grouped path below: bookings are first summed per player / guest name / stored phone, and each DISTINCT
  -- stored phone is then normalised once. Any search with letters keeps the reviewed row path unchanged (its name
  -- filter is cheap and leaves few rows to key).
  if not everyone and (length(q) >= 1 or length(qd) < 3) then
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
  select case when masked then 'masked:' || row_number() over (order by g.ord desc nulls last, md5(g.k)) else g.k end,
         g.kd, g.nm, case when masked then mask_phone(g.ph) else g.ph end,
         g.bk, g.up, g.cx, g.ns, g.lv, g.nv, g.bm, count(*) over ()
    from g
   order by g.ord desc nulls last, case when masked then md5(g.k) else g.k end
   offset coalesce(p_offset, 0)
   limit least(greatest(coalesce(p_limit, 50), 1), 200);
    return;
  end if;
  return query
  with x as (
    -- stage 1: one row per (player, guest name as typed up to case and outer spaces, stored phone): the counts are sums
    -- over these, the name and phone maxima of maxima, so nothing is lost, and no phone is normalised yet
    select b.player_id, lower(btrim(coalesce(b.guest_name, ''))) gname,
           max(coalesce(p.name, b.guest_name)) nm, max(coalesce(p.phone, b.guest_phone)) ph,
           (count(*) filter (where b.status in ('confirmed', 'no_show')))::int bk,
           (count(*) filter (where b.status = 'confirmed' and b.start_at > now()))::int up,
           (count(*) filter (where b.status = 'cancelled'))::int cx,
           (count(*) filter (where b.status = 'no_show'))::int ns,
           max(b.start_at) filter (where b.status in ('confirmed', 'no_show') and b.start_at <= now()) lv,
           min(b.start_at) filter (where b.status = 'confirmed' and b.start_at > now()) nv,
           coalesce(sum(range_minutes(b.period)) filter (where b.status in ('confirmed', 'no_show')), 0) bm,
           max(b.start_at) ord
      from bookings b left join profiles p on p.id = b.player_id
     where b.club_id = p_club and b.status in ('confirmed', 'no_show', 'cancelled')
       and (b.player_id is not null or b.guest_name is not null)
       and not (b.player_id is null and b.source = 'app')             -- a closed account (0086: "Former player"): no person any more
       and b.customer_removed_at is null                               -- WS2: a removed customer (closed account, guest request) neither
     group by b.player_id, lower(btrim(coalesce(b.guest_name, ''))), b.guest_phone),
  pd as materialized (select s.ph, phone_digits(s.ph) d from (select distinct x.ph from x where x.ph is not null) s),  -- once per distinct phone
  y as (
    -- stage 2: d = phone_digits(coalesce(ph, '')), '' for no phone. A walk-in's ph IS its stored guest_phone (no account),
    -- so the key's coalesce(phone_digits(guest_phone), '') is d; a player's ph is the account's phone or the booking's
    select x.*, coalesce(pd.d, '') d from x left join pd on pd.ph = x.ph
     where everyone                                                            -- no search: everyone
        or phone_digits_match(pd.d, qd)),                                        -- = phone_matches(ph, qd): the same rule, on digits
  g as (
    -- stage 3: one row per customer
    select case when y.player_id is not null then 'player:' || y.player_id else 'guest:' || y.gname || '|' || y.d end k,
           case when bool_or(y.player_id is not null) then 'player' else 'walk_in' end kd,
           max(y.nm) nm, max(y.ph) ph, sum(y.bk)::int bk, sum(y.up)::int up, sum(y.cx)::int cx, sum(y.ns)::int ns,
           max(y.lv) lv, min(y.nv) nv, sum(y.bm) bm, max(y.ord) ord
      from y group by 1)
  select case when masked then 'masked:' || row_number() over (order by g.ord desc nulls last, md5(g.k)) else g.k end,
         g.kd, g.nm, case when masked then mask_phone(g.ph) else g.ph end,
         g.bk, g.up, g.cx, g.ns, g.lv, g.nv, g.bm, count(*) over ()
    from g
   order by g.ord desc nulls last, case when masked then md5(g.k) else g.k end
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
language plpgsql volatile security definer set search_path = public as $$
declare q text := btrim(coalesce(p_search, '')); qd text := phone_query(coalesce(p_search, ''));
        tz text; lo timestamptz; hi timestamptz; masked boolean;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not club_rank_at_least(p_club, 1) then raise exception 'forbidden'; end if;
  if (q ~ '^[0-9٠-٩۰-۹ +().-]*$' and length(qd) < 3) or (length(q) < 2 and length(qd) < 3) then raise exception 'search_too_short'; end if;
  if q ~ '^[0-9٠-٩۰-۹ +().-]*$' then q := ''; end if;
  if p_from is not null and p_to is not null and p_to < p_from then raise exception 'bad_range'; end if;
  if coalesce(p_offset, 0) < 0 then raise exception 'bad_offset'; end if;
  masked := admin_customer_read(p_club, 'club_find_bookings');   -- F-A1
  if masked then                                                    -- F-A1 (review of #458): no phone search, no digits
    if qd <> '' and btrim(coalesce(p_search, '')) ~ '^[0-9٠-٩۰-۹ +().-]*$' then raise exception 'phone_search_members_only'; end if;
    qd := '';
  end if;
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
  select m.id, m.court_id, m.kname, m.start_at, m.end_at, m.st, m.src, m.nm, case when masked then mask_phone(m.ph) else m.ph end,
         m.up, count(*) over ()
    from m
   order by m.up desc, case when m.up then m.start_at end asc, m.start_at desc, m.id
   offset coalesce(p_offset, 0)
   limit least(greatest(coalesce(p_limit, 30), 1), 100);
end $$;
revoke all on function club_find_bookings(uuid, text, int, int, date, date) from public, anon;
grant execute on function club_find_bookings(uuid, text, int, int, date, date) to authenticated;

-- ------------------------------------------------------------------ a walk-in guest's removal request
-- (review of #435 round 2; corrected in campaign IV, WS1–WS3). A customer with no app account cannot close an account;
-- the 400-day note retention alone does not answer a removal request.
--
-- IDENTITY (WS1): bookings are selected EXPLICITLY, one by one, by the member handling the request (the Customers page
-- lists the visits with a checkbox each). Nothing is ever expanded by name or phone: two unrelated people with the same
-- name and no phone, a family sharing one phone, a typo, a changed number or the same person at another club are never
-- merged by this function. Every selected booking must be this club's, a walk-in (an app account closes itself: 0086),
-- not removed already, not still ahead, and have no money open either way.
-- WHO: an owner or manager of the club (membership row held FOR SHARE until commit: a demotion, a removal or an owner
-- transfer waits for this, never cuts it in half), or MatchSlot (its admin row held FOR SHARE the same way).
-- WHAT goes: on each selected booking the name → 'Removed customer', the phone, the notes' text and the free-text
-- reasons of its ledger rows (booking_privacy_erase, 0145; the ledger's one allowed change). From then on: no new note
-- (0145 customer_removed), no ledger reason outside the reviewed list (0145 club_ledger_reason_after_removal).
-- WHAT stays: the bookings (court, times, status, source, price), every ledger amount, method, kind, timestamp, request
-- id, reversal link and drawer, and the audit rows.
-- AUDIT TEXT (WS3): no free text at all. The request records a reason CODE from a fixed list and a reference the
-- database makes itself (RR-<date>-<number>), the selected booking ids, who and when; the access log carries the
-- reference only. The member writes the reference on their paper or e-mail trail, never the person's name here.
alter table club_access_log drop constraint if exists club_access_log_action_check;
alter table club_access_log add constraint club_access_log_action_check check (action = any (array['invited', 'invitation_revoked',
  'accepted', 'confirmed', 'role_changed', 'removed', 'left', 'transfer_requested', 'transfer_accepted', 'transfer_approved',
  'transfer_refused', 'transfer_cancelled', 'transfer_expired', 'admin_access', 'owner_assigned', 'closed_account',
  'customer_details_removed', 'text_redacted', 'drawer_closed_by_owner']));
create or replace function removal_reason_codes() returns text[] language sql immutable as $$
  select array['asked_at_desk', 'asked_by_phone', 'asked_by_email', 'asked_through_matchslot', 'legal_request'] $$;
create or replace function removal_identity_codes() returns text[] language sql immutable as $$
  select array['seen_in_person', 'called_back_on_booking_phone', 'reply_from_known_email', 'verified_legal_request'] $$;
revoke all on function removal_identity_codes() from public, anon, authenticated;
create table if not exists customer_removal_requests (
  id            bigint generated always as identity primary key,
  club_id       uuid not null references clubs(id),
  reference     text not null unique,
  reason_code   text not null check (reason_code = any (removal_reason_codes())),
  -- Paul's P4 (12 Dec): how the person asking was verified to be the person on the ticked bookings (a code)
  identity_check text not null check (identity_check = any (removal_identity_codes())),
  processed_by  uuid not null,
  processed_by_rank text not null check (processed_by_rank in ('owner', 'manager', 'admin')),
  processed_at  timestamptz not null default clock_timestamp(),
  booking_ids   uuid[] not null check (cardinality(booking_ids) between 1 and 200),
  notes_erased  int not null,
  ledger_reasons_erased int not null,
  request_id    uuid not null unique
);
alter table customer_removal_requests enable row level security;
revoke all on customer_removal_requests from public, anon, authenticated;

drop function if exists club_remove_guest_details(uuid, uuid[], text, uuid);
create or replace function club_remove_guest_details(p_club uuid, p_bookings uuid[], p_reason text, p_identity text, p_request uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rank_ text; ids uuid[]; n int; b record; nn int := 0; nl int := 0; e jsonb;
        prev customer_removal_requests%rowtype; ref text; rid bigint;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_request is null then raise exception 'request_required'; end if;
  -- authorization, held until commit (FOR SHARE): a member's own row, or MatchSlot's admin row
  if club_member_can(p_club, 2) then
    rank_ := case club_rank(p_club) when 3 then 'owner' else 'manager' end;
  elsif exists (select 1 from profiles where id = me and 'admin' = any(roles) for share) and exists (select 1 from clubs where id = p_club) then
    rank_ := 'admin';
  else raise exception 'forbidden'; end if;
  select * into prev from customer_removal_requests where request_id = p_request;
  if found then   -- the same request again (a lost response): its first answer, only for the same club, person and selection
    if prev.club_id <> p_club or prev.processed_by <> me
       or prev.booking_ids <> (select array_agg(distinct x order by x) from unnest(p_bookings) x) then raise exception 'request_conflict'; end if;
    return jsonb_build_object('replayed', true, 'reference', prev.reference, 'bookings', cardinality(prev.booking_ids),
                              'notes_erased', prev.notes_erased, 'ledger_reasons_erased', prev.ledger_reasons_erased);
  end if;
  if p_reason is null or not (p_reason = any (removal_reason_codes())) then raise exception 'bad_removal_reason'; end if;
  if p_identity is null or not (p_identity = any (removal_identity_codes())) then raise exception 'identity_not_verified'; end if;
  select array_agg(distinct x order by x) into ids from unnest(p_bookings) x where x is not null;
  n := coalesce(cardinality(ids), 0);
  if n = 0 or n > 200 or n <> coalesce(cardinality(p_bookings), 0) then raise exception 'bad_selection'; end if;
  -- the selected bookings, locked in id order (a note, a payment, a correction, a cancellation or a move of one of them
  -- waits for this, or this waits for it)
  perform 1 from bookings where id = any(ids) order by id for no key update;
  -- the same request sent twice at once: the second waited on the bookings; the first has committed: its answer
  select * into prev from customer_removal_requests where request_id = p_request;
  if found then
    if prev.club_id <> p_club or prev.processed_by <> me or prev.booking_ids <> ids then raise exception 'request_conflict'; end if;
    return jsonb_build_object('replayed', true, 'reference', prev.reference, 'bookings', cardinality(prev.booking_ids),
                              'notes_erased', prev.notes_erased, 'ledger_reasons_erased', prev.ledger_reasons_erased);
  end if;
  if (select count(*) from bookings where id = any(ids) and club_id = p_club) <> n then raise exception 'not_found'; end if;
  for b in select * from bookings where id = any(ids) order by id loop
    if b.player_id is not null or b.source = 'app' then raise exception 'use_account_deletion'; end if;
    if b.customer_removed_at is not null then raise exception 'already_removed'; end if;
    if b.status in ('confirmed', 'pending') and b.end_at > now() then raise exception 'has_upcoming_bookings'; end if;
  end loop;
  if exists (select 1 from unnest(ids) i cross join lateral booking_money(i) m where m.outstanding_cents > 0 or m.refund_due_cents > 0) then
    raise exception 'money_open';
  end if;
  for b in select id from bookings where id = any(ids) order by id loop
    update bookings set guest_name = 'Removed customer', guest_phone = null, customer_removed_at = clock_timestamp() where id = b.id;
    e := booking_privacy_erase(b.id);
    nn := nn + (e->>'notes')::int; nl := nl + (e->>'ledger_reasons')::int;
  end loop;
  insert into customer_removal_requests (club_id, reference, reason_code, identity_check, processed_by, processed_by_rank, booking_ids, notes_erased, ledger_reasons_erased, request_id)
  values (p_club, 'RR-pending-' || p_request, p_reason, p_identity, me, rank_, ids, nn, nl, p_request) returning id into rid;
  ref := 'RR-' || to_char(now() at time zone 'Asia/Beirut', 'YYYYMMDD') || '-' || rid;
  update customer_removal_requests set reference = ref where id = rid;
  insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, reason)
  values (me, rank_, p_club, null, 'customer_details_removed', null, null, ref);
  return jsonb_build_object('replayed', false, 'reference', ref, 'bookings', n, 'notes_erased', nn, 'ledger_reasons_erased', nl);
end $$;
revoke all on function club_remove_guest_details(uuid, uuid[], text, text, uuid) from public, anon;
grant execute on function club_remove_guest_details(uuid, uuid[], text, text, uuid) to authenticated;

-- the requests handled at one club (owner, manager; MatchSlot): reference, reason code, who, when, counts; never a name
drop function if exists club_removal_requests(uuid);   -- P4: + identity_check (a new answer column)
create or replace function club_removal_requests(p_club uuid)
returns table (processed_at timestamptz, processed_by_name text, reference text, reason_code text, identity_check text, bookings int, notes_erased int, ledger_reasons_erased int)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not (club_member_rank_at_least(p_club, 2) or is_admin()) then raise exception 'forbidden'; end if;
  return query select r.processed_at, staff_display_name(r.processed_by), r.reference, r.reason_code, r.identity_check, cardinality(r.booking_ids), r.notes_erased, r.ledger_reasons_erased
    from customer_removal_requests r where r.club_id = p_club order by r.processed_at desc, r.id desc limit 200;
end $$;
revoke all on function club_removal_requests(uuid) from public, anon;
grant execute on function club_removal_requests(uuid) to authenticated;

-- WS3: the free text that may hold a person's identity by mistake (a drawer difference note, a ledger reason, an
-- access-log reason) can be replaced by '[removed on request]' by an owner of the club or by MatchSlot, one item at a
-- time, recorded in the access log (action text_redacted, the item's kind and id only). The append-only triggers allow
-- exactly that change under the privacy flag, nothing else (0140, 0141).
create or replace function club_redact_text(p_club uuid, p_kind text, p_id text, p_request uuid)
returns text language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rank_ text; n int;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_request is null then raise exception 'request_required'; end if;
  if club_member_can(p_club, 3) then rank_ := 'owner';
  elsif exists (select 1 from profiles where id = me and 'admin' = any(roles) for share) then rank_ := 'admin';
  else raise exception 'forbidden'; end if;
  if exists (select 1 from club_access_log where club_id = p_club and action = 'text_redacted' and request_id = p_request) then return 'replayed'; end if;
  perform set_config('club090.privacy_redaction', 'on', true);
  if p_kind = 'ledger_reason' then
    update club_ledger set reason = '[removed on request]' where id = p_id::bigint and club_id = p_club and reason is not null and reason <> '[removed on request]';
  elsif p_kind = 'drawer_note' then
    update cash_sessions set difference_note = '[removed on request]' where id = p_id::uuid and club_id = p_club and difference_note is not null and difference_note <> '[removed on request]';
  elsif p_kind = 'access_log_reason' then
    update club_access_log set reason = '[removed on request]' where id = p_id::bigint and club_id = p_club and reason is not null and reason <> '[removed on request]';
  else raise exception 'bad_kind'; end if;
  get diagnostics n = row_count;
  perform set_config('club090.privacy_redaction', 'off', true);
  if n = 0 then raise exception 'not_found'; end if;
  insert into club_access_log (actor, actor_rank, club_id, subject, action, reason, request_id)
  values (me, rank_, p_club, null, 'text_redacted', p_kind || ' ' || p_id, p_request);
  return 'redacted';
end $$;
revoke all on function club_redact_text(uuid, text, text, uuid) from public, anon;
grant execute on function club_redact_text(uuid, text, text, uuid) to authenticated;

-- F-A1 (13 Dec): the desk's two 0.8.0 contact reads (0048, 0047), same access and answers for members; for a platform
-- admin who is not a member: recorded and phones masked (recent guests: no phone, see above). Access: 0140's rank gate,
-- club_rank_at_least(club, 1), which already admits an admin. Review of #458: the "or is_admin()" that 0140's rewrite
-- carried over from 0.8.0 is gone (0140 now drops it too): it let an admin past the gate's other conditions, the retired
-- device-test fixture among them.
create or replace function club_booking_contacts(p_club uuid, p_bookings uuid[])
returns table (booking_id uuid, name text, phone text)
language plpgsql volatile security definer set search_path = public as $$
declare masked boolean;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not club_rank_at_least(p_club, 1) then raise exception 'forbidden'; end if;   -- 0140's rank gate
  if cardinality(p_bookings) > 500 then raise exception 'too_long'; end if;
  masked := admin_customer_read(p_club, 'club_booking_contacts');
  return query
    select b.id, coalesce(b.guest_name, p.name), case when masked then mask_phone(coalesce(b.guest_phone, p.phone)) else coalesce(b.guest_phone, p.phone) end
    from bookings b
    left join profiles p on p.id = b.player_id
    where b.club_id = p_club and b.id = any (p_bookings);
end $$;
revoke execute on function club_booking_contacts(uuid, uuid[]) from public, anon;
grant execute on function club_booking_contacts(uuid, uuid[]) to authenticated;
create or replace function club_recent_guests(p_club uuid, p_query text default null)
returns table (name text, phone text, last_at timestamptz)
language plpgsql volatile security definer set search_path = public as $$
declare masked boolean;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not club_rank_at_least(p_club, 1) then raise exception 'forbidden'; end if;   -- 0140's rank gate
  masked := admin_customer_read(p_club, 'club_recent_guests');
  return query
    select b.guest_name, case when masked then null else b.guest_phone end, max(b.start_at)
    from bookings b
    where b.club_id = p_club and b.guest_name is not null
      and b.status in ('confirmed', 'no_show')
      and (p_query is null or btrim(p_query) = '' or b.guest_name ilike '%' || btrim(p_query) || '%')
    group by b.guest_name, case when masked then null else b.guest_phone end
    order by max(b.start_at) desc
    limit 8;
end $$;
revoke execute on function club_recent_guests(uuid, text) from public, anon;
grant execute on function club_recent_guests(uuid, text) to authenticated;

-- F-A1 (review of #458): 0125's two desk calendar reads, as 0140 rewrote them (rank gate unchanged), with the walk-in's
-- phone masked for a platform admin who is not a member. The read is recorded exactly as 0125 recorded it (desk_booking:
-- with the booking), now only once the gate has admitted the caller. Members see what they saw before.
create or replace function desk_bookings(p_club uuid, p_from timestamptz, p_to timestamptz, p_court uuid default null)
returns table (id uuid, court_id uuid, player_id uuid, guest_name text, guest_phone text, start_at timestamptz,
               end_at timestamptz, status text, source text, credit_tx_id uuid, price_usd numeric, fee_usd numeric,
               hold_expires_at timestamptz, cancelled_at timestamptz)
language plpgsql volatile security definer set search_path = public as $$
declare masked boolean;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_club is null or not club_rank_at_least(p_club, 1) then raise exception 'forbidden'; end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '8 days' then
    raise exception 'bad_input';
  end if;
  masked := admin_customer_read(p_club, 'desk_bookings');
  return query
    select b.id, b.court_id, b.player_id, b.guest_name, case when masked then mask_phone(b.guest_phone) else b.guest_phone end,
           b.start_at, b.end_at, b.status::text,
           b.source::text, b.credit_tx_id, b.price_usd, b.fee_usd, b.hold_expires_at, b.cancelled_at
      from bookings b
     where b.club_id = p_club and b.court_id is not null and (p_court is null or b.court_id = p_court)
       and b.start_at < p_to and b.end_at > p_from
       and (b.status = 'confirmed' or (b.status = 'pending' and b.hold_expires_at > now()))
     order by b.start_at;
end $$;
revoke all on function desk_bookings(uuid, timestamptz, timestamptz, uuid) from public, anon;
grant execute on function desk_bookings(uuid, timestamptz, timestamptz, uuid) to authenticated;
create or replace function desk_booking(p_booking uuid)
returns table (id uuid, court_id uuid, player_id uuid, guest_name text, guest_phone text, start_at timestamptz,
               end_at timestamptz, status text, source text, credit_tx_id uuid, price_usd numeric, fee_usd numeric,
               hold_expires_at timestamptz, cancelled_at timestamptz)
language plpgsql volatile security definer set search_path = public as $$
declare c uuid; masked boolean;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select b.club_id into c from bookings b where b.id = p_booking;
  if c is null or not club_rank_at_least(c, 1) then return; end if;   -- no row, as before
  masked := admin_customer_read(c, 'desk_booking', p_booking);
  return query
    select b.id, b.court_id, b.player_id, b.guest_name, case when masked then mask_phone(b.guest_phone) else b.guest_phone end,
           b.start_at, b.end_at, b.status::text,
           b.source::text, b.credit_tx_id, b.price_usd, b.fee_usd, b.hold_expires_at, b.cancelled_at
      from bookings b
     where b.id = p_booking;
end $$;
revoke all on function desk_booking(uuid) from public, anon;
grant execute on function desk_booking(uuid) to authenticated;
