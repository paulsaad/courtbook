-- 0169 (DRAFT, 22 Dec, Main; NOT in any stage, NOT applied anywhere): the language a person reads MatchSlot in, so the
-- few texts the server sends outside the app (the six fixed push texts, notice e-mails, the club-application decision
-- e-mail) can be sent in Arabic.
--
--   * profiles.language: 'en', 'ar' or null (never chosen: English). Set only by the person, through set_my_language:
--     the website's language switch when signed in, the app's Profile → Language (Aux). Never inferred.
--   * push_languages(tokens), notice_languages(notification ids): for the server's senders only (service role). The
--     senders keep English when Arabic is not offered on that server (NEXT_PUBLIC_LOCALES), when the call fails, or
--     when the answer is missing: a send never waits for, or fails because of, the language.
--   * No change to claim_push_work, claim_notifications_to_email or any existing function: the senders ask separately.
--
-- Client functions: +1 (set_my_language). The two lookups are not callable by signed-in or anonymous accounts.
alter table profiles add column if not exists language text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_language_check') then
    alter table profiles add constraint profiles_language_check check (language in ('en', 'ar'));
  end if;
end $$;

create or replace function set_my_language(p_language text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'forbidden'; end if;
  if p_language is not null and p_language not in ('en', 'ar') then raise exception 'language_invalid'; end if;
  update profiles set language = p_language where id = auth.uid();
end $$;
revoke all on function set_my_language(text) from public, anon;
grant execute on function set_my_language(text) to authenticated;

create or replace function push_languages(p_tokens text[]) returns table (token text, language text)
language sql stable security definer set search_path = public, pg_temp as $$
  select d.token, p.language from push_devices d join profiles p on p.id = d.profile_id
   where d.token = any(p_tokens) and p.language is not null
$$;
revoke all on function push_languages(text[]) from public, anon, authenticated;
grant execute on function push_languages(text[]) to service_role;

create or replace function notice_languages(p_ids uuid[]) returns table (id uuid, language text)
language sql stable security definer set search_path = public, pg_temp as $$
  select n.id, p.language from notifications n join profiles p on p.id = n.profile_id
   where n.id = any(p_ids) and p.language is not null
$$;
revoke all on function notice_languages(uuid[]) from public, anon, authenticated;
grant execute on function notice_languages(uuid[]) to service_role;
