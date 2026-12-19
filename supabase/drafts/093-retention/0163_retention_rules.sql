-- 0163 (DRAFT, renumbered from 0162 on 19 Dec: 0162 is the coach-independence guard, 19 Dec, Main; Paul's D5) — data retention: one table of periods, one purge, run by the existing
-- 15-minute worker. NOT in supabase/migrations: applied only to local scratch databases until Paul approves it, the
-- periods are decided (with counsel where marked), and the privacy page is changed in the same release.
--
-- Principle (D5): the privacy page states a period only once this purge enforces it. Every rule ships with days = NULL
-- = not enforced (the purge skips it). A period is set by set_retention_days (database owner only, through a reviewed
-- staging-db action) and the page's wording is changed in the same release; legal.test.tsx ties the two.
--
-- Items (docs/release/093/RETENTION-POLICY.md has the full inventory, the proposals and the counsel questions):
--   lesson_chat        delete lesson chat messages, days after the lesson ended
--   game_chat          delete game chat messages, days after the game ended
--   read_notices       delete Bell notices that were read, days after they were created
--   coach_applications erase the personal content (data, reason) of decided applications, days after the decision;
--                      the row (who, status, dates) stays as the record of the decision
--   lessons            delete past lessons with their participants, amounts and chat, days after the lesson ended
--                      (money records: counsel to confirm the accounting period first)
-- Not here, on purpose: photo_decisions (append-only by trigger, 0111: anonymising needs its own reviewed change),
-- bookings, the club ledger and drawers (accounting: counsel), reports and audit logs
-- (append-only by design; a reviewed purge path is a separate change), server logs (kept by the providers).

create table if not exists retention_rules (
  item       text primary key check (item in ('lesson_chat', 'game_chat', 'read_notices', 'coach_applications', 'lessons')),
  days       int check (days is null or days between 30 and 3650),
  action     text not null,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table retention_rules enable row level security;
revoke all on retention_rules from public, anon, authenticated;
insert into retention_rules (item, days, action) values
  ('lesson_chat',        null, 'delete lesson chat messages after the lesson ended'),
  ('game_chat',          null, 'delete game chat messages after the game ended'),
  ('read_notices',       null, 'delete read Bell notices after they were created'),
  ('coach_applications', null, 'erase data and reason of decided coach applications after the decision'),
  ('lessons',            null, 'delete past lessons with participants, amounts and chat after the lesson ended')
on conflict (item) do nothing;

-- the owner sets a period (or NULL to stop enforcing); never callable by a client
create or replace function set_retention_days(p_item text, p_days int, p_by text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_by is null or btrim(p_by) = '' then raise exception 'who_required'; end if;
  update retention_rules set days = p_days, updated_at = now(), updated_by = left(p_by, 80) where item = p_item;
  if not found then raise exception 'unknown_item'; end if;
end $$;
revoke all on function set_retention_days(text, int, text) from public, anon, authenticated;

-- one batch per item per run (oldest first, at most p_limit rows each); idempotent; skips items with days NULL
create or replace function retention_purge(p_limit int default 5000) returns jsonb
language plpgsql security definer set search_path = public set lock_timeout = '2s' as $$
declare d int; n int; out jsonb := '{}';
begin
  select days into d from retention_rules where item = 'lesson_chat';
  if d is not null then
    delete from lesson_messages where id in (
      select m.id from lesson_messages m join lessons l on l.id = m.lesson_id
       where upper(l.during) < now() - make_interval(days => d) order by m.id limit p_limit);
    get diagnostics n = row_count; out := out || jsonb_build_object('lesson_chat', n);
  end if;
  select days into d from retention_rules where item = 'game_chat';
  if d is not null then
    delete from match_messages where id in (
      select x.id from match_messages x join matches m on m.id = x.match_id
       where coalesce(m.end_at, m.start_at) < now() - make_interval(days => d)
         and not exists (select 1 from reports r where r.message_id = x.id and (r.closed_at is null or r.legal_hold))
       order by x.created_at limit p_limit);
    get diagnostics n = row_count; out := out || jsonb_build_object('game_chat', n);
  end if;
  select days into d from retention_rules where item = 'read_notices';
  if d is not null then
    delete from notifications where id in (
      select id from notifications where read_at is not null and created_at < now() - make_interval(days => d)
       order by created_at limit p_limit);
    get diagnostics n = row_count; out := out || jsonb_build_object('read_notices', n);
  end if;
  select days into d from retention_rules where item = 'coach_applications';
  if d is not null then
    update coach_applications set data = '{}'::jsonb, reason = null, updated_at = now()
     where id in (select id from coach_applications where status in ('approved', 'rejected', 'withdrawn')
                    and coalesce(decided_at, updated_at) < now() - make_interval(days => d) and data <> '{}'::jsonb
                  order by id limit p_limit);
    get diagnostics n = row_count; out := out || jsonb_build_object('coach_applications', n);
  end if;
  select days into d from retention_rules where item = 'lessons';
  if d is not null then
    delete from lessons where id in (
      select id from lessons where upper(during) < now() - make_interval(days => d) order by id limit p_limit);
    get diagnostics n = row_count; out := out || jsonb_build_object('lessons', n);
  end if;
  return out;
end $$;
revoke all on function retention_purge(int) from public, anon, authenticated;

-- the worker already calls club_retention_maintenance every 15 minutes (0141): it now also runs retention_purge,
-- and records both counts in the same health row (club_retention_health shows them; a failure is recorded as before)
create or replace function club_retention_maintenance(p_limit int default 5000) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k int; r jsonb;
begin
  if auth.uid() is not null then raise exception 'forbidden'; end if;     -- the worker (service role) only
  k := purge_booking_notes(now() - interval '400 days', null, p_limit);
  r := jsonb_build_object('notes_purged', k,
         'notes_overdue', (select count(*) from booking_notes n join bookings b on b.id = n.booking_id
                            where n.body is not null and b.end_at < now() - interval '401 days'),
         'retention', retention_purge(p_limit));                          -- 0163: the rules above (NULL days: skipped)
  insert into club_retention_runs (id, last_run_at, last_ok_at, last_counts, last_error) values (true, now(), now(), r, null)
  on conflict (id) do update set last_run_at = now(), last_ok_at = now(), last_counts = r, last_error = null;
  return r;
end $$;
