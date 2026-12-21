-- 0167 (DRAFT, Main, 22 Dec night) — deleting the external closed-test tester accounts after the test
-- (Paul, 22 Dec: agreed in principle: 60 days after he announces the end of testing, with advance notice, and
-- protection for non-test accounts). NOT in supabase/migrations; local scratch databases only. Nothing is deleted, and
-- no clock starts, until Paul authorizes each step.
--
-- Rules:
--   * Only accounts on an EXPLICIT register are ever considered (closed_test_testers, filled by the reviewed workflow
--     from the 99tests tester list). Never by e-mail domain, creation date or any other guess.
--   * The 60 days count from the end date Paul ANNOUNCED (closed_test_period.end_announced_at), set by its own reviewed
--     step. Without it, nothing is eligible.
--   * Excluded, with the reason shown: an account marked kept (it became an ordinary user, or asked to keep it); any
--     admin, club staff or coach; any account with activity outside the test facilities (a booking or a game at a club
--     that is not a fixture or demo club): that needs a person's decision, so it is never deleted automatically; an
--     account already closing or closed.
--   * The deletion itself goes through the normal account closing (close_account_internal 'support'): the same steps,
--     cancellations, notices and kept records as any deletion (reports are kept as moderation evidence, per its rules).
--   * The request needs the exact phrase 'delete the closed-test tester accounts' and is refused before day 60.
-- No BEGIN or COMMIT of its own.

create table if not exists closed_test_testers (
  profile_id    uuid primary key references profiles(id) on delete cascade,
  registered_at timestamptz not null default now(),
  registered_by text not null check (char_length(btrim(registered_by)) between 1 and 80),
  source        text not null default '99tests' check (source in ('99tests', 'paul')),
  kept_at       timestamptz,                         -- set: never deleted by this procedure
  kept_reason   text check (kept_reason is null or char_length(kept_reason) <= 200)
);
create table if not exists closed_test_period (
  id               boolean primary key default true check (id),
  end_announced_at timestamptz,                      -- the day Paul announced as the end of testing
  announced_by     text,
  updated_at       timestamptz not null default now()
);
insert into closed_test_period (id) values (true) on conflict (id) do nothing;
alter table closed_test_testers enable row level security;
alter table closed_test_period enable row level security;
revoke all on closed_test_testers, closed_test_period from public, anon, authenticated;

create or replace function closed_test_register(p_profile uuid, p_by text, p_source text default '99tests') returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = p_profile) then raise exception 'not_found'; end if;
  insert into closed_test_testers (profile_id, registered_by, source) values (p_profile, p_by, p_source)
  on conflict (profile_id) do nothing;
end $$;

create or replace function closed_test_keep(p_profile uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  update closed_test_testers set kept_at = now(), kept_reason = left(btrim(p_reason), 200) where profile_id = p_profile;
  if not found then raise exception 'not_registered'; end if;
end $$;

create or replace function closed_test_announce_end(p_end timestamptz, p_by text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_end is null or coalesce(btrim(p_by), '') = '' then raise exception 'end_and_who_required'; end if;
  update closed_test_period set end_announced_at = p_end, announced_by = left(btrim(p_by), 80), updated_at = now();
end $$;

-- dry run: every registered account, eligible or not, with the reason; nothing is changed
create or replace function closed_test_deletion_preview()
returns table (profile_id uuid, eligible boolean, reason text, delete_from timestamptz)
language sql stable security definer set search_path = public as $$
  select t.profile_id,
         r.reason is null and p.end_announced_at is not null and now() >= p.end_announced_at + interval '60 days',
         coalesce(r.reason, case when p.end_announced_at is null then 'end_not_announced'
                                 when now() < p.end_announced_at + interval '60 days' then 'before_day_60' end),
         p.end_announced_at + interval '60 days'
    from closed_test_testers t cross join closed_test_period p
    cross join lateral (select case
      when t.kept_at is not null then 'kept'
      when exists (select 1 from account_deletions d where d.subject_id = t.profile_id and d.status not in ('cancelled')) then 'already_closing'
      when exists (select 1 from profiles x where x.id = t.profile_id and 'admin' = any(x.roles)) then 'admin'
      when exists (select 1 from club_staff s where s.profile_id = t.profile_id) then 'club_staff'
      when exists (select 1 from coaches c where c.profile_id = t.profile_id) then 'coach'
      when exists (select 1 from bookings b join clubs c on c.id = b.club_id where b.player_id = t.profile_id
                    and c.fixture_generation is null and not c.is_demo) then 'activity_outside_test'
      when exists (select 1 from match_players mp join matches m on m.id = mp.match_id join clubs c on c.id = m.club_id
                    where mp.profile_id = t.profile_id and c.fixture_generation is null and not c.is_demo) then 'activity_outside_test'
      end as reason) r
   order by t.registered_at $$;

-- the deletion requests, on Paul's authorization only: each eligible account is closed through the normal path
create or replace function closed_test_request_deletions(p_authorization text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; done int := 0; failed jsonb := '{}';
begin
  if p_authorization is distinct from 'delete the closed-test tester accounts' then raise exception 'authorization_required'; end if;
  if not exists (select 1 from closed_test_period where end_announced_at is not null and now() >= end_announced_at + interval '60 days') then
    raise exception 'before_day_60';
  end if;
  for r in select profile_id from closed_test_deletion_preview() where eligible loop
    begin
      perform close_account_internal(r.profile_id, 'support');
      done := done + 1;
    exception when others then failed := failed || jsonb_build_object(r.profile_id::text, sqlerrm);
    end;
  end loop;
  return jsonb_build_object('requested', done, 'failed', failed);
end $$;

do $$ declare f text; begin
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'closed\_test\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
