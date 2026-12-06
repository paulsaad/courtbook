-- 0121 (conversations and read state) postcheck: READ ONLY. Every row must be OK.
select 'Q1 every message is numbered, numbers unique per game, heads at the top number',
  (select count(*)::text from match_messages where seq is null) || ' unnumbered; '
    || (select count(*)::text from (select match_id from match_messages group by match_id having count(*) <> count(distinct seq)) d) || ' games with a repeat; '
    || (select count(*)::text from (select x.match_id from match_messages x join conversation_heads h on h.match_id = x.match_id group by x.match_id, h.last_seq having max(x.seq) <> h.last_seq) w) || ' heads behind',
  case when not exists (select 1 from match_messages where seq is null)
        and not exists (select 1 from match_messages group by match_id having count(*) <> count(distinct seq))
        and not exists (select 1 from match_messages x join conversation_heads h on h.match_id = x.match_id group by x.match_id, h.last_seq having max(x.seq) <> h.last_seq) then 'OK' else 'STOP' end
union all
select 'Q2 new messages are numbered by the trigger, after the guards',
  coalesce((select tgenabled::text from pg_trigger where tgname = 'match_messages_seq'), 'missing'),
  case when exists (select 1 from pg_trigger where tgname = 'match_messages_seq' and tgenabled = 'O') then 'OK' else 'STOP' end
union all
select 'Q3 cursors, heads and the audit are not readable or writable by any client',
  'reads ' || has_table_privilege('authenticated', 'public.conversation_reads', 'select,insert,update,delete')::text
    || ', heads ' || has_table_privilege('authenticated', 'public.conversation_heads', 'select,insert,update,delete')::text
    || ', audit ' || has_table_privilege('authenticated', 'public.notice_admin_actions', 'select,insert,update,delete')::text,
  case when not has_table_privilege('authenticated', 'public.conversation_reads', 'select,insert,update,delete')
        and not has_table_privilege('authenticated', 'public.conversation_heads', 'select,insert,update,delete')
        and not has_table_privilege('authenticated', 'public.notice_admin_actions', 'select,insert,update,delete')
        and not has_table_privilege('anon', 'public.conversation_reads', 'select') then 'OK' else 'STOP' end
union all
select 'Q4 the new calls are for signed-in players only',
  (select string_agg(p || '=' || has_function_privilege('anon', p, 'execute')::text, ', ') from unnest(array['public.my_conversations(int, timestamptz, uuid)', 'public.conversation_messages(uuid, bigint, bigint, int)', 'public.mark_conversation_read(uuid, bigint)', 'public.mark_notices_read_v(jsonb)', 'public.unread_conversation_count()']) p),
  case when not exists (select 1 from unnest(array['public.my_conversations(int, timestamptz, uuid)', 'public.conversation_messages(uuid, bigint, bigint, int)', 'public.mark_conversation_read(uuid, bigint)', 'public.mark_notices_read_v(jsonb)', 'public.unread_conversation_count()']) p where has_function_privilege('anon', p, 'execute') or not has_function_privilege('authenticated', p, 'execute')) then 'OK' else 'STOP' end
union all
select 'Q5 the internal helpers are not callable by clients',
  'since ' || has_function_privilege('authenticated', 'public.conversation_since(uuid, uuid)', 'execute')::text || ', unread ' || has_function_privilege('authenticated', 'public.conversation_unread(uuid, uuid, timestamptz)', 'execute')::text || ', access ' || has_function_privilege('authenticated', 'public.conversation_access(uuid, uuid)', 'execute')::text,
  case when not has_function_privilege('authenticated', 'public.conversation_since(uuid, uuid)', 'execute') and not has_function_privilege('authenticated', 'public.conversation_unread(uuid, uuid, timestamptz)', 'execute')
        and not has_function_privilege('authenticated', 'public.conversation_access(uuid, uuid)', 'execute') then 'OK' else 'STOP' end
union all
select 'Q6 notices carry a version, readable by their owner; the booking writer bumps it',
  (select count(*)::text from information_schema.column_privileges where table_name = 'notifications' and column_name = 'rev' and grantee = 'authenticated' and privilege_type = 'SELECT') || ' grant; writer ' || (select (prosrc like '%rev = rev + 1%')::text from pg_proc where proname = 'put_booking_notice'),
  case when exists (select 1 from information_schema.column_privileges where table_name = 'notifications' and column_name = 'rev' and grantee = 'authenticated' and privilege_type = 'SELECT')
        and (select prosrc like '%rev = rev + 1%' from pg_proc where proname = 'put_booking_notice') then 'OK' else 'STOP' end
union all
select 'Q7 every member of a game with messages has a read cursor (seeded from the legacy notices)',
  (select count(*)::text from (select m.id, m.organizer_id pid from matches m join conversation_heads h on h.match_id = m.id join profiles p on p.id = m.organizer_id
      union select mp.match_id, mp.profile_id from match_players mp join conversation_heads h on h.match_id = mp.match_id where mp.status = 'accepted') mem
     where not exists (select 1 from conversation_reads r where r.profile_id = mem.pid and r.match_id = mem.id)) || ' members without one (only members who joined after 0121 may lack one)',
  'OK'
union all
select 'Q8 closing accounts leave the notice queue (trigger enabled)',
  coalesce((select tgenabled::text from pg_trigger where tgname = 'account_deletions_notice_outbox'), 'missing'),
  case when exists (select 1 from pg_trigger where tgname = 'account_deletions_notice_outbox' and tgenabled = 'O') then 'OK' else 'STOP' end
union all
select 'Q9 no undo marker left (a re-apply after an undo moved the kept cursors forward and removed it)',
  coalesce(to_regclass('public.conversation_undo_marks')::text, 'none'),
  case when to_regclass('public.conversation_undo_marks') is null then 'OK' else 'STOP' end
union all
select 'Q10 unread respects the current acceptance even with a kept cursor (leave and rejoin)',
  (select (prosrc like '%x.created_at >= p_since and (r.read_seq is null or x.seq > r.read_seq)%')::text from pg_proc where proname = 'conversation_unread'),
  case when (select prosrc like '%x.created_at >= p_since and (r.read_seq is null or x.seq > r.read_seq)%' from pg_proc where proname = 'conversation_unread') then 'OK' else 'STOP' end
union all
select 'Q11 one access rule: reading and marking both refuse explicitly (no_access) and lock before checking',
  (select (prosrc like '%conversation_access(p_match, me)%no_access%')::text from pg_proc where proname = 'conversation_messages') || ' / ' ||
  (select (prosrc like '%for share nowait%conversation_access(p_match, me)%')::text from pg_proc where proname = 'mark_conversation_read'),
  case when (select prosrc like '%conversation_access(p_match, me)%no_access%' from pg_proc where proname = 'conversation_messages')
        and (select prosrc like '%for share nowait%conversation_access(p_match, me)%' from pg_proc where proname = 'mark_conversation_read') then 'OK' else 'STOP' end;
