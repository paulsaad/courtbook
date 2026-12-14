-- Aux trial on ee395cb8 (13 Dec): my_clubs asks club_powers_barred like the other club helpers
create or replace function my_clubs()
returns table (club_id uuid, slug text, name text, role text, rank int, timezone text, payment_mode text, published boolean, is_demo boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.slug, c.name, s.role, rank_of(s.role), c.timezone, c.payment_mode::text, c.active, c.is_demo
    from club_staff s join clubs c on c.id = s.club_id
   where s.profile_id = auth.uid() and not club_powers_barred(auth.uid())
   order by c.name
$$;
