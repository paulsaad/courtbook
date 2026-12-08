-- 0124 (push infrastructure, read provenance) preflight: READ ONLY. Every row must be OK.
select 'P1 nothing of 0124 is here yet',
  coalesce(nullif(concat_ws(', ',
    case when to_regclass('public.push_devices') is not null then 'push_devices' end,
    case when to_regclass('public.notice_read_audit') is not null then 'notice_read_audit' end,
    case when to_regprocedure('public.register_push_device(uuid,text,text,text,boolean,text)') is not null then 'register_push_device' end,
    case when to_regprocedure('public.mark_notices_read_v(jsonb,text)') is not null then 'mark_notices_read_v(jsonb,text)' end), ''), 'none'),
  case when to_regclass('public.push_devices') is null and to_regclass('public.notice_read_audit') is null
        and to_regprocedure('public.mark_notices_read_v(jsonb,text)') is null then 'OK' else 'STOP' end
union all
select 'P2 what 0124 builds on: 0123 (confirmations), 0121 (conversations, mark_notices_read_v(jsonb)), 0074 (suspensions)',
  concat_ws(', ', 'booking_confirmations ' || (to_regclass('public.booking_confirmations') is not null)::text,
                  'conversation_reads ' || (to_regclass('public.conversation_reads') is not null)::text,
                  'mark_notices_read_v(jsonb) ' || (to_regprocedure('public.mark_notices_read_v(jsonb)') is not null)::text,
                  'account_suspensions ' || (to_regclass('public.account_suspensions') is not null)::text),
  case when to_regclass('public.booking_confirmations') is not null and to_regclass('public.conversation_reads') is not null
        and to_regprocedure('public.mark_notices_read_v(jsonb)') is not null and to_regclass('public.account_suspensions') is not null then 'OK' else 'STOP' end
union all
select 'P3 the role push_sender does not exist yet, or owns nothing (information: the migration creates it)',
  case when exists (select 1 from pg_roles where rolname = 'push_sender') then 'exists' else 'absent' end,
  case when not exists (select 1 from pg_class c join pg_roles r on r.oid = c.relowner where r.rolname = 'push_sender') then 'OK' else 'STOP' end
union all
select 'P4 authenticator exists (PostgREST switches to push_sender through it)',
  (exists (select 1 from pg_roles where rolname = 'authenticator'))::text,
  case when exists (select 1 from pg_roles where rolname = 'authenticator') then 'OK' else 'STOP' end
union all
select 'P5 unread notices today (information: no push is sent before activation)',
  (select count(*)::text from notifications where read_at is null and created_at > now() - interval '1 day'), 'OK';
