-- DRAFT (Main, 28-29 Dec): NOT numbered, applied nowhere, in no release (not A, not B). For payment recovery in the app
-- (aux/132, P1-1): before a damaged payment record is cleared, the app must know every booking of this player that money
-- may still reach, or whose money is not explained.
--
-- Contract. Read-only; owner = auth.uid(); no parameter (nobody else can be named); no limit (never a cut-off list);
-- signed out: raises not_authenticated. One row per booking, newest first. `state`:
--   held          the booking is pending (its hold may have run out without being swept yet);
--   unsettled     not pending, but an attempt has no final answer from the provider (provider_final_at is null): a late
--                 payment can still arrive;
--   refund_due    money was taken and is owed back: the payment, or one of its charges (a duplicate, a late one);
--   inconsistent  what is recorded can't be explained: a pending booking without its payment row, or whose payment says
--                 paid; a succeeded attempt whose payment is not paid, refund_due or refunded (unless the booking ended and
--                 that charge is recorded as owed back); a payment marked paid
--                 on an expired booking; a pending payment on a booking that is not pending; a failed or expired one on a
--                 confirmed booking; a payment that
--                 names another payer (nothing of it is then shown).
-- uncertain_until: until when an unanswered attempt blocks another payment (its start + payment_uncertainty_window(), as in
-- my_payment_state); after it the row is still 'unsettled', and the server no longer refuses a new payment because of it.
-- The first that applies, in the order inconsistent, held, unsettled, refund_due. Settled bookings are not listed.
-- The caller's rule: an empty list means "nothing recorded" ONLY when the call succeeded; an error, or a state it does
-- not know, is uncertain, never "no payment".
create or replace function my_unfinished_payments()
returns table (booking_id uuid, booking_status text, start_at timestamptz, end_at timestamptz, hold_expires_at timestamptz,
               payment_id uuid, payment_status text, state text, attempts_total integer, attempts_open integer,
               attempts_unanswered integer, last_attempt_status text, last_attempt_at timestamptz, uncertain_until timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return query
    select x.id, x.bs, x.s, x.e, x.hx, x.pid, x.ps, x.st, x.n, x.n_open, x.n_un, x.last_s, x.last_at, x.unc
      from (
        select b.id, b.status::text bs, b.start_at s, b.end_at e, b.hold_expires_at hx, b.created_at made,
               case when mine.ok then p.id end pid, case when mine.ok then p.status::text end ps,
               case when mine.ok then coalesce(a.n, 0) else 0 end n, case when mine.ok then coalesce(a.n_open, 0) else 0 end n_open,
               case when mine.ok then coalesce(a.n_un, 0) else 0 end n_un, case when mine.ok then a.last_s end last_s, case when mine.ok then a.last_at end last_at, case when mine.ok then a.unc end unc,
               case
                 when p.id is not null and not mine.ok then 'inconsistent'
                 when b.status = 'pending' and (p.id is null or p.status in ('paid', 'refund_due', 'refunded')) then 'inconsistent'
                 when a.n_ok > 0 and p.status not in ('paid', 'refund_due', 'refunded') and (b.status = 'pending' or not mine.owed) then 'inconsistent'
                 when p.status = 'paid' and b.status = 'expired' then 'inconsistent'
                 when p.status = 'pending' and b.status <> 'pending' then 'inconsistent'
                 when b.status in ('confirmed', 'no_show') and p.status in ('failed', 'expired') then 'inconsistent'
                 when b.status = 'pending' then 'held'
                 when a.n_un > 0 then 'unsettled'
                 when p.status = 'refund_due' or mine.owed then 'refund_due'
               end st
          from bookings b
          left join payments p on p.booking_id = b.id
          cross join lateral (select p.profile_id is not distinct from auth.uid() ok,
                              exists (select 1 from fee_charges f where f.payment_id = p.id and f.disposition = 'refund_due') owed) mine
          left join lateral (
            select count(*)::int n, count(*) filter (where t.status in ('starting', 'open'))::int n_open,
                   count(*) filter (where t.provider_final_at is null)::int n_un, count(*) filter (where t.status = 'succeeded')::int n_ok,
                   (array_agg(t.status order by t.attempt_no desc))[1] last_s, max(t.created_at) last_at,
                   max(t.created_at) filter (where t.provider_final_at is null) + payment_uncertainty_window() unc
              from payment_attempts t where t.payment_id = p.id) a on true
         where b.player_id = auth.uid()) x
     where x.st is not null
     order by x.made desc, x.id;
end $$;
revoke all on function my_unfinished_payments() from public, anon;
grant execute on function my_unfinished_payments() to authenticated;
