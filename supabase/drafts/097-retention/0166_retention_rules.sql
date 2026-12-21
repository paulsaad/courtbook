-- 0166 (DRAFT, Main, 22 Dec night; supersedes drafts/093-retention/0163) — data retention for DECISIONS-097 R1–R14.
-- NOT in supabase/migrations: applied only to local scratch databases. Nothing here deletes anything until Paul (with
-- counsel where marked) sets a period: every rule ships with days = NULL = not enforced, and the privacy page states a
-- period only in the release that enforces it (legal.test.tsx ties the two).
--
-- Each rule has ONE candidate function (retention_<item>(cutoff, limit) returns the ids). The dry run
-- (retention_preview) and the purge (retention_purge) both use it, so what is previewed is exactly what is purged.
-- The purge runs each rule in its own sub-transaction: one rule failing (lock timeout, a guard) is recorded in the
-- result and the others still run. Batches are capped (p_limit per rule per run) and the worker repeats every 15 min.
--
-- Rules here (DECISIONS-097 numbers; action):
--   R2  walk_in_details     walk-in name and phone on a booking that ended more than N days ago: replaced by
--                           "Former customer" / no phone (the booking, its price and payments stay: the club's records)
--   R4  game_chat           game chat messages, N days after the game (a message under an open or held report stays)
--   R5  read_notices        Bell notices read more than N days ago;   unread_notices: unread, created N days ago
--   R6  lesson_requests     decided, withdrawn or expired requests, N days after the decision / expiry
--   R7  lessons             past lessons with their participants, amounts and chat, N days after the lesson
--       lesson_chat         lesson chat messages only, N days after the lesson (if chat should go before the lesson)
--   R8  archived_clients    a coach's archived clients (name, phone, notes), N days after archiving; their past
--                           lessons stay with "Former client" (participant.client_id set null by the foreign key)
--   R9  coach_applications  decided applications: personal content erased (data, reason), the decision row kept
--       club_applications   decided applications: applicant and contact details erased as at account deletion
--                           (club_applications_erase_for's fields), the decision record kept
--   R10 report_rows         closed reports (text already cleared at 180 days), not on legal hold, N days after closing
--   R12 admin_access        admin support and phone-read records, N days after the read
-- Not here, on purpose (each needs its own reviewed change):
--   R1  former-player bookings and desk payments: the clubs' records; an export for each club first; counsel (L7)
--   R3  booking note text: already enforced (0141, 400 days)
--   R11 photo decisions: append-only by trigger (0111); anonymising needs a reviewed change to that guarantee
--   R13 backups (workflow retention), R14 the Gmail mailbox (operations)
-- No BEGIN or COMMIT of its own (applied with psql -1).

create table if not exists retention_rules (
  item       text primary key,
  days       int check (days is null or days between 30 and 3650),
  action     text not null,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table retention_rules drop constraint if exists retention_rules_item_check;
alter table retention_rules add constraint retention_rules_item_check check (item in (
  'walk_in_details', 'game_chat', 'read_notices', 'unread_notices', 'lesson_requests', 'lessons', 'lesson_chat',
  'archived_clients', 'coach_applications', 'club_applications', 'report_rows', 'admin_access'));
alter table retention_rules enable row level security;
revoke all on retention_rules from public, anon, authenticated;
insert into retention_rules (item, days, action) values
  ('walk_in_details',    null, 'R2: walk-in name and phone replaced on bookings that ended N days ago'),
  ('game_chat',          null, 'R4: game chat messages deleted N days after the game'),
  ('read_notices',       null, 'R5: read notices deleted N days after reading'),
  ('unread_notices',     null, 'R5: unread notices deleted N days after creation'),
  ('lesson_requests',    null, 'R6: decided or lapsed lesson requests deleted N days after the decision'),
  ('lessons',            null, 'R7: past lessons with participants, amounts and chat deleted N days after the lesson'),
  ('lesson_chat',        null, 'R7: lesson chat messages deleted N days after the lesson'),
  ('archived_clients',   null, 'R8: archived coach clients deleted N days after archiving'),
  ('coach_applications', null, 'R9: personal content of decided coach applications erased N days after the decision'),
  ('club_applications',  null, 'R9: applicant and contact details of decided club applications erased N days after the decision'),
  ('report_rows',        null, 'R10: closed reports deleted N days after closing (not under legal hold)'),
  ('admin_access',       null, 'R12: admin support and phone-read records deleted N days after the read')
on conflict (item) do nothing;
delete from retention_rules where item not in (
  'walk_in_details', 'game_chat', 'read_notices', 'unread_notices', 'lesson_requests', 'lessons', 'lesson_chat',
  'archived_clients', 'coach_applications', 'club_applications', 'report_rows', 'admin_access');

-- the owner sets a period (or NULL to stop enforcing); never callable by a client
create or replace function set_retention_days(p_item text, p_days int, p_by text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_by is null or btrim(p_by) = '' then raise exception 'who_required'; end if;
  update retention_rules set days = p_days, updated_at = now(), updated_by = left(p_by, 80) where item = p_item;
  if not found then raise exception 'unknown_item'; end if;
end $$;

-- ------------------------------------------------------------------ the candidates: one function per rule, shared
create or replace function retention_walk_in_details(c timestamptz, n int) returns setof uuid language sql stable set search_path = public as $$
  select b.id from bookings b where b.player_id is null and b.end_at < c and b.customer_removed_at is null
     and (b.guest_phone is not null or b.guest_name is distinct from 'Former customer') order by b.end_at limit n $$;
create or replace function retention_game_chat(c timestamptz, n int) returns setof uuid language sql stable set search_path = public as $$
  select x.id from match_messages x join matches m on m.id = x.match_id
   where coalesce(m.end_at, m.start_at) < c
     and not exists (select 1 from reports r where r.message_id = x.id and (r.closed_at is null or r.legal_hold))
   order by x.created_at limit n $$;
create or replace function retention_read_notices(c timestamptz, n int) returns setof uuid language sql stable set search_path = public as $$
  select id from notifications where read_at is not null and read_at < c order by read_at limit n $$;
create or replace function retention_unread_notices(c timestamptz, n int) returns setof uuid language sql stable set search_path = public as $$
  select id from notifications where read_at is null and created_at < c order by created_at limit n $$;
create or replace function retention_lesson_requests(c timestamptz, n int) returns setof uuid language sql stable set search_path = public as $$
  select id from lesson_requests
   where (status in ('accepted', 'declined', 'withdrawn', 'expired') and coalesce(decided_at, expires_at) < c)
      or (status = 'pending' and expires_at < c)            -- lapsed but never written 'expired'
   order by created_at limit n $$;
create or replace function retention_lessons(c timestamptz, n int) returns setof uuid language sql stable set search_path = public as $$
  select id from lessons where upper(during) < c order by upper(during) limit n $$;
create or replace function retention_lesson_chat(c timestamptz, n int) returns setof uuid language sql stable set search_path = public as $$
  select m.id from lesson_messages m join lessons l on l.id = m.lesson_id where upper(l.during) < c order by m.id limit n $$;
create or replace function retention_archived_clients(c timestamptz, n int) returns setof uuid language sql stable set search_path = public as $$
  select id from coach_clients where archived_at is not null and archived_at < c order by archived_at limit n $$;
create or replace function retention_coach_applications(c timestamptz, n int) returns setof uuid language sql stable set search_path = public as $$
  select id from coach_applications where status in ('approved', 'rejected', 'withdrawn')
     and coalesce(decided_at, updated_at) < c and data <> '{}'::jsonb order by id limit n $$;
create or replace function retention_club_applications(c timestamptz, n int) returns setof uuid language sql stable set search_path = public as $$
  select id from club_applications where status in ('approved', 'rejected', 'withdrawn') and erased_at is null
     and coalesce(decided_at, updated_at) < c order by id limit n $$;
create or replace function retention_report_rows(c timestamptz, n int) returns setof uuid language sql stable set search_path = public as $$
  select id from reports where status <> 'open' and not legal_hold and closed_at is not null and closed_at < c
     and snapshot is null and note is null order by closed_at limit n $$;
create or replace function retention_admin_access(c timestamptz, n int) returns setof bigint language sql stable set search_path = public as $$
  select id from admin_support_access where at < c order by at limit n $$;

-- ------------------------------------------------------------------------------------------------------- dry run
-- What each rule would touch now, at its own period or at the period given in p_days ({"game_chat": 365, ...}); nothing
-- is changed. For Paul's review before any period is set, and after, as the overdue count.
create or replace function retention_preview(p_days jsonb default '{}'::jsonb)
returns table (item text, days int, enforced boolean, eligible bigint)
language plpgsql stable security definer set search_path = public as $$
declare r record; d int; c timestamptz; k bigint;
begin
  for r in select * from retention_rules order by item loop
    d := coalesce((p_days ->> r.item)::int, r.days);
    if d is null then item := r.item; days := null; enforced := false; eligible := null; return next; continue; end if;
    c := now() - make_interval(days => d);
    execute format('select count(*) from retention_%s($1, 2147483647)', r.item) into k using c;
    item := r.item; days := d; enforced := r.days is not null; eligible := k; return next;
  end loop;
end $$;

-- ------------------------------------------------------------------------------------------------------- the purge
create or replace function retention_purge(p_limit int default 5000) returns jsonb
language plpgsql security definer set search_path = public set lock_timeout = '2s' as $$
declare r record; c timestamptz; n int; out jsonb := '{}'; errs jsonb := '{}';
begin
  for r in select * from retention_rules where days is not null order by item loop
    c := now() - make_interval(days => r.days);
    begin
      case r.item
        when 'walk_in_details' then
          update bookings set guest_name = 'Former customer', guest_phone = null where id in (select retention_walk_in_details(c, p_limit));
        when 'game_chat' then delete from match_messages where id in (select retention_game_chat(c, p_limit));
        when 'read_notices' then delete from notifications where id in (select retention_read_notices(c, p_limit));
        when 'unread_notices' then delete from notifications where id in (select retention_unread_notices(c, p_limit));
        when 'lesson_requests' then delete from lesson_requests where id in (select retention_lesson_requests(c, p_limit));
        when 'lessons' then delete from lessons where id in (select retention_lessons(c, p_limit));
        when 'lesson_chat' then delete from lesson_messages where id in (select retention_lesson_chat(c, p_limit));
        when 'archived_clients' then delete from coach_clients where id in (select retention_archived_clients(c, p_limit));
        when 'coach_applications' then
          update coach_applications set data = '{}'::jsonb, reason = null, updated_at = now() where id in (select retention_coach_applications(c, p_limit));
        when 'club_applications' then
          update club_applications set applicant_name = null, applicant_phone = null, evidence = null, verification_method = null,
                 relationship = null, email = null, phone = case when status = 'approved' then phone end, website = null, social = null,
                 verification_code = 'ERASED', erased_at = now(), updated_at = now()
           where id in (select retention_club_applications(c, p_limit));
        when 'report_rows' then delete from reports where id in (select retention_report_rows(c, p_limit));
        when 'admin_access' then delete from admin_support_access where id in (select retention_admin_access(c, p_limit));
      end case;
      get diagnostics n = row_count;
      out := out || jsonb_build_object(r.item, n);
    exception when others then
      errs := errs || jsonb_build_object(r.item, sqlstate);     -- this rule rolled back; the others run
    end;
  end loop;
  return case when errs = '{}'::jsonb then out else out || jsonb_build_object('errors', errs) end;
end $$;

-- the worker already calls club_retention_maintenance every 15 minutes (0141): it also runs retention_purge and records
-- both counts in the same health row; a rule that failed is listed under "errors" (club_retention_health shows it)
create or replace function club_retention_maintenance(p_limit int default 5000) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k int; r jsonb;
begin
  if auth.uid() is not null then raise exception 'forbidden'; end if;     -- the worker (service role) only
  k := purge_booking_notes(now() - interval '400 days', null, p_limit);
  r := jsonb_build_object('notes_purged', k,
         'notes_overdue', (select count(*) from booking_notes n join bookings b on b.id = n.booking_id
                            where n.body is not null and b.end_at < now() - interval '401 days'),
         'retention', retention_purge(p_limit));
  insert into club_retention_runs (id, last_run_at, last_ok_at, last_counts, last_error) values (true, now(), now(), r, null)
  on conflict (id) do update set last_run_at = now(), last_ok_at = now(), last_counts = r, last_error = null;
  return r;
end $$;

do $$ declare f text; begin
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace
            and (p.proname like 'retention\_%' or p.proname = 'set_retention_days') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
