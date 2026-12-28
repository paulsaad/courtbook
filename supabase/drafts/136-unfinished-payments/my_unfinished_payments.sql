-- DRAFT (Main, 28 Dec): NOT numbered, applied nowhere, in no release. For payment recovery in the app (aux/132, P1-1):
-- before the app clears a damaged payment record it must know every booking of this player that money may still reach.
-- my_agenda never lists a held booking and my_active_hold lists one, unexpired; this lists them all:
--   'held'       the booking is still pending (its hold may have run out without being swept yet);
--   'unsettled'  the booking is no longer pending, but a payment attempt has no final answer from the provider
--                (provider_final_at is null): a late payment can still arrive. A list of pending bookings misses these.
-- Owner only (auth.uid()), no parameter, no limit: the app must never take a cut-off list for a complete one.
create or replace function my_unfinished_payments()
returns table (booking_id uuid, booking_status text, start_at timestamptz, end_at timestamptz, payment_id uuid, state text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return query
    select b.id, b.status::text, b.start_at, b.end_at, p.id, case when b.status = 'pending' then 'held' else 'unsettled' end
      from bookings b left join payments p on p.booking_id = b.id and p.profile_id = auth.uid()
     where b.player_id = auth.uid()
       and (b.status = 'pending'
            or exists (select 1 from payment_attempts a where a.payment_id = p.id and a.provider_final_at is null))
     order by b.created_at desc;
end $$;
revoke all on function my_unfinished_payments() from public, anon;
grant execute on function my_unfinished_payments() to authenticated;
