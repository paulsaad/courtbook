#!/usr/bin/env bash
# Item 9 (10 Dec): every customer and money path of the 0.9.0 drafts, called by every kind of caller, against
# Cedars. A call is "let through" when the database answers anything but a refusal of WHO is calling (a business
# refusal such as more_than_owed still means the gate let the caller in). Expected: through exactly when the caller's
# rank at Cedars reaches the path's minimum; never for anon, a player or another club's staff. Platform admin: reads
# through; changes through only while D-A1 is the draft value (admin_club_changes allowed), and refused when set to
# refused. Scratch copy of club090. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/access_matrix.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=club090; T=club090_access
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | tail -1; }
CED=c9000000-0000-4000-8000-0000000c0001
declare -A WHO=( [anon]=anon [player]=c9000000-0000-4000-8000-00000000a006 [other_club_staff]=c9000000-0000-4000-8000-00000000a004
                 [receptionist]=c9000000-0000-4000-8000-00000000a003 [manager]=c9000000-0000-4000-8000-00000000a002
                 [owner]=c9000000-0000-4000-8000-00000000a001 [admin]=c9000000-0000-4000-8000-00000000a005 )
declare -A RANK=( [anon]=-1 [player]=0 [other_club_staff]=0 [receptionist]=1 [manager]=2 [owner]=3 [admin]=9 )
# each caller acts in its own transaction that is rolled back: one call cannot change what the next one sees
call() { local who=$1 sql=$2 role
  if [ "$who" = anon ]; then role="set local role anon;"; else role="set local role authenticated; set local request.jwt.claim.sub = '${WHO[$who]}';"; fi
  $PSQL -X -q -At -d $T -c "begin; $role" -c "$sql" -c "rollback;" 2>&1 | grep -E 'ERROR' | head -1 | sed 's/^.*ERROR:  //'
}
gate() { case "$1" in forbidden*|not_authenticated*|"permission denied"*|not_your_entry*) return 0;; *) return 1;; esac; }   # refusals of the caller
B=$(q "select b.id from bookings b cross join lateral booking_money(b.id) m where b.club_id = '$CED' and m.outstanding_cents > 0 and m.paid_cents = 0 limit 1")
RB=$(q "select b.id from bookings b cross join lateral booking_money(b.id) m where b.club_id = '$CED' and m.refund_due_cents > 0 limit 1")
D="(now() at time zone 'Asia/Beirut')::date"
# label | minimum rank at Cedars | read or change | sql
PATHS=(
  "club_overview (customers, money)|1|read|select club_overview('$CED')::text"
  "club_customers (names, phones)|1|read|select count(*) from club_customers('$CED', null, 50)"
  "club_money_day (amounts, phones)|1|read|select count(*) from club_money_day('$CED', $D - 1)"
  "club_booking_contacts|1|read|select count(*) from club_booking_contacts('$CED', array['$B']::uuid[])"
  "desk_bookings|1|read|select count(*) from desk_bookings('$CED', now() - interval '1 day', now())"
  "my_cash_session|1|read|select count(*) from my_cash_session('$CED')"
  "club_usage_report|2|read|select club_usage_report('$CED', $D - 6, $D)::text"
  "club_period_report (money, today)|2|read|select count(*) from club_period_report('$CED', $D, $D)"
  "club_invitations_list|2|read|select count(*) from club_invitations_list('$CED')"
  "club_setup_preview|2|read|select count(*) from club_setup_preview('$CED', 1)"
  "club_access_log_list|3|read|select count(*) from club_access_log_list('$CED', 10, null)"
  "club_period_report (money, 30 days)|3|read|select count(*) from club_period_report('$CED', $D - 29, $D)"
  "record_reception_payment|1|change|select * from record_reception_payment('$B', 100, 'card', gen_random_uuid())"
  "open_cash_session|1|change|select open_cash_session('$CED', 0)"
  "create_club_invitation (reception)|2|change|select create_club_invitation('$CED', 'receptionist', 'matrix')"
  "owner_money_entry (waiver)|3|change|select owner_money_entry('$B', 'waiver', 100, null, 'matrix', gen_random_uuid())"
  "owner_money_entry (refund)|3|change|select owner_money_entry('${RB:-$B}', 'refund', 100, 'cash', 'matrix', gen_random_uuid())"
  "club_set_role|3|change|select club_set_role('$CED', 'c9000000-0000-4000-8000-00000000a003', 'manager')"
)
n=0; f=0; rows=()
for admin_mode in allowed refused; do
  q "insert into app_settings (key, value) values ('club090.admin_club_changes', '$admin_mode') on conflict (key) do update set value = excluded.value" >/dev/null
  for p in "${PATHS[@]}"; do
    IFS='|' read -r label min kind sql <<< "$p"
    for who in anon player other_club_staff receptionist manager owner admin; do
      [ "$admin_mode" = refused ] && [ "$who" != admin ] && continue     # the second pass re-checks the admin only
      err=$(call "$who" "$sql")
      if gate "$err"; then got=refused; else got=through; fi
      if [ "$who" = admin ]; then want=$([ "$kind" = read ] || [ "$admin_mode" = allowed ] && echo through || echo refused)
      else want=$([ "${RANK[$who]}" -ge "$min" ] && echo through || echo refused); fi
      n=$((n+1)); [ "$got" = "$want" ] || { f=$((f+1)); echo "FAIL $label as $who (admin changes $admin_mode): wanted $want, got $got${err:+ ($err)}"; }
      rows+=("$label|$who|$admin_mode|$got")
    done
  done
done
echo "$n calls checked (${#PATHS[@]} paths × 7 callers, then the admin again with admin_club_changes = refused)"
printf '%s\n' "${rows[@]}" | awk -F'|' '$3 == "allowed" { m[$1] = m[$1] sprintf(" %s:%s", substr($2, 1, 5), $4 == "through" ? "Y" : "-") } END { for (k in m) printf "  %-38s%s\n", k, m[k] }' | sort
echo; echo "$n checks, $f failed"
[ "$f" = 0 ] && echo "ACCESS MATRIX: PASS" || { echo "ACCESS MATRIX: FAIL"; exit 1; }
