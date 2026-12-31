#!/usr/bin/env bash
# F-R1 / R-2 / F-A1 (13 Dec) through the real API: a copy of club090 served by the local PostgREST
# (supabase/tests/api/start.sh takes courtbook_test: a copy of club090 is put there), then revocation_api.mjs.
# LOCAL ONLY.   PSQL="sudo -u postgres psql" bash supabase/tests/club090/revocation_api.sh
# Planted defects (review of #458): CONTROL=
#   prefix      the admin's phone search comes back (no refusal, digits kept)          → A4 B1 must FAIL
#   md5key      the admin's customer key is md5(name|digits) again                     → A2 A2b B2 must FAIL
#   recentphone recent guests give the admin a masked phone instead of none            → A8 must FAIL
#   deskraw     the desk calendar gives the admin walk-in phones in full                 → A9 must FAIL
#   bypass      club_recent_guests keeps "or is_admin()" around its gate                 → X1 X2 must FAIL
#   nobar       club_powers_barred is always false (no suspension or closure bar)        → S2 C1 must FAIL
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}
$PSQL -X -q -d postgres -c "drop database if exists courtbook_test" -c "create database courtbook_test template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
. supabase/tests/lib/mutate.sh
T=courtbook_test
case "${CONTROL:-}" in
  "") ;;
  prefix)      mutate_fn $T 'club_customers(uuid,text,int,int)' "raise exception 'phone_search_members_only'" "null"
               mutate_fn $T 'club_customers(uuid,text,int,int)' "    qd := '';" "    null;"
               mutate_fn $T 'club_find_bookings(uuid,text,int,int,date,date)' "raise exception 'phone_search_members_only'" "null"
               mutate_fn $T 'club_find_bookings(uuid,text,int,int,date,date)' "    qd := '';" "    null;" ;;
  md5key)      mutate_fn $T 'club_customers(uuid,text,int,int)' "'masked:' || row_number() over (order by g.ord desc nulls last, md5(g.k))" "'masked:' || md5(g.k)" ;;
  recentphone) mutate_fn $T 'club_recent_guests' "case when masked then null else b.guest_phone end, max(b.start_at)" "case when masked then mask_phone(b.guest_phone) else b.guest_phone end, max(b.start_at)" ;;
  deskraw)     mutate_fn $T 'desk_bookings' "case when masked then mask_phone(b.guest_phone) else b.guest_phone end" "b.guest_phone" ;;
  bypass)      mutate_fn $T 'club_recent_guests' "if not club_rank_at_least(p_club, 1) then" "if not (club_rank_at_least(p_club, 1) or is_admin()) then" ;;
  nobar)       mutate_fn $T 'club_powers_barred' "p is not null and" "false and" ;;
  *) echo "unknown CONTROL"; exit 2;;
esac
[ -z "${CONTROL:-}" ] || mutation_required
mkdir -p /tmp/courtbook-api
bash supabase/tests/api/start.sh >/tmp/courtbook-api/start.log 2>&1 || { cat /tmp/courtbook-api/start.log; exit 2; }
trap 'bash supabase/tests/api/stop.sh >/dev/null 2>&1' EXIT
. /tmp/courtbook-api/env
for i in $(seq 1 120); do [ "$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/rest/v1/clubs?select=id&limit=1")" = 200 ] && break; sleep 0.5; done
case "$API_DB" in courtbook_api) ;; *) echo "refusing: API_DB=$API_DB"; exit 2;; esac
node supabase/tests/club090/revocation_api.mjs
