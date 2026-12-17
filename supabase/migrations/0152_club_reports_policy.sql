-- 0152 "Report this club" and the booking-policy bound (Main, 16 Dec). After 0150 and 0151; before the stage's final
-- hardening (0153).
-- (a) Paul's decision 6: "Report this club" in 0.9.0, website and app, through the existing moderation workflow.
-- (b) Independent review, booking-policy verification (supabase/tests/club090/booking_policy.sh P10): a club's free
--     cancellation cut-off had no upper bound in the database (only >= 0), so an owner could save 500 h, and with a
--     14-day booking window every cancellation would then be owed, while the set-up check (0148) says 0-168 h. The
--     database now refuses more than 168 h (7 days), the same bound the set-up check and the website state.
--  * reports may target a club ('club'): the same table, the same admin reports page, the same resolve / dismiss / legal
--    hold / retention rules as every other report; an admin hides a club from its admin page (admin_set_club_published);
--  * report_content (the stage's body, read from the built database) gains one branch; everything else is unchanged,
--    including its signature and grants (create or replace keeps them). The preflight checks the body's md5 first.
--  * admin_report_clubs(uuid[]) (new, admin only): the admin page opens a reported club by the report's club id.

alter table clubs drop constraint if exists clubs_cancel_cutoff_hours_max;
alter table clubs add constraint clubs_cancel_cutoff_hours_max check (cancel_cutoff_hours <= 168);

alter table reports drop constraint if exists reports_target_kind_check;
alter table reports add constraint reports_target_kind_check
  check (target_kind in ('message', 'player', 'game', 'feedback', 'coach', 'club'));

CREATE OR REPLACE FUNCTION public.report_content(p_kind text, p_target uuid, p_reason text, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := auth.uid(); msg match_messages%rowtype; who uuid; game uuid; snap text;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_reason not in ('spam', 'abuse', 'inappropriate', 'danger', 'other') then raise exception 'bad_reason'; end if;
  if char_length(coalesce(p_note, '')) > 500 then raise exception 'note_too_long'; end if;
  if p_kind = 'message' then
    select * into msg from match_messages where id = p_target;
    -- the reporter must be able to read it: a member of that game's chat
    if not found or not exists (select 1 from matches m where m.id = msg.match_id and m.organizer_id = me)
       and not exists (select 1 from match_players mp where mp.match_id = msg.match_id and mp.profile_id = me and mp.status = 'accepted') then
      raise exception 'not_found';
    end if;
    if msg.profile_id = me then raise exception 'bad_target'; end if;
    who := msg.profile_id; game := msg.match_id; snap := msg.body;
  elsif p_kind = 'player' then
    if p_target = me then raise exception 'bad_target'; end if;
    -- only someone the reporter has met through a game (organiser, player or request, either side)
    select m.id into game from matches m
      where (m.organizer_id = me or exists (select 1 from match_players a where a.match_id = m.id and a.profile_id = me))
        and (m.organizer_id = p_target or exists (select 1 from match_players b where b.match_id = m.id and b.profile_id = p_target))
      order by m.start_at desc limit 1;
    if game is null then raise exception 'not_found'; end if;
    who := p_target; snap := (select name from profiles where id = p_target);
  elsif p_kind = 'game' then
    select m.id, m.organizer_id, coalesce(m.note, '') into game, who, snap from matches m
      where m.id = p_target and (m.status = 'open' or m.organizer_id = me
        or exists (select 1 from match_players mp where mp.match_id = m.id and mp.profile_id = me));
    if game is null then raise exception 'not_found'; end if;
    if who = me then raise exception 'bad_target'; end if;
  elsif p_kind = 'coach' then
    -- any signed-in player may report a coach they can see in the directory (no shared game needed: lessons are
    -- arranged outside the app); never their own coach profile
    select c.profile_id, left(coalesce(p.name, 'Coach') || coalesce(' · ' || c.bio, ''), 500) into who, snap
      from coaches c left join profiles p on p.id = c.profile_id where c.id = p_target;
    if who is null then raise exception 'not_found'; end if;
    if who = me then raise exception 'bad_target'; end if;
    -- only a coach the reporter can see: listed (active and approved by a club), or the reporter is an admin
    if not is_admin() and not exists (select 1 from coaches c where c.id = p_target and c.active
                                        and exists (select 1 from coach_clubs cc where cc.coach_id = c.id and cc.status = 'approved')) then
      raise exception 'not_found';
    end if;
  elsif p_kind = 'club' then
    -- 0152 (Paul, 16 Dec): "Report this club", on the website and in the app. A club a player can see (published, not
    -- retired); never by its own staff. The report names no person (a club is not a player): profile_id stays empty.
    -- The snapshot keeps what the reporter saw, with the club's address on MatchSlot for the admin.
    select left(c.name || ' · /club/' || c.slug || coalesce(' · ' || nullif(btrim(c.description), ''), ''), 500) into snap
      from clubs c where c.id = p_target and c.active and c.fixture_retired_at is null;
    if snap is null then raise exception 'not_found'; end if;
    if exists (select 1 from club_staff where club_id = p_target and profile_id = me) then raise exception 'bad_target'; end if;
    who := null;
  else
    raise exception 'bad_target';
  end if;
  insert into reports (reporter_id, target_kind, message_id, profile_id, match_id, target_key, reason, note, snapshot)
  values (me, p_kind, case when p_kind = 'message' then p_target end, who, game, p_target, p_reason, nullif(trim(p_note), ''), snap)
  on conflict (reporter_id, target_kind, target_key) where status = 'open' do update
    set reason = 'danger',
        note = left(concat_ws(' | ', reports.note, excluded.note), 1000)
    where excluded.reason = 'danger' and reports.reason <> 'danger';   -- escalation only; any other repeat changes nothing
end $function$;

-- (c) the admin reports page reaches a reported club through the report's own club id (target_key), never by reading
--     the report's text. admin_reports is left exactly as it is (changing its result columns would stop 0074 from
--     being re-applied, a property the core suite pins for 0041-0135); one admin-only lookup is added beside it, in
--     the pattern of admin_report_state: for the given reports, the club each club report names, by id, and its slug
--     now (a renamed club is still found). Signed in only; it checks club_app_admin() itself (an admin who is not
--     suspended or closing), like 0150's admin functions.
create function admin_report_clubs(p_reports uuid[])
 returns table(report_id uuid, club_id uuid, club_slug text)
 language plpgsql stable security definer set search_path to 'public'
as $function$
begin
  if not club_app_admin() then raise exception 'forbidden'; end if;   -- N-2: a suspended or closing admin is refused (as 0150)
  return query
  select r.id, c.id, c.slug
  from reports r join clubs c on c.id = r.target_key
  where r.target_kind = 'club' and r.id = any (p_reports);
end $function$;
revoke all on function admin_report_clubs(uuid[]) from public, anon, authenticated, service_role;
grant execute on function admin_report_clubs(uuid[]) to authenticated, service_role;


-- closing check: report_content is still callable when signed in only, and accepts 'club'
do $$
begin
  if has_function_privilege('anon', 'report_content(text,uuid,text,text)', 'execute')
     or not has_function_privilege('authenticated', 'report_content(text,uuid,text,text)', 'execute') then
    raise exception '0152: report_content grants changed';
  end if;
  if (select prosrc from pg_proc where oid = 'report_content(text,uuid,text,text)'::regprocedure) not like '%p_kind = ''club''%' then
    raise exception '0152: report_content has no club branch';
  end if;
  if has_function_privilege('anon', 'admin_report_clubs(uuid[])', 'execute') or not has_function_privilege('authenticated', 'admin_report_clubs(uuid[])', 'execute')
     or not has_function_privilege('service_role', 'admin_report_clubs(uuid[])', 'execute') then
    raise exception '0152: admin_report_clubs grants wrong';
  end if;
end $$;
