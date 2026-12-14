#!/usr/bin/env bash
# Item 9 (10 Dec): every customer and money path of the 0.9.0 drafts, called by every kind of caller, against
# Cedars. A call is "let through" when the database answers anything but a refusal of WHO is calling (a business
# refusal such as more_than_owed still means the gate let the caller in). Expected: through exactly when the caller's
# rank at Cedars reaches the path's minimum; never for anon, a player or another club's staff. Platform admin: reads
# through; changes refused under D-A1 as decided by Paul on 11 Dec (admin_club_changes refused, recorded by 0140), and
# also when the setting is missing or misspelt; through only if the row is deliberately set to exactly 'allowed'.
# Money writes (payments, drawers, waivers, refunds) are refused to a platform admin in every mode (WS23, 11 Dec).
# Scratch copy of club090. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/access_matrix.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_access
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
  if [ "${3:-user}" = svc ]; then role="set local role service_role;"; sql=${sql//:ACTOR/$([ "$who" = anon ] && echo null || echo "'${WHO[$who]}'")}
  elif [ "$who" = anon ]; then role="set local role anon;"; else role="set local role authenticated; set local request.jwt.claim.sub = '${WHO[$who]}';"; fi
  $PSQL -X -q -At -d $T -c "begin; $role" -c "$sql" -c "rollback;" 2>&1 | grep -E 'ERROR' | head -1 | sed 's/^.*ERROR:  //'
}
gate() { case "$1" in forbidden*|outside_money_window*|not_authenticated*|"permission denied"*|not_your_entry*|"new row violates row-level security"*) return 0;;
  account_closed*) [ "${REVOKED:-}" = 1 ] && return 0 || return 1;;   # WS10: the 0086 lockout refusing a closing account
  *) return 1;; esac; }   # refusals of the caller
B=$(q "select b.id from bookings b cross join lateral booking_money(b.id) m where b.club_id = '$CED' and m.outstanding_cents > 0 and m.paid_cents = 0 limit 1")
BO=$(q "select outstanding_cents from booking_money('$B')")   # what a desk screen showed as owed
BR=$(q "select count(*) from club_ledger where booking_id = '$B'")   # ...and the booking's ledger revision
RB=$(q "select b.id from bookings b cross join lateral booking_money(b.id) m where b.club_id = '$CED' and m.refund_due_cents > 0 limit 1")
D="(now() at time zone 'Asia/Beirut')::date"
# one gallery image at Cedars for the media paths (scratch copy only)
M=$($PSQL -X -q -At -d $T -c "select add_club_gallery('c9000000-0000-4000-8000-00000000a001', '$CED', concat('clubs/$CED/', gen_random_uuid(), '.webp'), 'matrix', 800, 600)" 2>&1 >/dev/null; q "select id from club_media where club_id = '$CED' limit 1")
[ -n "$M" ] || { echo "no Cedars image for the media paths"; exit 2; }
CT=$(q "select id from courts where club_id = '$CED' order by name limit 1")
FUT="(date_trunc('day', now()) + interval '20 days 10 hours')"
# a direct table change that touches no row is the policy refusing the caller
DO() { echo "do \$\$ begin $1; if not found then raise exception 'forbidden'; end if; end \$\$"; }
# label | minimum rank at Cedars | read or change | sql
PATHS=(
  "club_overview (customers, money)|1|read|select club_overview('$CED')::text"
  "club_customers (names, phones)|1|read|select count(*) from club_customers('$CED', null, 50)"
  "club_money_day (amounts, phones)|1|memberread|select count(*) from club_money_day('$CED', $D - 1)"
  "club_booking_contacts|1|read|select count(*) from club_booking_contacts('$CED', array['$B']::uuid[])"
  "desk_bookings|1|read|select count(*) from desk_bookings('$CED', now() - interval '1 day', now())"
  "my_cash_session|1|memberread|select count(*) from my_cash_session('$CED')"
  "club_usage_report|2|read|select club_usage_report('$CED', $D - 6, $D)::text"
  "club_period_report (money, today)|2|memberread|select count(*) from club_period_report('$CED', $D, $D)"
  "club_invitations_list|2|read|select count(*) from club_invitations_list('$CED')"
  "club_setup_preview|2|read|select count(*) from club_setup_preview('$CED', 1)"
  "club_access_log_list|3|read|select count(*) from club_access_log_list('$CED', 10, null)"
  "club_period_report (money, 30 days)|2|memberread|select count(*) from club_period_report('$CED', $D - 29, $D)"
  "club_period_report (money, from 92 days back: D-M1 93 days)|2|memberread|select count(*) from club_period_report('$CED', $D - 92, $D - 80)"
  "club_period_report (money, from 93 days back: outside D-M1)|3|memberread|select count(*) from club_period_report('$CED', $D - 93, $D - 80)"
  # OD-3 (decided 11 Dec): more of the club's internal money, members only; and platform money, which an admin reads
  "club_period_totals (money, 7 days)|2|memberread|select count(*) from club_period_totals('$CED', $D - 6, $D)"
  "record_reception_payment|1|money|select * from record_reception_payment('$B', 100, 'card', gen_random_uuid(), $BO, $BR)"
  "open_cash_session|1|money|select open_cash_session('$CED', 0)"
  # WS19 (11 Dec): the rest of the money surface. memberread = a read only club members get (club_staff_close uses
  # club_rank, which ignores the platform admin; club_period_report admits the admin: OD-3 decides which is right).
  "club_customers (paged, 0151)|1|read|select count(*) from club_customers('$CED', '03', 50, 50)"
  "club_customer_bookings (per-booking money, 0151)|1|memberread|select count(*) from club_customer_bookings('$CED', 'player:c9000000-0000-4000-8000-0000000b0021', 5)"
  "club_staff_close (today)|1|memberread|select count(*) from club_staff_close('$CED', $D)"
  "club_staff_close (yesterday)|2|memberread|select count(*) from club_staff_close('$CED', $D - 1)"
  "club_staff_close (8 days ago)|2|memberread|select count(*) from club_staff_close('$CED', $D - 8)"
  "owner_money_entry (adjustment)|3|money|select owner_money_entry('$B', 'adjustment', 100, null, 'matrix', gen_random_uuid())"
  "register_late_arrival|1|change|select register_late_arrival('$B', gen_random_uuid())"
  "shorten_booking|1|change|select shorten_booking('$B', (select start_at from bookings where id = '$B'), (select end_at from bookings where id = '$B'), 0, null, null, gen_random_uuid())"
  "propose_reschedule|1|change|select propose_reschedule('$B', '$CT', $FUT, $FUT + interval '1 hour', 0, null, null, null, 60, gen_random_uuid())"
  # 0152 (campaign III): booking money entries and attendance. They answer not_found to anyone outside the booking's club
  # (no existence hint, WS12): "nf" counts that answer as the refusal.
  "club_booking_ledger (0152)|1|memberread|select count(*) from club_booking_ledger('$B')|nf"
  "club_booking_attendance (0152)|1|read|select count(*) from club_booking_attendance('$B')|nf"
  "create_club_invitation (reception)|2|change|select create_club_invitation('$CED', 'receptionist', 'matrix')"
  "owner_money_entry (waiver)|3|money|select owner_money_entry('$B', 'waiver', 100, null, 'matrix', gen_random_uuid())"
  "owner_money_entry (refund)|3|money|select owner_money_entry('${RB:-$B}', 'refund', 100, 'cash', 'matrix', gen_random_uuid())"
  "club_set_role|3|change|select club_set_role('$CED', 'c9000000-0000-4000-8000-00000000a003', 'manager')"
  # review 10 Dec (B1): every other way an admin could change Cedars. 99 = no club rank is enough (MatchSlot only).
  "set_club_contact|2|change|select set_club_contact('$CED', '+961 3 000000', null)"
  "set_club_base_prices|2|change|select set_club_base_prices('$CED', 20, '[]'::jsonb, false)"
  "update_club_settings|2|change|select update_club_settings('$CED', '08:00', '23:00', 30, 60, 120, 24, 10, 14, null, null, null, null)"
  "set_club_venue|2|change|select set_club_venue('$CED', 'matrix', null, null, true, true, true, true, true, true, true)"
  "close_club|2|change|select close_club('$CED', $FUT, $FUT + interval '1 hour', 'matrix')"
  "staff_book|1|change|select staff_book('$CED', '$CT', $FUT, $FUT + interval '1 hour', 'Matrix', null)"
  "staff_book_req|1|change|select staff_book_req('$CED', '$CT', $FUT, $FUT + interval '1 hour', 'Matrix', null, gen_random_uuid())"
  "staff_block|1|change|select staff_block('$CED', '$CT', $FUT, $FUT + interval '1 hour', 'matrix')"
  "desk_withdraw_request|1|change|select desk_withdraw_request('$CED', gen_random_uuid())"
  "assert_club_editor (route check)|2|change|select assert_club_editor('$CED')"
  "media: set_gallery_caption (as)|2|change|select set_gallery_caption(:ACTOR, '$M', 'x')|svc"
  "media: reorder_club_gallery (as)|2|change|select reorder_club_gallery(:ACTOR, '$CED', array['$M']::uuid[])|svc"
  "media: remove_club_media (as)|2|change|select remove_club_media(:ACTOR, '$M')|svc"
  "media: add_club_gallery (as)|2|change|select add_club_gallery(:ACTOR, '$CED', concat('clubs/$CED/', gen_random_uuid(), '.webp'), null, 800, 600)|svc"
  "media: set_club_image (as)|2|change|select * from set_club_image(:ACTOR, '$CED', 'cover', concat('clubs/$CED/', gen_random_uuid(), '.webp'), 800, 600, null)|svc"
  "media: record_media_orphan (as)|2|change|select record_media_orphan(:ACTOR, '$CED', concat('clubs/$CED/', gen_random_uuid(), '.webp'), 'matrix', false)|svc"
  "table: courts update|2|change|$(DO "update courts set name = name where club_id = '$CED'")"
  "table: price_rules update|2|change|$(DO "update price_rules set club_id = club_id where club_id = '$CED'")"
  "table: blocks delete|1|change|$(DO "delete from blocks where club_id = '$CED'")"
  "table: clubs rename|99|change|$(DO "update clubs set name = concat(name, ' x') where id = '$CED'")"
  "table: club_staff insert|99|change|insert into club_staff (club_id, profile_id, role) values ('$CED', 'c9000000-0000-4000-8000-00000000a006', 'receptionist')"
  # bookings: no admin can see club bookings row by row since M1 (0126), so a direct delete reaches nothing either way
  "table: bookings delete|99|none|$(DO "delete from bookings where id = '$B'")"
  "add_club_staff|99|change|select add_club_staff('$CED', 'player@club090.test')"
  "remove_club_staff|99|change|select remove_club_staff('$CED', 'c9000000-0000-4000-8000-00000000a003')"
  # MatchSlot duties: the admin keeps them under either setting (DECISIONS.md D-A1)
  "duty: clubs service fee|99|duty|$(DO "update clubs set service_fee_usd = service_fee_usd + 0.5 where id = '$CED'")"
  "duty: set_club_payment_mode|99|duty|select set_club_payment_mode('$CED', 'desk')"
  "duty: admin_set_club_owner|99|duty|select admin_set_club_owner('$CED', 'c9000000-0000-4000-8000-00000000a001', 'matrix')"
)
# WS10 (13 Dec), on by default since the F-R1/R-2 correction (REVOKED=0 leaves them out): four more callers, made on
# the scratch copy from Cedars' own staff states:
#   removed  = a receptionist whose membership row was deleted          -> expected as a player (rank 0)
#   demoted  = a manager made receptionist                               -> expected as a receptionist (rank 1)
#   closing  = a manager whose account closure has started (still a member, token still valid) -> expected: refused
#   suspended= a manager suspended by the platform (account_suspensions) -> expected: refused
CALLERS=(anon player other_club_staff receptionist manager owner admin)
REVOKED=${REVOKED:-1}
if [ "$REVOKED" = 1 ]; then
  for x in removed:e1 demoted:e2 closing:e3 suspended:e4; do
    k=${x%%:*}; u=c9000000-0000-4000-8000-0000000000${x##*:}
    q "insert into auth.users (id, email) values ('$u', '$k@revoked.test'); update profiles set name = 'Revoked $k', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = '$u';
       insert into club_staff (club_id, profile_id, role) values ('$CED', '$u', '$([ $k = removed ] && echo receptionist || echo manager)')" >/dev/null
    WHO[$k]=$u; CALLERS+=("$k")
  done
  q "delete from club_staff where profile_id = '${WHO[removed]}'; update club_staff set role = 'receptionist' where profile_id = '${WHO[demoted]}';
     insert into account_deletions (subject_id, requested_via, status, closing_at) values ('${WHO[closing]}', 'app', 'closing', now());
     insert into account_suspensions (profile_id, reason, suspended_by) values ('${WHO[suspended]}', 'matrix', '${WHO[admin]}')" >/dev/null
  RANK[removed]=0; RANK[demoted]=1; RANK[closing]=-1; RANK[suspended]=-1
  for k in removed demoted closing suspended; do echo "caller $k: membership $(q "select coalesce((select role from club_staff where club_id = '$CED' and profile_id = '${WHO[$k]}'), 'none')"), closing $(q "select deletion_requested('${WHO[$k]}')"), suspended $(q "select exists (select 1 from account_suspensions where profile_id = '${WHO[$k]}')")"; done
fi
n=0; f=0; rows=()
# S3 (review 10 Dec): a missing or misspelt setting must behave as 'refused' (fail closed)
for admin_mode in refused allowed missing Allowed; do   # refused first: D-A1 as decided (11 Dec), every caller
  if [ "$admin_mode" = missing ]; then q "delete from app_settings where key = 'club090.admin_club_changes'" >/dev/null
  else q "insert into app_settings (key, value) values ('club090.admin_club_changes', '$admin_mode') on conflict (key) do update set value = excluded.value" >/dev/null; fi
  for p in "${PATHS[@]}"; do
    IFS='|' read -r label min kind sql mode <<< "$p"
    for who in "${CALLERS[@]}"; do
      [ "$admin_mode" != refused ] && [ "$who" != admin ] && continue     # the later passes re-check the admin only
      err=$(call "$who" "$sql" "$([ "${mode:-}" = svc ] && echo svc || echo user)")
      if gate "$err" || { [ "${mode:-}" = nf ] && [[ "$err" == not_found* ]]; }; then got=refused; else got=through; fi
      if [ "$kind" = none ]; then want=refused
      elif [ "$who" = admin ] && { [ "$kind" = money ] || [ "$kind" = memberread ]; }; then want=refused   # WS23: never a platform admin, whatever D-A1 says
      elif [ "$who" = admin ]; then want=$([ "$kind" != change ] || [ "$admin_mode" = allowed ] && echo through || echo refused)
      else want=$([ "${RANK[$who]}" -ge "$min" ] && echo through || echo refused); fi
      n=$((n+1)); [ "$got" = "$want" ] || { f=$((f+1)); echo "FAIL $label as $who (admin changes $admin_mode): wanted $want, got $got${err:+ ($err)}"; }
      rows+=("$label|$who|$admin_mode|$got")
    done
  done
done
q "update app_settings set value = 'refused' where key = 'club090.admin_club_changes'" >/dev/null 2>&1 || q "insert into app_settings (key, value) values ('club090.admin_club_changes', 'refused')" >/dev/null
echo "$n calls checked (${#PATHS[@]} paths × 7 callers with D-A1 as decided (refused), then the admin again with admin_club_changes allowed, missing and misspelt)"
printf '%s\n' "${rows[@]}" | awk -F'|' '$3 == "allowed" { m[$1] = m[$1] sprintf(" %s:%s", substr($2, 1, 5), $4 == "through" ? "Y" : "-") } END { for (k in m) printf "  %-38s%s\n", k, m[k] }' | sort
echo; echo "$n checks, $f failed"
[ "$f" = 0 ] && echo "ACCESS MATRIX: PASS" || { echo "ACCESS MATRIX: FAIL"; exit 1; }
