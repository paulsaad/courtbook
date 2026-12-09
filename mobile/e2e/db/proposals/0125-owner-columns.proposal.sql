-- PROPOSAL for Main (PR #294), not a migration of this repository: the five L4 readers of 0125 (e04b3d93) with the
-- owner and association columns CONTRACT-080 §1 requires (requested on #292 / #294). Identical bodies otherwise.
-- Used by the native harness as stage "0125fix" to prove the app reads them (bash mobile/e2e/db/matrix.sh with
-- STAGES="0125fix 0126fix"). Return types change, so each function is dropped and re-created.
drop function if exists my_booking(uuid);
create function my_booking(p_booking uuid)
returns table (id uuid, player_id uuid, club_id uuid, status text, start_at timestamptz, end_at timestamptz, hold_expires_at timestamptz,
               price_usd numeric, fee_usd numeric, currency text, club_name text, club_slug text, club_timezone text,
               club_cancel_cutoff_hours int, club_location_url text, club_payment_mode text, club_lat numeric,
               club_lng numeric, court_name text, court_sport text, game_id uuid)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return query
    select b.id, b.player_id, b.club_id, b.status::text, b.start_at, b.end_at, b.hold_expires_at, b.price_usd, b.fee_usd, b.currency,
           c.name, c.slug, c.timezone, c.cancel_cutoff_hours, c.location_url, c.payment_mode, c.lat, c.lng,
           ct.name, ct.sport::text,
           (select m.id from matches m where m.booking_id = b.id order by m.created_at desc limit 1)
      from bookings b
      join clubs c on c.id = b.club_id
      left join courts ct on ct.id = b.court_id
     where b.id = p_booking and b.player_id = auth.uid();
end $$;

drop function if exists my_postable_bookings();
create function my_postable_bookings()
returns table (id uuid, player_id uuid, club_id uuid, start_at timestamptz, end_at timestamptz, club_name text, club_timezone text,
               court_name text, court_sport text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return query
    select b.id, b.player_id, b.club_id, b.start_at, b.end_at, c.name, c.timezone, ct.name, ct.sport::text
      from bookings b
      join clubs c on c.id = b.club_id
      left join courts ct on ct.id = b.court_id
     where b.player_id = auth.uid() and b.status = 'confirmed' and b.start_at > now()
     order by b.start_at;
end $$;

drop function if exists my_booking_payment(uuid);
create function my_booking_payment(p_booking uuid)
returns table (id uuid, profile_id uuid, booking_id uuid, status text, total_usd numeric, currency text, kind text, provider text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return query
    select p.id, b.player_id, p.booking_id, p.status::text, p.total_usd, p.currency, p.kind, p.provider
      from payments p
      join bookings b on b.id = p.booking_id
     where b.id = p_booking and b.player_id = auth.uid();
end $$;

drop function if exists my_bookings_money(uuid[]);
create function my_bookings_money(p_ids uuid[])
returns table (id uuid, player_id uuid, price_usd numeric, fee_usd numeric, currency text, cancel_cutoff_hours int, payment_kind text,
               payment_status text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_ids is null or cardinality(p_ids) > 200 then raise exception 'bad_input'; end if;
  return query
    select b.id, b.player_id, b.price_usd, b.fee_usd, b.currency, c.cancel_cutoff_hours, p.kind, p.status::text
      from bookings b
      join clubs c on c.id = b.club_id
      left join payments p on p.booking_id = b.id
     where b.id = any(p_ids) and b.player_id = auth.uid();
end $$;

drop function if exists my_booking_by_token(uuid);
create function my_booking_by_token(p_token uuid)
returns table (id uuid, player_id uuid, status text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return query
    select b.id, b.player_id, b.status::text from bookings b where b.client_token = p_token and b.player_id = auth.uid();
end $$;

revoke all on function my_booking(uuid), my_postable_bookings(), my_booking_payment(uuid), my_bookings_money(uuid[]), my_booking_by_token(uuid) from public, anon;
grant execute on function my_booking(uuid), my_postable_bookings(), my_booking_payment(uuid), my_bookings_money(uuid[]), my_booking_by_token(uuid) to authenticated;
