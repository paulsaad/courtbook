-- 0116 (5 Dec, launch readiness): players can report a coach; admins are told at once; a safety concern escalates an
-- open ordinary report. Re-runnable. Checks: supabase/live/reports_0116_*.sql. Undo: supabase/rollback/0116_down.sql
-- (only while no coach report exists; afterwards forward only).
-- Before this, a coach could be reported only as a 'player' with whom the reporter shared a game, and lessons are
-- arranged outside the app (WhatsApp), so in practice a coach could not be reported at all.
--   1. reports.target_kind accepts 'coach'; report_content(p_kind 'coach', p_target = coaches.id) files it. The report
--      names the coach's account (profile_id), so the existing admin actions apply: suspend the account, or switch the
--      coach listing off (coaches.active; admins may already update it under RLS).
--   2. every admin gets an Activity notice: always for a safety concern (reason 'danger'); otherwise one unread at a
--      time. Fixed text, no names.
--   3. (review 5 Dec) the coach must be VISIBLE to the reporter, as the directory shows it (RLS "coaches: read listed or
--      own"): an active listing approved by at least one club, or the reporter is an admin. report_content is SECURITY
--      DEFINER, so the rule is enforced inside it; an unlisted coach answers not_found, exactly like an unknown id.
--   4. (review 5 Dec) escalation: a reporter who already has an OPEN ordinary report on the same target and now reports
--      a safety concern ('danger') is no longer silently ignored (the one-open-report rule used to drop it). The open
--      report becomes 'danger', the new note is kept with the old one, and for a coach every admin is told at once.
--      Every other duplicate is still ignored, as before.
-- report_content keeps every other branch exactly as 0074 defines it (copied, then the 'coach' branch and the
-- escalation added).

alter table reports drop constraint if exists reports_target_kind_check;
alter table reports add constraint reports_target_kind_check check (target_kind in ('message', 'player', 'game', 'feedback', 'coach'));

create or replace function report_content(p_kind text, p_target uuid, p_reason text, p_note text DEFAULT NULL::text)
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

create or replace function coach_report_notice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.target_kind = 'coach' then
    insert into notifications (profile_id, kind, match_id, body, text_free)
    select a.id, 'coach_reported', null,
           case when new.reason = 'danger' then 'A coach was reported for a safety concern. Open Reports now.'
                else 'A coach was reported. Open Reports to review it.' end, true
      from profiles a
     where 'admin' = any (a.roles) and a.id <> new.profile_id
       and (new.reason = 'danger' or not exists (select 1 from notifications n where n.profile_id = a.id and n.kind = 'coach_reported' and n.read_at is null));
  end if;
  return null;
end $$;
revoke all on function coach_report_notice() from public, anon, authenticated;
drop trigger if exists reports_coach_notice on reports;
create trigger reports_coach_notice after insert on reports for each row execute function coach_report_notice();

-- escalation of an open coach report to a safety concern: every admin is told at once
create or replace function coach_report_escalated() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.target_kind = 'coach' and new.reason = 'danger' and old.reason is distinct from 'danger' then
    insert into notifications (profile_id, kind, match_id, body, text_free)
    select a.id, 'coach_reported', null, 'A coach was reported for a safety concern. Open Reports now.', true
      from profiles a where 'admin' = any (a.roles) and a.id <> new.profile_id;
  end if;
  return null;
end $$;
revoke all on function coach_report_escalated() from public, anon, authenticated;
drop trigger if exists reports_coach_escalated on reports;
create trigger reports_coach_escalated after update of reason on reports for each row execute function coach_report_escalated();
