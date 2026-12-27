-- DRAFT (not staged; Paul's M18, 27 Dec): notification text in the phone's language. Would follow S17 (and S18 if
-- approved); its number is given when it is staged.
-- Today every lock-screen text is one of six fixed English sentences (push_text, D10: no names, no content, no times),
-- whatever language the app shows. This draft keeps exactly those six meanings and adds their Arabic:
--   * push_devices.lang ('en' | 'ar', default 'en'): the language the app on THAT phone shows; set by the app with
--     set_push_language(installation, lang) after it registers, and again whenever the person changes language. Only the
--     device's own account can set it; an unknown value is refused.
--   * push_text(kind, grouped, lang): the same six sentences, in Arabic for 'ar' (Paul's wording, 28 Dec: «لديك رسالة جديدة»,
--     «لديك تحديث بشأن حجزك», «لديك تحديث بشأن مباراتك», «لديك تحديث بشأن درسك»; grouped chat and account in the same voice).
--   * claim_push_work passes the device's language; nothing else in the payload changes (no new data, no content).
-- Older apps never call set_push_language: their phones stay 'en' (today's behaviour).
alter table push_devices add column if not exists lang text not null default 'en';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'push_devices_lang_check') then
    alter table push_devices add constraint push_devices_lang_check check (lang in ('en', 'ar'));
  end if;
end $$;

create or replace function push_text(p_kind text, p_grouped boolean, p_lang text) returns text
language sql immutable set search_path = public as $$
  select case when p_lang = 'ar' then
    case
      when p_kind = 'chat' and p_grouped then 'لديك رسائل جديدة.'
      when p_kind = 'chat' then 'لديك رسالة جديدة.'
      when push_category(p_kind) = 'messages' then 'لديك رسالة جديدة.'
      when push_category(p_kind) = 'games' then 'لديك تحديث بشأن مباراتك.'
      when push_category(p_kind) = 'bookings' then 'لديك تحديث بشأن حجزك.'
      when push_category(p_kind) = 'account' then 'لديك تحديث بشأن حسابك.'
      when push_category(p_kind) = 'lessons' then 'لديك تحديث بشأن درسك.'
    end
  else push_text(p_kind, p_grouped) end;
$$;
revoke all on function push_text(text, boolean, text) from public, anon, authenticated;

create or replace function set_push_language(p_installation uuid, p_lang text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_lang is null or p_lang not in ('en', 'ar') then raise exception 'invalid_language'; end if;
  update push_devices set lang = p_lang where installation = p_installation and profile_id = auth.uid();
  return found;   -- false: not this account's device (nothing changed, nothing revealed)
end $$;
revoke all on function set_push_language(uuid, text) from public, anon;
grant execute on function set_push_language(uuid, text) to authenticated;

CREATE OR REPLACE FUNCTION public.claim_push_work(p_limit integer DEFAULT 100)
 RETURNS TABLE(job_id bigint, token text, platform text, title text, body text, data jsonb, ttl integer, collapse text, badge integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET lock_timeout TO '1s'
AS $function$
declare j record; d push_devices%rowtype; n notifications%rowtype; why text; cnt int; newg bigint; u record; pref push_settings%rowtype;
  ch push_token_challenges%rowtype;
begin
  if not push_delivery_on() then return; end if;   -- PUSH-OFF: nothing is handed to any sender while delivery is off
  for j in
    select * from push_outbox o
     where o.status = 'pending' and o.next_attempt_at <= now() and o.not_before <= now()
       and (o.claimed_until is null or o.claimed_until < now())
     order by o.kind = 'r' desc, o.id
     limit greatest(1, least(coalesce(p_limit, 100), 500))
     for update skip locked
  loop
    why := null;
    select * into d from push_devices where installation = j.installation;
    select * into pref from push_settings where profile_id = j.profile_id;
    if not found then pref.messages := true; pref.games := true; pref.bookings := true; pref.lessons := true; end if;
    ch := null;
    if j.kind = 'v' then select * into ch from push_token_challenges where id = j.challenge; end if;
    if d.installation is null or d.profile_id <> j.profile_id then why := 'not_owner';
    -- 0135 (P-801): nothing but its own challenge reaches an installation whose token is not proven
    elsif j.kind <> 'v' and not d.token_proven then why := 'unproven';
    elsif j.kind = 'v' and (ch.id is null or ch.confirmed_at is not null) then why := 'gone';
    elsif j.kind = 'v' and (ch.expires_at <= now() or ch.installation <> d.installation or ch.token <> d.token or ch.profile_id <> j.profile_id) then why := 'expired';
    elsif d.disabled_at is not null then why := 'device_disabled';
    elsif d.last_seen <= now() - interval '30 days' then why := 'lease_expired';
    elsif not push_session_exists(d.session_id) then why := 'session_gone';
    elsif push_account_closing(j.profile_id) then why := 'closing';
    elsif exists (select 1 from account_suspensions s where s.profile_id = j.profile_id) then why := 'suspended';
    elsif j.created_at < now() - interval '24 hours' and j.kind <> 'r' then why := 'expired';
    elsif j.kind = 'n' then
      select * into n from notifications where id = j.notice_id;
      if n.id is null then why := 'gone';
      elsif n.profile_id <> j.profile_id then why := 'not_owner';
      elsif n.read_at is not null then why := 'read';
      elsif n.rev <> j.rev then why := 'newer_rev';
      elsif (push_category(n.kind) = 'games' and not pref.games) or (push_category(n.kind) = 'bookings' and not pref.bookings) or (push_category(n.kind) = 'lessons' and not pref.lessons) or (push_category(n.kind) = 'messages' and not pref.messages) then why := 'preference';
      elsif n.actor_id is not null and exists (select 1 from player_blocks b where (b.blocker_id = n.profile_id and b.blocked_id = n.actor_id)
                                                                             or (b.blocker_id = n.actor_id and b.blocked_id = n.profile_id)) then why := 'blocked';
      elsif n.match_id is not null and exists (select 1 from match_hidden h where h.match_id = n.match_id and h.profile_id = n.profile_id) then why := 'hidden';
      elsif n.match_id is not null and push_category(n.kind) = 'games' and not exists (
              select 1 from matches m where m.id = n.match_id
                and (m.organizer_id = n.profile_id or exists (select 1 from match_players mp where mp.match_id = m.id and mp.profile_id = n.profile_id))) then why := 'not_member';
      end if;
    elsif j.kind = 'c' then
      if not pref.messages then why := 'preference';
      elsif not conversation_access(j.match_id, j.profile_id) then why := 'no_access';
      else
        select * into u from push_chat_unread(j.match_id, j.profile_id);
        if u.top_seq is null or u.top_seq < j.seq then why := 'read';
        elsif u.top_seq > j.seq and not exists (select 1 from push_outbox o where o.installation = j.installation and o.kind = 'c' and o.match_id = j.match_id and o.seq = u.top_seq) then
          update push_outbox set seq = u.top_seq where id = j.id;   -- the trailing send carries the latest
          j.seq := u.top_seq;
        end if;
      end if;
    end if;
    if why is not null then
      update push_outbox set status = 'skipped', skip_reason = why, claimed_until = null where id = j.id;
      continue;
    end if;
    update push_outbox set claimed_until = now() + interval '2 minutes', attempts = attempts + 1 where id = j.id;
    job_id := j.id; token := d.token; platform := d.platform; collapse := null; badge := null;
    if j.kind = 'v' then
      -- 0135: a data-only challenge to the token: the claiming installation and the nonce, nothing else; short-lived
      title := null; body := null; ttl := 600; badge := null;
      data := jsonb_build_object('v', 1, 't', 'v', 'i', ch.installation, 'n', ch.nonce);
    elsif j.kind = 'r' then
      title := null; body := null; ttl := 0;
      badge := j.badge;
      data := jsonb_build_object('v', 1, 't', 'r', 'p', j.profile_id, 'g', j.g, 'badge', j.badge, 'clear', coalesce(j.clear, '[]'::jsonb));
    else
      -- the badge an alert carries is computed now, with a fresh generation (iOS applies it even when closed)
      cnt := push_unread_count(j.profile_id);
      insert into push_accounts as a (profile_id, g) values (j.profile_id, 1) on conflict (profile_id) do update set g = a.g + 1 returning g into newg;
      update push_devices set badge_sent = cnt, g_sent = newg where installation = d.installation;
      badge := cnt; title := 'MatchSlot'; ttl := 86400;
      if j.kind = 'n' then
        body := push_text(n.kind, false, d.lang);
        collapse := 'n:' || n.id;
        data := jsonb_strip_nulls(jsonb_build_object('v', 1, 't', 'n', 'id', n.id, 'r', n.rev, 'k', n.kind, 'b', n.booking_id, 'm', n.match_id, 'a', n.application_id, 'c', n.club_id, 'l', n.lesson_id, 'ca', n.coach_application_id, 'p', j.profile_id, 'g', newg));
      else
        body := push_text('chat', coalesce(u.n, 1) > 1, d.lang);
        collapse := 'c:' || j.match_id;
        data := jsonb_build_object('v', 1, 't', 'c', 'm', j.match_id, 's', j.seq, 'p', j.profile_id, 'g', newg);
      end if;
    end if;
    return next;
  end loop;
end $function$

;
revoke all on function claim_push_work(integer) from public, anon, authenticated;
