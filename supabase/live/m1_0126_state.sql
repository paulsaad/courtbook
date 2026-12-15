-- 0126 (M1 restrict) STATE verification: READ ONLY. Every row must be OK. Written 9 Dec after staging run #330 committed
-- 0126 and stopped at postcheck Q4 (a false positive, corrected in m1_0126_postcheck.sql). It checks that the database is
-- exactly what the reviewed migrations produce: the recorded migration, the objects 0126 changed and the two functions
-- Q4 exempts by exact signature and body. Expected source hashes are md5(prosrc), the function body as stored (independent of the
-- PostgreSQL version), measured on a scratch database built from 0001-0126 (supabase/tests/m1/m1_0126_verify_cases.sh).
-- Rows: item|detail|OK or STOP (run-check.sh status).
select 'V1 0126 is recorded once, from int 7554922 (run #330), after 0125 (applied_at later than 0125''s), and nothing later is recorded',
  (select string_agg(name || '@' || coalesce(sha, '?') || ' ' || to_char(applied_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS'), '; ' order by name)
     from staging_meta.applied where name >= '0125'),
  case when (select count(*) from staging_meta.applied where name = '0126_m1_restrict.sql' and sha = '7554922') = 1
        and (select applied_at from staging_meta.applied where name = '0126_m1_restrict.sql')
          > (select applied_at from staging_meta.applied where name = '0125_m1_expand.sql')
        and not exists (select 1 from staging_meta.applied where name > '0126_m1_restrict.sql') then 'OK' else 'STOP' end
union all
select 'V2 cancel_booking is 0126''s body, SECURITY DEFINER, search_path public; signed-in users may call it, visitors may not',
  (select md5(prosrc) || ' definer ' || prosecdef || ' ' || coalesce(array_to_string(proconfig, ','), '-')
          || ' auth ' || has_function_privilege('authenticated', oid, 'execute') || ' anon ' || has_function_privilege('anon', oid, 'execute')
     from pg_proc where oid = 'public.cancel_booking(uuid, boolean)'::regprocedure),
  case when (select md5(prosrc) = 'e442a031b070aa66b60fc0a31cbf96a3' and prosecdef and proconfig = array['search_path=public']
                    and has_function_privilege('authenticated', oid, 'execute') and not has_function_privilege('anon', oid, 'execute')
               from pg_proc where oid = 'public.cancel_booking(uuid, boolean)'::regprocedure)
        and (select count(*) from pg_proc where proname = 'cancel_booking' and pronamespace = 'public'::regnamespace) = 1 then 'OK' else 'STOP' end
union all
select 'V3 row security on; exactly one read policy each: bookings read own, payments read own',
  (select string_agg(tablename || ': ' || policyname || ': ' || qual, '; ' order by tablename) from pg_policies
    where schemaname = 'public' and tablename in ('bookings', 'payments') and cmd in ('SELECT', 'ALL')),
  case when (select bool_and(relrowsecurity) from pg_class where oid in ('public.bookings'::regclass, 'public.payments'::regclass))
        and (select count(*) from pg_policies where schemaname = 'public' and tablename = 'bookings' and cmd in ('SELECT', 'ALL')) = 1
        and (select count(*) from pg_policies where schemaname = 'public' and tablename = 'payments' and cmd in ('SELECT', 'ALL')) = 1
        and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'bookings' and cmd = 'SELECT'
                     and policyname = 'bookings: read own' and qual = '(player_id = auth.uid())' and roles = '{public}')
        and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'payments' and cmd = 'SELECT'
                     and policyname = 'payments: read own' and qual = '(profile_id = auth.uid())' and roles = '{public}') then 'OK' else 'STOP' end
union all
select 'V4 the three trigger guards: the reviewed bodies, SECURITY DEFINER, search_path public',
  (select string_agg(proname || ' ' || left(md5(prosrc), 8) || ' ' || prosecdef || ' ' || coalesce(array_to_string(proconfig, ','), '-'), '; ' order by proname)
     from pg_proc where pronamespace = 'public'::regnamespace and proname in ('courts_keep_booked_active', 'reject_block_over_booking', 'reject_booking_over_block')),
  case when (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and prosecdef and proconfig = array['search_path=public']
               and ((proname = 'courts_keep_booked_active' and md5(prosrc) = '649aa863193d41f35e6d883fcd326851')
                 or (proname = 'reject_block_over_booking' and md5(prosrc) = '9523d367c101e36b0b8914212b97cd62')
                 or (proname = 'reject_booking_over_block' and md5(prosrc) = '804a9ff278563731b3b6843425fc9287'))) = 3
        and (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
               and proname in ('courts_keep_booked_active', 'reject_block_over_booking', 'reject_booking_over_block')) = 3 then 'OK' else 'STOP' end
union all
select 'V5 Q4''s two exempt functions are exactly 0124''s reviewed push_category and push_text: immutable SQL, a CASE over the argument',
  (select string_agg(p.oid::regprocedure::text || ' ' || left(md5(p.prosrc), 8) || ' ' || l.lanname || ' ' || p.provolatile::text, '; ' order by p.oid::regprocedure::text)
     from pg_proc p join pg_language l on l.oid = p.prolang
    where p.oid in ('public.push_category(text)'::regprocedure, 'public.push_text(text, boolean)'::regprocedure)),
  case when (select md5(prosrc) = 'f5b0204c1503e5c68c59d93feef6203b' and not prosecdef and provolatile = 'i' and prolang = (select oid from pg_language where lanname = 'sql')
               from pg_proc where oid = 'public.push_category(text)'::regprocedure)
        and (select md5(prosrc) = '0fe303d73df5f3b8b2bc07acec18b633' and not prosecdef and provolatile = 'i' and prolang = (select oid from pg_language where lanname = 'sql')
               from pg_proc where oid = 'public.push_text(text, boolean)'::regprocedure) then 'OK' else 'STOP' end;
