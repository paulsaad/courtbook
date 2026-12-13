-- PROPOSAL G-17a (13 Dec; NOT a draft, NOT in the 0.9.0 manifest, applied by nothing but its own test): controlled late
-- entry of walk-ins played earlier the SAME club day, for after an outage longer than staff_book's 2-hour window
-- (0071 walk_in_too_old). Kept outside the release-critical security correction unless Paul approves it separately;
-- if approved it becomes its own draft after 0153 (promoted as 0150), with the manifest, stage plan and checks updated.
--
-- WHO: a manager or owner of the club (member only: no admin, no receptionist), membership row held FOR SHARE for the
--      call (club_member_can, with F-R1/R-2's bar: a closing or suspended account cannot).
-- WHEN: the booking's start is more than 2 hours ago (newer walk-ins use the normal desk path) and on the club's
--      CURRENT day in its own time zone; its end has passed. Nothing on an earlier day: the drawer of that day is closed.
-- CONFLICTS: the desk's own path: courts locked in the usual order, expired holds cleared, grid and opening hours
--      validated (assert_valid_court_slot), and the exclusion constraint (slot_taken) — a late entry can never overlap a
--      booking, hold or block, including one made meanwhile.
-- MONEY: the booking is priced by quote_price like any walk-in; payments are then recorded by the normal desk call
--      (record_reception_payment), which attributes them to today's club day and the recorder's open drawer: the cash
--      taken during the outage is in today's drawer, so today's reconciliation balances.
-- AUDIT: every entry writes club_access_log (action 'late_walk_in', actor, rank, booking ref, reason CODE from a fixed
--      list, the request id). No free text. A replay of the same request returns the same booking, once.
alter table club_access_log drop constraint if exists club_access_log_action_check;
alter table club_access_log add constraint club_access_log_action_check check (action = any (array['invited', 'invitation_revoked',
  'accepted', 'confirmed', 'role_changed', 'removed', 'left', 'transfer_requested', 'transfer_accepted', 'transfer_approved',
  'transfer_refused', 'transfer_cancelled', 'transfer_expired', 'admin_access', 'owner_assigned', 'closed_account',
  'club_approved', 'club_published', 'club_unpublished', 'customer_details_removed', 'text_redacted', 'drawer_closed_by_owner',
  'late_walk_in']));
create unique index if not exists club_access_log_late_walk_in_request on club_access_log (club_id, request_id) where action = 'late_walk_in';

create or replace function staff_book_late(p_club uuid, p_court uuid, p_start timestamptz, p_end timestamptz, p_name text,
                                           p_phone text, p_reason text, p_request uuid)
returns table (booking_id uuid, replayed boolean)
language plpgsql volatile security definer set search_path = public as $$
declare c clubs%rowtype; v_name text := nullif(btrim(coalesce(p_name, '')), ''); v_mins numeric; v_id uuid := gen_random_uuid();
        rk text; prev uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_request is null then raise exception 'request_required'; end if;
  if p_reason is null or p_reason not in ('outage', 'device_unavailable', 'network_unavailable') then raise exception 'bad_reason'; end if;
  if not club_member_can(p_club, 2) then raise exception 'forbidden'; end if;          -- manager or owner; F-R1/R-2 bar
  perform pg_advisory_xact_lock(hashtextextended('staff_book_late:' || p_club::text || ':' || p_request::text, 0));
  select l.ref into prev from club_access_log l where l.club_id = p_club and l.action = 'late_walk_in' and l.request_id = p_request;
  if found then
    if not exists (select 1 from bookings b where b.id = prev and b.court_id = p_court and b.start_at = p_start and b.end_at = p_end
                   and b.guest_name = v_name and b.created_by = auth.uid()) then raise exception 'request_conflict'; end if;
    return query select prev, true; return;
  end if;
  if v_name is null then raise exception 'name_required'; end if;
  if length(v_name) > 80 or length(coalesce(p_phone, '')) > 30 then raise exception 'too_long'; end if;
  select * into c from clubs where id = p_club and active;
  if not found then raise exception 'club_not_found'; end if;
  if not exists (select 1 from courts where id = p_court and club_id = p_club and active) then raise exception 'court_not_found'; end if;
  v_mins := extract(epoch from (p_end - p_start)) / 60;
  if v_mins < c.min_booking_minutes or v_mins > c.max_booking_minutes then raise exception 'bad_duration'; end if;
  if p_start >= now() - interval '2 hours' then raise exception 'use_walk_in'; end if;            -- the normal path covers it
  if p_end > now() then raise exception 'not_ended'; end if;
  if (p_start at time zone c.timezone)::date <> (now() at time zone c.timezone)::date then raise exception 'not_today'; end if;
  perform lock_courts(array[p_court]);
  perform expire_stale_holds(p_court);
  perform assert_valid_court_slot(p_club, p_court, p_start, p_end);
  begin
    insert into bookings (id, club_id, court_id, player_id, guest_name, guest_phone, start_at, end_at, status, source, created_by, price_usd, fee_usd)
    values (v_id, p_club, p_court, null, v_name, nullif(btrim(coalesce(p_phone, '')), ''), p_start, p_end, 'confirmed', 'staff',
            auth.uid(), quote_price(p_court, p_start, p_end), 0);
  exception when exclusion_violation then raise exception 'slot_taken';
  end;
  select role into rk from club_staff where club_id = p_club and profile_id = auth.uid();
  insert into club_access_log (actor, actor_rank, club_id, action, ref, reason, request_id)
  values (auth.uid(), rk, p_club, 'late_walk_in', v_id, p_reason, p_request);
  return query select v_id, false;
end $$;
revoke all on function staff_book_late(uuid, uuid, timestamptz, timestamptz, text, text, text, uuid) from public, anon;
grant execute on function staff_book_late(uuid, uuid, timestamptz, timestamptz, text, text, text, uuid) to authenticated;
