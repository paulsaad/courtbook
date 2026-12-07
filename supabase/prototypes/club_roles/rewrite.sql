-- PROTOTYPE: rewrite every staff-gated function and policy to its minimum rank (docs/club/ARCHITECTURE.md §3).
-- Reads (stable functions, read-only volatile desk functions, policies): club_rank_at_least(club, n) — no lock.
-- Changes (volatile functions that write): club_can(club, n) — holds the caller's membership row FOR SHARE.
create temp table rank_map (fn text primary key, min_rank int not null, kind text not null check (kind in ('read', 'change')));
insert into rank_map values
  -- receptionist (1)
  ('club_booking_contacts', 1, 'read'), ('club_recent_guests', 1, 'read'), ('club_common_duration', 1, 'read'),
  ('club_courts_free_now', 1, 'read'), ('desk_walk_in_landed', 1, 'read'), ('desk_payment_states', 1, 'read'),
  ('desk_booking', 1, 'read'), ('desk_bookings', 1, 'read'), ('desk_cancelled_bookings', 1, 'read'), ('desk_occupancy', 1, 'read'),
  ('coach_availability', 1, 'read'), ('match_detail', 1, 'read'), ('club_visible_to_me', 1, 'read'), ('player_names', 1, 'read'),
  ('quote_move', 1, 'read'),
  ('staff_book', 1, 'change'), ('staff_block', 1, 'change'), ('mark_no_show', 1, 'change'), ('move_booking_priced', 1, 'change'),
  ('club_cancel_booking', 1, 'change'),
  -- manager (2)
  ('club_coach_requests', 2, 'read'), ('club_readiness', 2, 'read'), ('club_staff_list', 2, 'read'),
  ('close_club', 2, 'change'), ('set_club_base_prices', 2, 'change'), ('update_club_settings', 2, 'change'),
  ('set_club_contact', 2, 'change'), ('decide_coach_club', 2, 'change'),
  -- owner (3): money
  ('payments_summary', 3, 'read'), ('payments_list', 3, 'read'), ('refunds_due', 3, 'read'), ('club_balances', 3, 'read'),
  ('mark_refunded', 3, 'change');

do $$
declare r record; def text; n int; done int := 0;
begin
  for r in select p.oid, m.fn, m.min_rank, m.kind from rank_map m join pg_proc p on p.proname = m.fn
           join pg_namespace s on s.oid = p.pronamespace and s.nspname = 'public' loop
    def := pg_get_functiondef(r.oid);
    n := (select count(*) from regexp_matches(def, 'is_staff_of\(', 'g'));
    if n = 0 then continue; end if;                       -- an overload without a gate (e.g. the retired 5-arg move)
    def := regexp_replace(def, 'is_staff_of\(([a-z_.]+)\)',
             case r.kind when 'read' then 'club_rank_at_least(\1, ' else 'club_can(\1, ' end || r.min_rank || ')', 'g');
    if def ~ 'is_staff_of\(' then raise exception 'unrewritten gate left in %', r.fn; end if;
    execute def; done := done + 1;
    update rank_map set min_rank = -min_rank where fn = r.fn and min_rank > 0;   -- mark as rewritten at least once
  end loop;
  if exists (select 1 from rank_map where min_rank > 0) then
    raise exception 'no gate rewritten in: %', (select string_agg(fn, ', ') from rank_map where min_rank > 0);
  end if;
  raise notice 'rewrote % function bodies', done;
end $$;

-- set_club_venue and the media route: manager or owner, checked at the moment of the change
create or replace function assert_club_editor(p_club uuid) returns void language plpgsql volatile security definer set search_path = public as $$
begin perform require_club_rank(p_club, 2); end $$;

-- policies
do $$
declare r record; q text; w text; lvl int; sql text;
begin
  for r in select * from pg_policies where schemaname = 'public' and coalesce(qual, '') || coalesce(with_check, '') ~ 'is_staff_of' loop
    lvl := case r.tablename when 'club_payouts' then 3 when 'courts' then 2 when 'price_rules' then 2 when 'coach_clubs' then 2 else 1 end;
    q := regexp_replace(r.qual, 'is_staff_of\(([a-z_.]+)\)', 'club_rank_at_least(\1, ' || lvl || ')', 'g');
    w := regexp_replace(r.with_check, 'is_staff_of\(([a-z_.]+)\)', 'club_rank_at_least(\1, ' || lvl || ')', 'g');
    execute format('drop policy %I on %I', r.policyname, r.tablename);
    sql := format('create policy %I on %I as %s for %s to %s', r.policyname, r.tablename, r.permissive, r.cmd, array_to_string(r.roles, ', '));
    if q is not null then sql := sql || ' using (' || q || ')'; end if;
    if w is not null then sql := sql || ' with check (' || w || ')'; end if;
    execute sql;
  end loop;
end $$;
-- S5: two identical club_payouts read policies; keep one
drop policy if exists "club_payouts: admin read" on club_payouts;

-- the old helper must no longer grant anything that matters: every remaining caller is listed by test.sh
