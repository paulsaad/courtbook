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
-- Q4 (corrected 9 Dec, staging run #330): a function counts as READING bookings or payments when, after removing every
-- string literal that is exactly 'bookings' or 'payments', its source still names either table as a word, or when it
-- runs dynamic SQL (EXECUTE, query_to_xml and the like, dblink) and names either anywhere. The original test matched the
-- category literal 'bookings' in 0124's push_category and push_text (pure CASE expressions over their argument) and
-- stopped on them. Every function the original test reported for a table name outside such a literal is still reported;
-- the literal-only ones are listed separately, so the detail shows both.
select 'Q4 the only non-definer functions reading bookings or payments are expire_stale_holds and move_price_plan',
  (select 'reading: ' || coalesce(string_agg(proname, ' ' order by proname) filter (where reads), 'none')
          || '; only the literal ''bookings''/''payments'', no dynamic SQL: ' || coalesce(string_agg(proname, ' ' order by proname) filter (where not reads), 'none')
     from (select p.proname,
                  regexp_replace(p.prosrc, '''(bookings|payments)''', '''''', 'gi') ~* '\m(bookings|payments)\M'
                  or p.prosrc ~* '(\mexecute\M|_to_xml|\mdblink)' as reads
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and not p.prosecdef and (p.prosrc ~* '\mbookings\M' or p.prosrc ~* '\mpayments\M')) f),
  case when (select coalesce(string_agg(proname, ' ' order by proname) filter (where reads), '')
               from (select p.proname,
                            regexp_replace(p.prosrc, '''(bookings|payments)''', '''''', 'gi') ~* '\m(bookings|payments)\M'
                            or p.prosrc ~* '(\mexecute\M|_to_xml|\mdblink)' as reads
                       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                      where n.nspname = 'public' and not p.prosecdef and (p.prosrc ~* '\mbookings\M' or p.prosrc ~* '\mpayments\M')) f)
            = 'expire_stale_holds move_price_plan' then 'OK' else 'STOP' end;
