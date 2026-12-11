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
       and not (b.player_id is null and b.source = 'app')),            -- a closed account (0086: "Former player"): no person any more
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
create or replace function club_customer_bookings(p_club uuid, p_customer text, p_limit int default 30, p_offset int default 0)
returns table (booking_id uuid, court text, start_at timestamptz, end_at timestamptz, status text, source text,
               attendance text, price_cents bigint, paid_cents bigint, outstanding_cents bigint, refund_due_cents bigint,
               upcoming boolean, total_matches bigint)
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
         m.price_cents, m.paid_cents, m.outstanding_cents, m.refund_due_cents, x.start_at > now(), count(*) over ()
    from x cross join lateral booking_money(x.id) m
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
