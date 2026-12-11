#!/usr/bin/env bash
# F-TW1 (9 Dec): the temporary club's zone choice (supabase/tests/lib/temp_club.sh), for every minute of seven days:
# an ordinary day, the days of Beirut's daylight-saving start and end, year end and a month end. For each moment the
# chosen zone exists, has no daylight saving, and puts the moment between 11:30 and 12:30 local, so the windows the
# checks use (3 h 30 before to 3 h after) lie inside 08:00–23:00 on one local day. A control inverts the formula's
# sign: it must fail. LOCAL ONLY.   PSQL="sudo -u postgres psql" bash supabase/tests/clock/zone_choice.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
. supabase/tests/lib/temp_club.sh
bad_count() {   # <zone formula for m.ts>
  $PSQL -d postgres -X -At -c "
    with m as (select d + make_interval(mins => i) as ts
                 from unnest(array['2026-12-11 00:00+02','2027-03-27 00:00+02','2027-03-28 00:00+02','2027-10-30 00:00+03',
                                   '2027-10-31 00:00+02','2026-12-31 00:00+02','2027-02-28 00:00+02']::timestamptz[]) d,
                      generate_series(0, 1439) i),
         z as (select ts, ($1) as zone from m)
    select count(*) || ' ' || count(*) filter (where not (
        exists (select 1 from pg_timezone_names n where n.name = z.zone and not n.is_dst)
        and (z.ts at time zone z.zone)::time between '11:30' and '12:30'
        and ((z.ts - interval '3 hours 30 minutes') at time zone z.zone)::time >= '08:00'
        and ((z.ts + interval '3 hours') at time zone z.zone)::time <= '23:00'
        and ((z.ts - interval '3 hours 30 minutes') at time zone z.zone)::date = ((z.ts + interval '3 hours') at time zone z.zone)::date))
    from z"
}
status=0
r=$(bad_count "$(tc_zone_for m.ts)"); n=${r% *}; bad=${r#* }
if [ "$bad" = 0 ] && [ "$n" = 10080 ]; then echo "ok   Z1 every minute of 7 days ($n moments): a valid fixed-offset zone, local 11:30–12:30, windows inside the hours"
else echo "FAIL Z1 $bad of $n moments get an unsuitable zone"; status=1; fi
r=$(bad_count "$(tc_zone_for m.ts | sed "s/'Etc\/GMT-'/'Etc\/GMT+X'/; s/'Etc\/GMT+' ||/'Etc\/GMT-' ||/; s/'Etc\/GMT+X'/'Etc\/GMT+'/")"); bad=${r#* }
if [ "$bad" -gt 0 ] 2>/dev/null; then echo "ok   Z1c control: the formula with its sign inverted is caught ($bad bad moments)"
else echo "FAIL Z1c the inverted control was not caught ($r)"; status=1; fi
[ $status = 0 ] && echo "ZONE CHOICE: PASS" || echo "ZONE CHOICE: FAIL"; exit $status
