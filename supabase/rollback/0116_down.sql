-- Undo 0116 (coach reports, escalation). One transaction, separate approval. Refused once any coach report exists:
-- from then on, recovery is forward only (the reports are evidence and stay).
do $$ begin
  if exists (select 1 from reports where target_kind = 'coach') then raise exception 'coach reports exist: 0116 is forward only now'; end if;
end $$;
drop trigger if exists reports_coach_notice on reports;
drop trigger if exists reports_coach_escalated on reports;
drop function if exists coach_report_notice();
drop function if exists coach_report_escalated();
alter table reports drop constraint if exists reports_target_kind_check;
alter table reports add constraint reports_target_kind_check check (target_kind in ('message', 'player', 'game', 'feedback'));
-- report_content exactly as 0074 defines it
create or replace function report_content(p_kind text, p_target uuid, p_reason text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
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
  else
    raise exception 'bad_target';
  end if;
  insert into reports (reporter_id, target_kind, message_id, profile_id, match_id, target_key, reason, note, snapshot)
  values (me, p_kind, case when p_kind = 'message' then p_target end, who, game, p_target, p_reason, nullif(trim(p_note), ''), snap)
  on conflict (reporter_id, target_kind, target_key) where status = 'open' do nothing;
end $$;
