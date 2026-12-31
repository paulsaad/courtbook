-- Undo 0104: the three functions exactly as 0072/0074/0077 left them (the word CourtBook back). Text only, no data.
-- Refuses nothing and loses nothing: no table, row or grant is touched.

CREATE OR REPLACE FUNCTION public.push_text(p_notification uuid, OUT title text, OUT body text)
 RETURNS record
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare n notifications%rowtype; m record; g text; who text; ct text;
begin
  select * into n from notifications where id = p_notification;
  if not found then return; end if;
  select x.sport::text as sport, x.start_at, x.organizer_id, x.booking_id, k.timezone, coalesce(t.name_en, k.name) as place
    into m from matches x join clubs k on k.id = x.club_id left join towns t on t.id = k.town_id where x.id = n.match_id;
  if m is null then title := 'CourtBook'; body := 'Open CourtBook for details.'; return; end if;
  g := m.sport || ', ' || to_char(m.start_at at time zone coalesce(m.timezone, 'Asia/Beirut'), 'Dy HH24:MI');
  who := coalesce((select name from profiles where id = n.actor_id), 'A player');
  case n.kind
    when 'join_request' then title := 'New request'; body := who || ' asked to join your ' || replace(g, ', ', ' game, ') || '.';
    when 'player_joined' then title := 'Player joined'; body := who || ' joined your ' || replace(g, ', ', ' game, ') || '.';
    when 'join_accepted' then title := 'You''re in'; body := 'Your ' || replace(g, ', ', ' game, ') || ' at ' || m.place || '.';
    when 'join_declined' then title := 'Request not accepted'; body := 'Your request for ' || g || '.';
    when 'player_left' then title := 'Player left'; body := 'A player left your ' || replace(g, ', ', ' game, ') || '.';
    when 'match_cancelled' then title := 'Game cancelled'; body := initcap(g) || ' at ' || m.place || ' was cancelled.';
    when 'match_message' then title := 'New message'; body := 'In your ' || replace(g, ', ', ' game, ') || '.';
    when 'booking_moved' then title := 'Court time changed';
      body := 'Your ' || m.sport || ' game now starts at ' || to_char(m.start_at at time zone coalesce(m.timezone, 'Asia/Beirut'), 'HH24:MI') || '.';
    when 'booking_unlinked' then title := 'Court booking cancelled';
      body := case when n.profile_id = m.organizer_id then 'Choose what to do with your ' || replace(g, ', ', ' game, ') || '.'
                   else initcap(g) || ': joining is paused until the organiser decides.' end;
    when 'court_resolved' then title := 'Game update';
      select c.name into ct from bookings b join courts c on c.id = b.court_id where b.id = m.booking_id;
      body := case when ct is not null then 'Your ' || m.sport || ' game is now at ' || m.place || ', ' || ct || ', '
                     || to_char(m.start_at at time zone coalesce(m.timezone, 'Asia/Beirut'), 'Dy HH24:MI') || '.'
                   else initcap(g) || ' goes ahead. No court is booked through CourtBook — the organiser is arranging it.' end;
    when 'player_removed' then title := 'Removed from a game'; body := 'The organiser removed you from ' || g || '.';
    when 'match_full_waiting' then title := 'Game full'; body := 'You''re on the waiting list for ' || g || '.';
    else title := 'CourtBook'; body := 'Open CourtBook for details.';
  end case;
end $function$;

CREATE OR REPLACE FUNCTION public.resolve_court(p_match uuid, p_booking uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare m matches%rowtype; b bookings%rowtype; v_court_sport sport; n int; r record; msg text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  perform assert_active();             -- M3-S: a suspended account makes no game changes
  select * into m from matches where id = p_match for update;
  if not found then raise exception 'not_found'; end if;
  if m.organizer_id <> auth.uid() and not is_admin() then raise exception 'forbidden'; end if;
  if m.status = 'cancelled' then raise exception 'match_cancelled'; end if;
  if m.court_lost_at is null then raise exception 'court_not_lost'; end if;
  if coalesce(m.end_at, m.start_at + interval '3 hours') <= now() then raise exception 'match_over'; end if;
  if p_booking is not null then
    select * into b from bookings where id = p_booking and player_id = m.organizer_id for update;
    if not found or b.status <> 'confirmed' then raise exception 'booking_not_found'; end if;
    if b.start_at <= now() then raise exception 'slot_in_past'; end if;
    select sport into v_court_sport from courts where id = b.court_id;
    if v_court_sport is not null and v_court_sport <> m.sport then raise exception 'sport_mismatch'; end if;
    if exists (select 1 from matches where booking_id = p_booking and status <> 'cancelled') then raise exception 'booking_already_posted'; end if;
    update matches set booking_id = b.id, club_id = b.club_id, start_at = b.start_at, end_at = b.end_at where id = p_match;
    msg := 'The organizer linked a new court booking to your match — check the time and court';
  else
    msg := 'Your match goes ahead. No court is booked through CourtBook — the organizer is arranging it';
  end if;
  select count(*) into n from match_players where match_id = p_match and status = 'accepted';
  update matches set court_lost_at = null,
    status = case when m.closed_reason = 'no_court' then (case when n >= m.players_needed then 'closed' else 'open' end)::match_status else m.status end,
    closed_reason = case when m.closed_reason = 'no_court' then (case when n >= m.players_needed then 'full' end) else m.closed_reason end,
    closed_at = case when m.closed_reason = 'no_court' then (case when n >= m.players_needed then now() end) else m.closed_at end
  where id = p_match;
  for r in select profile_id from match_players where match_id = p_match and status in ('accepted', 'pending') loop
    perform notify(r.profile_id, 'court_resolved', p_match, msg);
  end loop;
exception when unique_violation then
  raise exception 'booking_already_posted';
end $function$;

CREATE OR REPLACE FUNCTION public.blocks_direct_insert_refused()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if current_user in ('authenticated', 'anon') then
    -- shown as written by pages from before this change (their error list has no entry for it)
    raise exception 'CourtBook has been updated. Reload the page, then block the time again.'
      using errcode = '42501';
  end if;
  return new;
end $function$;
