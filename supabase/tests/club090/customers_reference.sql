-- The club_customers of draft 0151 as reviewed on 12 Dec (#441 at 539bbe90), FROZEN as the reference for
-- customers_equivalence.sh: the 13 Dec performance change must give the same answer, row for row. Not a migration.
create or replace function club_customers_reference(p_club uuid, p_search text default null, p_limit int default 50, p_offset int default 0)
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
revoke all on function club_customers_reference(uuid, text, int, int) from public, anon;
grant execute on function club_customers_reference(uuid, text, int, int) to authenticated;
