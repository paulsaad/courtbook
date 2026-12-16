-- WS3 (overnight 16 Dec): privilege escalation through invitations, role changes, removal and stale membership, as
-- scenario chains (each step as the real account, through the functions the website and the app call). LOCAL ONLY:
-- run on a scratch copy of club090 by escalation_ws3.sh. Prints "ok …" or "FAIL …" per step and a summary.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create or replace function pg_temp.as_(sub uuid, q text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claim.sub', sub::text, true);
  execute 'set local role authenticated';
  begin execute q into r; exception when others then execute 'reset role'; return 'ERR:' || split_part(sqlerrm, E'\n', 1); end;
  execute 'reset role';
  return coalesce(r, 'null');
end $$;
create temp table res (n serial, ok boolean, what text, got text);
grant all on res to public; grant usage on sequence res_n_seq to public;
create or replace function pg_temp.expect(what text, got text, want text) returns void language plpgsql as $$
begin insert into res (ok, what, got) values (got like want, what, got); end $$;
-- people: Cedars' owner (O), manager (M, who also owns Tripoli), receptionist (R); an outsider (X); a newcomer (N)
\set O '''c9000000-0000-4000-8000-00000000a001'''
\set M '''c9000000-0000-4000-8000-00000000a002'''
\set R '''c9000000-0000-4000-8000-00000000a003'''
\set X '''c9000000-0000-4000-8000-00000000a006'''
\set N '''c9000000-0000-4000-8000-0000000e5c01'''
\set C '''c9000000-0000-4000-8000-0000000c0001'''
\set T '''c9000000-0000-4000-8000-0000000c0002'''
insert into auth.users (id, email) values (:N, 'newcomer@esc.test') on conflict do nothing;
update profiles set name = 'Newcomer', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'web' where id = :N;

-- E1–E4: who may invite whom (owner: manager, receptionist; manager: receptionist; nobody invites an owner)
begin; select pg_temp.expect('E1 a manager cannot invite a manager', pg_temp.as_(:M, format('select create_club_invitation(%L, %L, %L)', :C, 'manager', 'x')), 'ERR:forbidden'); commit;
begin; select pg_temp.expect('E2 a manager cannot invite an owner', pg_temp.as_(:M, format('select create_club_invitation(%L, %L, %L)', :C, 'owner', 'x')), 'ERR:forbidden'); commit;
begin; select pg_temp.expect('E3 a receptionist cannot invite anyone', pg_temp.as_(:R, format('select create_club_invitation(%L, %L, %L)', :C, 'receptionist', 'x')), 'ERR:forbidden'); commit;
begin; select pg_temp.expect('E4 an owner cannot invite another owner (ownership moves by transfer only)', pg_temp.as_(:O, format('select create_club_invitation(%L, %L, %L)', :C, 'owner', 'x')), 'ERR:forbidden'); commit;
-- E4b: an account that is the OWNER of Tripoli only (no membership at Cedars at all)
\set XO '''c9000000-0000-4000-8000-0000000e5c02'''
insert into auth.users (id, email) values (:XO, 'xowner@esc.test') on conflict do nothing;
update profiles set name = 'Tripoli Owner', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'web' where id = :XO;
insert into club_staff (club_id, profile_id, role) values (:T, :XO, 'owner') on conflict (club_id, profile_id) do update set role = 'owner';
begin; select pg_temp.expect('E4b the owner of ANOTHER club (only) cannot invite into this one', pg_temp.as_(:XO, format('select create_club_invitation(%L, %L, %L)', :C, 'receptionist', 'x')), 'ERR:forbidden'); commit;

-- E5: an invitation to receptionist, accepted by the newcomer, cannot be confirmed as more; a manager may confirm it
create temp table tok (t text); grant all on tok to public;
begin; insert into tok select pg_temp.as_(:M, format('select create_club_invitation(%L, %L, %L)', :C, 'receptionist', 'esc test')); commit;
begin; select pg_temp.expect('E5a the newcomer accepts the receptionist invitation', pg_temp.as_(:N, format('select accept_club_invitation(%L)::text', (select t from tok))), '%awaiting_confirmation%'); commit;
begin; select pg_temp.expect('E5b the same token cannot be used by a second account', pg_temp.as_(:X, format('select accept_club_invitation(%L)::text', (select t from tok))), 'ERR:invitation_invalid'); commit;
begin; select pg_temp.expect('E5c the receptionist cannot confirm it', pg_temp.as_(:R, format('select confirm_club_invitation(%L, true)', (select id from club_invitations where club_id = :C and accepted_by = :N))), 'ERR:not_found'); commit;
begin; select pg_temp.expect('E5d the manager confirms it', pg_temp.as_(:M, format('select confirm_club_invitation(%L, true)', (select id from club_invitations where club_id = :C and accepted_by = :N))), 'confirmed'); commit;
select pg_temp.expect('E5e the newcomer is a receptionist, not more', (select role from club_staff where club_id = :C and profile_id = :N), 'receptionist');
begin; select pg_temp.expect('E5f confirming twice does nothing more', pg_temp.as_(:M, format('select confirm_club_invitation(%L, true)', (select id from club_invitations where club_id = :C and accepted_by = :N))), 'ERR:invitation_invalid'); commit;

-- E6–E8: role changes (owners only; never to owner; an owner is changed only by a transfer)
begin; select pg_temp.expect('E6 a manager cannot promote a receptionist', pg_temp.as_(:M, format('select club_set_role(%L, %L, %L)', :C, :N, 'manager')), 'ERR:forbidden'); commit;
begin; select pg_temp.expect('E6b a manager cannot promote himself', pg_temp.as_(:M, format('select club_set_role(%L, %L, %L)', :C, :M, 'manager')), 'ERR:forbidden'); commit;
begin; select pg_temp.expect('E7 nobody is made owner by a role change', pg_temp.as_(:O, format('select club_set_role(%L, %L, %L)', :C, :M, 'owner')), 'ERR:bad_role'); commit;
begin; select pg_temp.expect('E8 the owner cannot be demoted by a role change, even by herself', pg_temp.as_(:O, format('select club_set_role(%L, %L, %L)', :C, :O, 'manager')), 'ERR:forbidden'); commit;
begin; select pg_temp.expect('E8b the owner promotes the newcomer to manager', pg_temp.as_(:O, format('select club_set_role(%L, %L, %L)', :C, :N, 'manager')), 'changed'); commit;
select pg_temp.expect('E8c recorded in the access log with before and after', (select role_before || '>' || role_after from club_access_log where club_id = :C and subject = :N and action = 'role_changed' order by at desc limit 1), 'receptionist>manager');

-- E9–E10: removal (a manager removes receptionists only; nobody removes the last owner)
begin; select pg_temp.expect('E9 a receptionist cannot remove a manager', pg_temp.as_(:R, format('select club_remove_member(%L, %L)', :C, :N)), 'ERR:forbidden'); commit;
begin; select pg_temp.expect('E9b a manager cannot remove another manager', pg_temp.as_(:M, format('select club_remove_member(%L, %L)', :C, :N)), 'ERR:forbidden'); commit;
begin; select pg_temp.expect('E9c a manager cannot remove the owner', pg_temp.as_(:M, format('select club_remove_member(%L, %L)', :C, :O)), 'ERR:forbidden'); commit;
\set ON_ERROR_STOP 0
begin; create temp table e10 as select pg_temp.as_(:O, format('select club_remove_member(%L, %L)', :C, :O)) r; commit;
\set ON_ERROR_STOP 1
-- (the refusal may come at the statement or at commit, club_keeps_an_owner: either way she must still be the owner)
select pg_temp.expect('E10b the owner is still a member', (select role from club_staff where club_id = :C and profile_id = :O), 'owner');

-- E11: stale membership — after removal, the old session's next call is refused (the rank is read on every call)
begin; select pg_temp.expect('E11a the newcomer (manager) works: a walk-in', pg_temp.as_(:N, format($q$select (staff_book_req(%L, (select id from courts where club_id = %L and active order by sort limit 1), %L::timestamptz, %L::timestamptz, 'Esc walk-in', '03 111 222', gen_random_uuid())).booking_id::text$q$,
  :C, :C, (((now() at time zone 'Asia/Beirut')::date + 15) + time '07:00') at time zone 'Asia/Beirut', (((now() at time zone 'Asia/Beirut')::date + 15) + time '08:00') at time zone 'Asia/Beirut')), '%-%'); commit;
begin; select pg_temp.expect('E11b the owner removes the newcomer', pg_temp.as_(:O, format('select club_remove_member(%L, %L)', :C, :N)), 'removed%'); commit;
begin; select pg_temp.expect('E11c the same account, same token, is refused at once', pg_temp.as_(:N, format($q$select (staff_book_req(%L, (select id from courts where club_id = %L and active order by sort limit 1), %L::timestamptz, %L::timestamptz, 'Esc walk-in 2', '03 111 223', gen_random_uuid())).booking_id::text$q$,
  :C, :C, (((now() at time zone 'Asia/Beirut')::date + 15) + time '09:00') at time zone 'Asia/Beirut', (((now() at time zone 'Asia/Beirut')::date + 15) + time '10:00') at time zone 'Asia/Beirut')), 'ERR:forbidden'); commit;
begin; select pg_temp.expect('E11d and reads nothing of the club any more', pg_temp.as_(:N, format('select count(*)::text from desk_bookings(%L, now(), now() + interval ''7 days'')', :C)), 'ERR:forbidden'); commit;
begin; select pg_temp.expect('E11e nor its customers', pg_temp.as_(:N, format('select count(*)::text from club_customers(%L, %L, 10, 0)', :C, 'a')), 'ERR:forbidden'); commit;
-- the old (already confirmed) invitation: accepting it again answers "awaiting confirmation" (it was his) but cannot be
-- confirmed again, so it never brings him back (finding L-1: the answer is misleading, not a way in)
begin; select pg_temp.expect('E11f re-using his old invitation answers, but…', pg_temp.as_(:N, format('select accept_club_invitation(%L)::text', (select t from tok))), '%'); commit;
begin; select pg_temp.expect('E11g …the owner cannot confirm it again', pg_temp.as_(:O, format('select confirm_club_invitation(%L, true)', (select id from club_invitations where club_id = :C and accepted_by = :N))), 'ERR:invitation_invalid'); commit;
select pg_temp.expect('E11h and he is not a member', (select count(*)::text from club_staff where club_id = :C and profile_id = :N), '0');

-- E12: a suspended account (barred) keeps its row but no power (club_powers_barred, 0140)
insert into account_suspensions (profile_id, reason) values (:R, 'esc test') on conflict do nothing;
begin; select pg_temp.expect('E12 a suspended receptionist is refused', pg_temp.as_(:R, format('select count(*)::text from desk_bookings(%L, now(), now() + interval ''1 day'')', :C)), 'ERR:forbidden'); commit;
delete from account_suspensions where profile_id = :R;

-- E13: the multi-club manager: owner powers at Tripoli never reach Cedars
-- the booking is chosen by the database owner (inside as_ the subquery would run under row security and find nothing)
create temp table e13 as select id b, (select outstanding_cents from booking_money(id)) o from bookings where club_id = :C and status = 'confirmed' and start_at > now() + interval '2 days' order by start_at limit 1;
begin; select pg_temp.expect('E13 control: Cedars'' own owner CAN record a waiver on that booking', pg_temp.as_(:O, format('select owner_money_entry(%L, ''waiver'', 1, null, ''esc control'', gen_random_uuid())::text', (select b from e13))), '%'); commit;
select pg_temp.expect('E13 control took effect (one waiver row)', (select count(*)::text from club_ledger where booking_id = (select b from e13) and kind = 'waiver' and reason = 'esc control'), '1');
begin; select pg_temp.expect('E13 Tripoli''s owner (Cedars'' manager) cannot record an owner money entry at Cedars', pg_temp.as_(:M, format('select owner_money_entry(%L, ''waiver'', 1, null, ''esc'', gen_random_uuid())::text', (select b from e13))), 'ERR:%'); commit;
select pg_temp.expect('E13 ...and nothing was recorded', (select count(*)::text from club_ledger where booking_id = (select b from e13) and kind = 'waiver' and reason = 'esc'), '0');
begin; select pg_temp.expect('E13b ...nor change a role at Cedars', pg_temp.as_(:M, format('select club_set_role(%L, %L, %L)', :C, :R, 'manager')), 'ERR:forbidden'); commit;

select (case when ok then 'ok   ' else 'FAIL ' end) || what || case when ok then '' else ' (got ' || got || ')' end from res order by n;
select 'summary: ' || count(*) filter (where ok) || ' ok, ' || count(*) filter (where not ok) || ' FAIL' from res;
