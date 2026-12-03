-- 0111 (photo pre-approval): READ-ONLY preflight, run before supabase/migrations/0111_photo_preapproval.sql.
-- Every line must end in OK. Any STOP: do not apply; report it. Changes nothing (selects only).
--   psql "$DB" -X -At -F'|' -f supabase/live/preapproval_0111_preflight.sql
-- 0111 is active the moment it commits: from then on every new upload waits for a moderator (set_player_photo writes
-- to player_photo_pending). So the activation gate is part of the preflight: at least one photo moderator (F5).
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
select 'F5 activation gate: at least one photo moderator (docs/profile-photo/MODERATION.md); without one, photos queue unreviewed',
  (select count(*) from photo_moderators)::text || ' moderator(s)',
  case when (select count(*) from photo_moderators) >= 1 then 'OK' else 'STOP' end
union all
select 'F6 (information) approved photos now; uploads paused setting',
  (select count(*) from player_photos)::text || ' approved; photo_uploads_paused = '
    || coalesce((select value from app_settings where key = 'photo_uploads_paused'), '(absent)'),
  'OK';
