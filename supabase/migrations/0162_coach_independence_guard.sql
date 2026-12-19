-- 0162 — coach independence is granted only by MatchSlot (Main, 19 Dec; found in the closed-test privilege review, C8).
--
-- The defect (0159): the policy "coaches: create own" lets a signed-in account insert its own coaches row, and "coaches:
-- edit own" lets it update it. Neither stopped the account from setting independent_at itself. independent_at is what
-- admin_decide_coach_application sets on approval, and it alone makes a coach listed in Find a coach
-- (coaches_directory, coach_visible_to_me) and able to work (coach_can_work: offerings, clients, link codes, lessons,
-- lesson chat). So a new account could make itself an approved, listed coach with a direct API call, without applying.
-- Proven on a 0161 copy: insert with independent_at → listed, save_coach_offering and save_coach_client allowed.
--
-- The fix: the existing guard on coaches (0148 coaches_block_guard: server work and admins may set the block columns,
-- a signed-in account may not) now covers independent_at too: a signed-in non-admin account cannot insert a row with
-- independent_at set, nor change it on update. admin_decide_coach_application runs as the deciding administrator
-- (is_admin) and server work has no auth.uid(), so both still set it. Nothing else changes: an account may still
-- create and edit its own coach profile for club coaching (coach_clubs approval by the club is unchanged).
-- Existing rows: the closing check below lists any independent coach without an approved application (expected 0;
-- staging is checked by the postcheck, which names them without changing them).
-- No BEGIN or COMMIT of its own (applied with psql -1).

create or replace function coaches_block_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_admin() then return new; end if;            -- server work, or an admin
  if tg_op = 'INSERT' and (new.blocked_at is not null or new.blocked_by is not null or new.block_reason is not null
                           or new.independent_at is not null) then
    raise exception 'forbidden';
  end if;
  if tg_op = 'UPDATE' and (new.blocked_at, new.blocked_by, new.block_reason, new.independent_at)
                          is distinct from (old.blocked_at, old.blocked_by, old.block_reason, old.independent_at) then
    raise exception 'forbidden';
  end if;
  return new;
end $$;
revoke all on function coaches_block_guard() from public, anon, authenticated;
drop trigger if exists coaches_block_guard on coaches;
create trigger coaches_block_guard before insert or update on coaches for each row execute function coaches_block_guard();

do $$
declare n int;
begin
  -- the guard is in place and clients cannot call it
  if not exists (select 1 from pg_trigger where tgrelid = 'coaches'::regclass and tgname = 'coaches_block_guard' and not tgisinternal) then
    raise exception '0162: coaches_block_guard trigger missing';
  end if;
  if has_function_privilege('authenticated', 'coaches_block_guard()', 'execute') or has_function_privilege('anon', 'coaches_block_guard()', 'execute') then
    raise exception '0162: coaches_block_guard is executable by a client role';
  end if;
  -- the client surface is unchanged: still s12's 326 functions
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.prokind in ('f', 'p')
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'));
  if n <> 326 then raise exception '0162: % client-executable functions, expected 326 (s12)', n; end if;
end $$;
