-- 0121 (conversations and read state) preflight: READ ONLY. Every row must be OK (staging-db r070_preflight with
-- migrations 0121; apply runs it itself). Builds on 0119.
select 'P1 0119 is applied (the notice queue and its retry)',
  coalesce(to_regclass('public.notice_outbox')::text, 'missing'),
  case when to_regclass('public.notice_outbox') is not null and exists (select 1 from pg_proc where proname = 'deliver_pending_notices') then 'OK' else 'STOP' end
union all
select 'P2 the chat table has the columns 0121 numbers (id, match_id, created_at)',
  (select count(*)::text from information_schema.columns where table_schema = 'public' and table_name = 'match_messages' and column_name in ('id', 'match_id', 'created_at', 'deleted_at')),
  case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'match_messages' and column_name in ('id', 'match_id', 'created_at', 'deleted_at')) = 4 then 'OK' else 'STOP' end
union all
select 'P3 no other trigger already numbers messages',
  coalesce((select string_agg(tgname, ',') from pg_trigger where tgrelid = 'public.match_messages'::regclass and not tgisinternal and tgname not in ('match_messages_notify', 'match_messages_guard', 'match_messages_deletion_guard', 'match_messages_age_check', 'closed_account_lockout', 'match_messages_seq')), 'none'),
  case when not exists (select 1 from pg_trigger where tgrelid = 'public.match_messages'::regclass and not tgisinternal and tgname not in ('match_messages_notify', 'match_messages_guard', 'match_messages_deletion_guard', 'match_messages_age_check', 'closed_account_lockout', 'match_messages_seq')) then 'OK' else 'STOP' end
union all
select 'P4 the read policy on messages is the members rule 0121 mirrors',
  coalesce((select string_agg(polname, ', ') from pg_policy where polrelid = 'public.match_messages'::regclass and polcmd = 'r'), 'none'),
  case when exists (select 1 from pg_policy where polrelid = 'public.match_messages'::regclass and polcmd = 'r' and pg_get_expr(polqual, polrelid) like '%is_match_member(match_id)%player_blocks%') then 'OK' else 'STOP' end
union all
select 'P5 messages and games to number (information)',
  (select count(*)::text from match_messages) || ' messages in ' || (select count(distinct match_id)::text from match_messages) || ' games', 'OK'
union all
select 'P6 unread chat notices that seed the read cursors (information)',
  (select count(*)::text from notifications where kind = 'match_message' and read_at is null), 'OK';
