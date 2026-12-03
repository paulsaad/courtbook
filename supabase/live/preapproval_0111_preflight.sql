-- 0111 (photo pre-approval): READ-ONLY preflight, run before supabase/migrations/0111_photo_preapproval.sql.
-- Every line must end in OK. Any STOP: do not apply; report it. Changes nothing (selects only).
--   psql "$DB" -X -At -F'|' -f supabase/live/preapproval_0111_preflight.sql
-- 0111 is active the moment it commits: from then on every new upload waits for a moderator (set_player_photo writes
-- to player_photo_pending). So the activation gate is part of the preflight: at least one OPERATIONAL photo moderator
-- (F5: the database's evidence that one can sign in and passes the moderator check). The interface evidence, that
-- this moderator has opened /admin/photos on this environment, is operational check O1 (docs/release/gates-0111-0112.md).
-- F6: 0111 is applied HELD (uploads paused): schema migration and operational activation are separate steps.
-- Recovery after it is applied is forward only (supabase/recovery/0111_pause_photo_uploads.sql); its undo is local
-- development only.
select 'F1 0101 is applied (approved photos, moderators, the version sequence, the upload function)',
  coalesce(to_regclass('public.player_photos')::text, '-') || ' ' || coalesce(to_regclass('public.photo_moderators')::text, '-') || ' '
    || coalesce(to_regclass('public.player_photo_version_seq')::text, '-') || ' '
    || coalesce(to_regprocedure('public.set_player_photo(uuid,bytea,integer,integer)')::text, '-'),
  case when to_regclass('public.player_photos') is not null and to_regclass('public.photo_moderators') is not null
        and to_regclass('public.player_photo_version_seq') is not null
        and to_regprocedure('public.set_player_photo(uuid,bytea,integer,integer)') is not null then 'OK' else 'STOP' end
union all
select 'F2 0111 is not applied yet (no pending, decision or declined table; no pending-photo function)',
  coalesce(to_regclass('public.player_photo_pending')::text, '-') || ' ' || coalesce(to_regclass('public.photo_decisions')::text, '-') || ' '
    || coalesce(to_regclass('public.player_photo_declined')::text, '-') || ' ' || coalesce(to_regprocedure('public.my_pending_photo()')::text, '-'),
  case when to_regclass('public.player_photo_pending') is null and to_regclass('public.photo_decisions') is null
        and to_regclass('public.player_photo_declined') is null and to_regprocedure('public.my_pending_photo()') is null
       then 'OK' else 'STOP' end
union all
select 'F3 the objects 0111 builds on exist',
  coalesce(string_agg(o, ',') filter (where not present), 'all present'),
  case when count(*) filter (where not present) = 0 then 'OK' else 'STOP' end
  from (select o, case when o like '%(%' then to_regprocedure(o) is not null else to_regclass(o) is not null end as present
          from unnest(array['public.profiles', 'public.account_suspensions', 'public.account_deletions', 'public.app_settings',
                            'public.player_photo_uploads', 'public.deletion_requested(uuid)',
                            'public.refuse_writes_by_closed_account()', 'public.player_photo_on_closure()',
                            'public.is_photo_moderator()']) o) x
union all
select 'F4 the account-deletion status values 0111''s closure trigger reads exist (data_removed, done)',
  coalesce((select pg_get_constraintdef(c.oid) from pg_constraint c
             where c.conrelid = 'public.account_deletions'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) like '%data_removed%'), 'missing'),
  case when exists (select 1 from pg_constraint c where c.conrelid = 'public.account_deletions'::regclass and c.contype = 'c'
                     and pg_get_constraintdef(c.oid) like '%data_removed%' and pg_get_constraintdef(c.oid) like '%done%') then 'OK' else 'STOP' end
union all
select 'F5 activation gate: at least one OPERATIONAL photo moderator: assigned, and passing everything is_photo_moderator() checks (admin, not suspended, not closing), with a usable sign-in (email confirmed, not banned) used in the last 14 days (docs/release/gates-0111-0112.md)',
  (select count(*) from photo_moderators)::text || ' assigned, ' || (select count(*) from photo_moderators m join profiles p on p.id = m.profile_id join auth.users u on u.id = m.profile_id
       where 'admin' = any(p.roles)
         and not exists (select 1 from account_suspensions s where s.profile_id = m.profile_id)
         and not deletion_requested(m.profile_id)
         and (to_jsonb(u) ->> 'email_confirmed_at') is not null
         and coalesce((to_jsonb(u) ->> 'banned_until')::timestamptz, '-infinity'::timestamptz) < now()
         and (to_jsonb(u) ->> 'last_sign_in_at')::timestamptz > now() - interval '14 days')::text || ' operational',
  case when (select count(*) from photo_moderators m join profiles p on p.id = m.profile_id join auth.users u on u.id = m.profile_id
       where 'admin' = any(p.roles)
         and not exists (select 1 from account_suspensions s where s.profile_id = m.profile_id)
         and not deletion_requested(m.profile_id)
         and (to_jsonb(u) ->> 'email_confirmed_at') is not null
         and coalesce((to_jsonb(u) ->> 'banned_until')::timestamptz, '-infinity'::timestamptz) < now()
         and (to_jsonb(u) ->> 'last_sign_in_at')::timestamptz > now() - interval '14 days') >= 1 then 'OK' else 'STOP' end
union all
select 'F6 held: photo_uploads_paused = on before 0111 (supabase/recovery/0111_pause_photo_uploads.sql), so 0111 is applied as schema only and photos are activated separately, after the moderator has used /admin/photos on this environment (O1)',
  coalesce((select value from app_settings where key = 'photo_uploads_paused'), '(absent)'),
  case when (select value from app_settings where key = 'photo_uploads_paused') = 'on' then 'OK' else 'STOP' end
union all
select 'F7 (information) approved photos now',
  (select count(*) from player_photos)::text || ' approved',
  'OK';
