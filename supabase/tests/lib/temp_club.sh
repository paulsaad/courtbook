# Shared by staging_smoke.sh and staging_cancel.sh (F-TW1, 9 Dec): each check runs on its OWN temporary club, so it
# no longer depends on the Beirut wall clock, the demo club's hours or prices, or the demo club's settings.
#
# Why a club time zone, and which one. A club's opening hours, slot grid, prices and cut-offs are all read in the
# club's own time zone (clubs.timezone; every booking function uses it). Checks that are about "now" (a walk-in that
# started an hour ago, a booking inside the cancellation cut-off, a booking being played) need the club open from
# about three hours before now to two and a half hours after, on one local day. With Beirut hours that is only true
# between about 11:00 and 20:00. The temporary club is therefore given the fixed-offset zone (Etc/GMT±N: whole hours,
# no daylight saving) in which "now" is close to local noon: local time is always between 11:30 and 12:30 when the
# club is created, so every window the checks use lies inside 08:00–23:00 on one local day, at any hour, on any date,
# across midnight, month and year ends and Beirut's daylight-saving changes. Whole-hour offsets keep the 30-minute grid
# aligned with UTC, as Beirut's does. Every rule under test is the club's own rule; only the clock the club lives on
# is chosen.
#
# The club's settings are those of the demo seed (supabase/seed.sql), written out here so the expected values in the
# checks are the test's own: 30-minute grid, cut-off 6 h, 08:00–23:00, 60–180 minutes, off-peak 08:00–17:00 at $20/h,
# peak 17:00–23:00 at $30/h; everything else is the database default, as for the demo club. It is a demo club
# (simulated payments are allowed only there, 0070) and is removed at the end, with everything that refers to it.
#
# Usage (after DB and the q / PSQL helpers are defined):  tc_setup <slug>   → sets TC_CLUB, TC_TZ, TC_LOCAL
#                                                          tc_cleanup_sql   → SQL that removes the club and its rows
#                                                          tc_unrelated     → fingerprint of rows outside the fixtures

# the zone in which a moment ($1, default now()) is nearest local noon: offset = round(12 - UTC hour), in -12..+12
tc_zone_for() { local at=${1:-now()}; echo "select case when o = 0 then 'Etc/GMT' when o > 0 then 'Etc/GMT-' || o else 'Etc/GMT+' || (-o) end
  from (select round(12 - (extract(hour from ($at) at time zone 'UTC') + extract(minute from ($at) at time zone 'UTC') / 60.0))::int as o) x"; }
tc_zone_sql=$(tc_zone_for "now()")

# removes the temporary club $1 (slug) and every row that refers to it; safe to run when nothing exists
tc_cleanup_sql() {
  local c="(select id from clubs where slug = '$1')"
  cat <<SQL
delete from credit_transactions where booking_id in (select id from bookings where club_id in $c);
delete from payments where club_id in $c or booking_id in (select id from bookings where club_id in $c);
delete from bookings where club_id in $c;
delete from blocks where club_id in $c;
delete from club_staff where club_id in $c;
update clubs set active = false where id in $c;
delete from price_rules where club_id in $c;
delete from courts where club_id in $c;
delete from clubs where id in $c;
SQL
}

# tc_setup <slug> <display name>: creates the club (with its prices), prints what it chose
tc_setup() {
  TC_TZ=$(q admin "$tc_zone_sql")
  case "$TC_TZ" in Etc/GMT|Etc/GMT[-+][0-9]|Etc/GMT[-+]1[0-2]) ;; *) echo "could not choose the test club's zone (got '$TC_TZ')"; exit 1;; esac
  $PSQL -q -c "insert into clubs (name, slug, timezone, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes, is_demo, payment_mode, active)
               values ('$2', '$1', '$TC_TZ', 30, 6, '08:00', '23:00', 60, 180, true, 'at_desk', true);
               insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label)
               select c.id, null, 127, v.s::time, v.e::time, v.p, v.l from clubs c,
                 (values ('08:00', '17:00', 20.00, 'off-peak'), ('17:00', '23:00', 30.00, 'peak')) v(s, e, p, l)
               where c.slug = '$1';" >/dev/null || { echo "could not create the test club"; exit 1; }
  TC_CLUB=$(q admin "select id from clubs where slug = '$1'")
  TC_LOCAL=$(q admin "select to_char(now() at time zone '$TC_TZ', 'HH24:MI') || ' local (' || to_char(now() at time zone 'Asia/Beirut', 'YYYY-MM-DD HH24:MI') || ' Beirut)'")
  echo "test club $1 (temporary): zone $TC_TZ, now $TC_LOCAL"
}

# a fingerprint of the rows this check must not touch: every club, court, price rule, block, staff row, booking,
# payment and account that is not one of this run's fixtures (the temporary club, its rows, the test accounts)
# usage: tc_unrelated <slug> <users sql list>
tc_unrelated() {
  local c="(select id from clubs where slug = '$1')"
  q admin "select md5(concat_ws('|',
    (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from clubs t where id not in $c),
    (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from courts t where club_id not in $c),
    (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from price_rules t where club_id not in $c),
    (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from blocks t where club_id not in $c),
    (select md5(coalesce(string_agg(t::text, ',' order by club_id, profile_id), '')) from club_staff t where club_id not in $c and profile_id not in $2),
    (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from bookings t where club_id not in $c and (player_id is null or player_id not in $2) and (created_by is null or created_by not in $2)),
    (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from payments t where club_id not in $c and (profile_id is null or profile_id not in $2)),
    (select count(*)::text from auth.users where id not in $2),
    -- review of #393 (10 Dec): every setting too (legacy doors, push and payment switches): a check may never leave one
    -- changed. The workers' heartbeats live in their own tables, not here.
    (select md5(coalesce(string_agg(t::text, ',' order by key), '')) from app_settings t)))"
}

# Review of #430/#431 (11 Dec): the formal verification expects the legacy doors in ONE state, given explicitly
# (EXPECT_DOORS, default closed: S1 is done). A door in any other state fails before the first write (D0) and is checked
# again after clean-up (D9). And a verification never changes a database function: tc_functions fingerprints every
# public function (definition, privileges, security mode, settings, overload signature), compared before and after (F1).
TC_EXPECT_DOORS=${EXPECT_DOORS:-closed}
tc_doors() { q admin "select coalesce((select value from app_settings where key = 'legacy_booking'), '(no setting)')"; }
tc_doors_ok() { local d; d=$(tc_doors); case "$TC_EXPECT_DOORS" in closed) [ "$d" = refused ];; open) [ "$d" = allowed ];; *) false;; esac; }
tc_functions() { q admin "select md5(coalesce(string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '') || ':' || p.prosecdef::text
  || ':' || p.provolatile::text || ':' || coalesce(array_to_string(p.proconfig, ','), ''), '|' order by p.oid::regprocedure::text), '')) || '/' || count(*)
  from pg_proc p where p.pronamespace = 'public'::regnamespace"; }
# D0 (call before the first write): stops the run, writing nothing, if the doors are not as expected
tc_require_doors() {
  CHECKS=$((CHECKS+1))
  if tc_doors_ok; then echo "  ok    D0 the legacy doors are $TC_EXPECT_DOORS as expected (checked before any write)"
  else echo "  FAIL  D0 the legacy doors are not $TC_EXPECT_DOORS as expected: legacy_booking = $(tc_doors)"; echo "FAILED: D0"; echo "stopping before any write"; exit 1; fi
}
# D9 and F1 (call after clean-up)
tc_final_checks() {  # <functions fingerprint taken before>
  local after; after=$(tc_functions)
  CHECKS=$((CHECKS+1)); if [ -n "$1" ] && [ "$after" = "$1" ]; then echo "  ok    F1 no database function changed (definitions, privileges, security modes, settings, overload signatures)"
  else echo "  FAIL  F1 database functions changed: $1 → $after"; FAILS=$((FAILS+1)); fi
  CHECKS=$((CHECKS+1)); if tc_doors_ok; then echo "  ok    D9 the legacy doors are still $TC_EXPECT_DOORS after clean-up"
  else echo "  FAIL  D9 the legacy doors are not $TC_EXPECT_DOORS after clean-up: legacy_booking = $(tc_doors)"; FAILS=$((FAILS+1)); fi
}
