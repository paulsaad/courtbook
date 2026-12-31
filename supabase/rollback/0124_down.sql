-- Undo 0124 (push infrastructure and read provenance): back to 0123. One transaction (staging-db undo_0099_0101 with
-- migrations 0124, separate approval). Devices, queued pushes, preferences and read provenance are DISCARDED (push is
-- off until activation, so before activation there is nothing of value in them). Refused while push is armed: any device
-- seen in the last day means phones are registered, and the undo would silently stop their pushes.
do $$ begin
  if to_regclass('public.push_devices') is not null and exists (select 1 from push_devices where last_seen > now() - interval '1 day') then
    raise exception 'refused: % device(s) registered in the last day (push is in use); nothing was changed',
      (select count(*) from push_devices where last_seen > now() - interval '1 day');
  end if;
end $$;

drop trigger if exists push_mark_notices_ins on notifications;
drop trigger if exists push_mark_notices_upd on notifications;
drop trigger if exists push_mark_notices_del on notifications;
drop trigger if exists push_mark_messages on match_messages;
drop trigger if exists push_mark_messages_upd on match_messages;
drop trigger if exists push_mark_cursor_ins on conversation_reads;
drop trigger if exists push_mark_cursor_upd on conversation_reads;
drop trigger if exists push_mark_members_ins on match_players;
drop trigger if exists push_mark_members_upd on match_players;
drop trigger if exists push_mark_members_del on match_players;
drop trigger if exists push_mark_hidden on match_hidden;
drop trigger if exists push_mark_games on matches;
drop trigger if exists push_forget_closing on account_deletions;
drop function if exists push_mark_notices();
drop function if exists push_mark_match();
drop function if exists push_forget_closing();
drop function if exists register_push_device(uuid, text, text, text, boolean, text);
drop function if exists forget_push_device(uuid, text);
drop function if exists push_preferences();
drop function if exists set_push_preferences(boolean, boolean, boolean);
drop function if exists push_prepare(int);
drop function if exists claim_push_work(int);
drop function if exists record_push_results(jsonb);
drop function if exists push_receipts_due(int);
drop function if exists record_push_receipts(jsonb);
drop function if exists push_maintenance();
drop function if exists push_health();
drop function if exists notice_read_trace(uuid);
drop function if exists push_audit_reads(uuid[], uuid, text);
drop function if exists push_session_exists(uuid);
drop function if exists push_chat_unread(uuid, uuid);
drop function if exists push_unread_count(uuid);
drop function if exists push_account_closing(uuid);
drop function if exists push_text(text, boolean);
drop function if exists push_category(text);
drop function if exists push_session_id();
drop table if exists push_outbox;
drop table if exists push_events;
drop table if exists push_accounts;
drop table if exists push_settings;
drop table if exists push_devices;
drop table if exists notice_read_audit;
-- The role push_sender is kept: roles belong to the whole cluster, not to this database (it owns nothing and has no right
-- here any more once the functions are gone). Only its schema usage is removed.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'push_sender') then
    execute 'revoke usage on schema public from push_sender';
    execute 'alter role push_sender reset all';
  end if;
end $$;

-- 0121's mark_notices_read_v (items only), verbatim, and 0069's column grant that 0124 revoked
drop function if exists mark_notices_read_v(jsonb, text);
create or replace function mark_notices_read_v(p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); it jsonb; nid uuid; nrev int; marked int := 0; stale jsonb := '[]'; unknown jsonb := '[]'; cur record;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 200 then raise exception 'bad_items'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    begin
      nid := (it->>'id')::uuid; nrev := (it->>'rev')::int;
    exception when others then raise exception 'bad_items';
    end;
    if nid is null or nrev is null then raise exception 'bad_items'; end if;
    update notifications set read_at = now() where id = nid and profile_id = me and rev = nrev and read_at is null;
    if found then marked := marked + 1;
    else
      select rev, read_at into cur from notifications where id = nid and profile_id = me;
      if not found then unknown := unknown || to_jsonb(nid);
      elsif cur.read_at is null then stale := stale || to_jsonb(nid);
      end if;
    end if;
  end loop;
  return jsonb_build_object('marked', marked, 'stale', stale, 'unknown', unknown);
end $$;
revoke all on function mark_notices_read_v(jsonb) from public, anon;
grant execute on function mark_notices_read_v(jsonb) to authenticated;
grant update (read_at) on notifications to authenticated;
