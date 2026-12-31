-- 0126 (M1 restrict) postcheck: READ ONLY. Every row must be OK. The behavioural probes (rolled back, as a temporary
-- staff row and as the admin) are supabase/live/m1_0126_probes.sql.
select 'Q1 no read policy on bookings or payments mentions is_staff_of or is_admin',
  coalesce((select string_agg(policyname || ': ' || qual, '; ') from pg_policies where tablename in ('bookings','payments') and cmd = 'SELECT'), 'none'),
  case when not exists (select 1 from pg_policies where tablename in ('bookings','payments') and cmd = 'SELECT' and qual ~ '(is_staff_of|is_admin)')
        and exists (select 1 from pg_policies where tablename = 'bookings' and policyname = 'bookings: read own')
        and exists (select 1 from pg_policies where tablename = 'payments' and policyname = 'payments: read own') then 'OK' else 'STOP' end
union all
select 'Q2 cancel_booking has no staff branch',
  (select case when prosrc ~ 'is_staff_of' then 'staff branch present' else 'owner only' end from pg_proc where proname = 'cancel_booking'),
  case when not (select prosrc ~ 'is_staff_of' from pg_proc where proname = 'cancel_booking') then 'OK' else 'STOP' end
union all
select 'Q3 the three trigger guards are SECURITY DEFINER',
  (select string_agg(proname || '=' || prosecdef, ' ' order by proname) from pg_proc where proname in ('courts_keep_booked_active','reject_block_over_booking','reject_booking_over_block')),
  case when (select bool_and(prosecdef) from pg_proc where proname in ('courts_keep_booked_active','reject_block_over_booking','reject_booking_over_block')) then 'OK' else 'STOP' end
union all
-- Q4 (corrected 9 Dec, staging run #330; simplified in review of #389): the original conservative test (any public
-- invoker function whose source names bookings or payments as a word, string literals and comments included) with one
-- exemption only: 0124's push_category(text) and push_text(text, boolean), each by exact signature AND exact source body
-- (md5 of prosrc, as reviewed in 0124: a CASE over the argument whose only mention is the category literal 'bookings'),
-- immutable SQL, not SECURITY DEFINER. Any other function, or either of these with any other body, is reported as before.
select 'Q4 the only non-definer functions reading bookings or payments are expire_stale_holds and move_price_plan',
  (select coalesce(string_agg(p.proname, ' ' order by p.proname) filter (where not x.exempt), 'none')
          || '; exempt (0124''s reviewed bodies): ' || coalesce(string_agg(p.oid::regprocedure::text, ' ' order by p.proname) filter (where x.exempt), 'none')
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     cross join lateral (select (p.oid, md5(p.prosrc)) in ((to_regprocedure('public.push_category(text)')::oid, 'f5b0204c1503e5c68c59d93feef6203b'),
                                                         (to_regprocedure('public.push_text(text, boolean)')::oid, '0fe303d73df5f3b8b2bc07acec18b633'))
                                and p.provolatile = 'i' and p.prolang = (select oid from pg_language where lanname = 'sql') as exempt) x
    where n.nspname = 'public' and not p.prosecdef and (p.prosrc ~* '\mbookings\M' or p.prosrc ~* '\mpayments\M')),
  case when (select coalesce(string_agg(p.proname, ' ' order by p.proname), '')
               from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and not p.prosecdef and (p.prosrc ~* '\mbookings\M' or p.prosrc ~* '\mpayments\M')
                and not ((p.oid, md5(p.prosrc)) in ((to_regprocedure('public.push_category(text)')::oid, 'f5b0204c1503e5c68c59d93feef6203b'),
                                                    (to_regprocedure('public.push_text(text, boolean)')::oid, '0fe303d73df5f3b8b2bc07acec18b633'))
                         and p.provolatile = 'i' and p.prolang = (select oid from pg_language where lanname = 'sql')))
            = 'expire_stale_holds move_price_plan' then 'OK' else 'STOP' end;
