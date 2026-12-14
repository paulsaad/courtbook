#!/usr/bin/env bash
# M12.1 (0105) fee-only payments: attempts, charges, refunds, cancellations — then mutation checks: each deliberate
# mistake in 0105 must make the suite fail. LOCAL ONLY (refuses any database but the local courtbook_test).
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh && PSQL="sudo -u postgres psql" bash supabase/tests/payments/fee_online.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
MIG=supabase/migrations/0105_fee_online_payments.sql
where=$($PSQL -At -d courtbook_test -c "select current_database()||'@'||coalesce(host(inet_server_addr()),'local-socket')" 2>/dev/null)
case "$where" in courtbook_test@local-socket|courtbook_test@127.0.0.1|courtbook_test@::1) ;; *) echo "refusing: $where"; exit 2;; esac
T=courtbook_test
suite() { $PSQL -d $T -X -q -At -f supabase/tests/payments/fee_online_tests.sql 2>&1; }
# every function in courtbook_test, to show the run left them exactly as they were
fp() { $PSQL -At -d courtbook_test -c "select md5(string_agg(p.proname || pg_get_functiondef(p.oid), '' order by p.proname, p.oid)) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'"; }
before=$(fp)
out=$(suite)
echo "$out" | grep -v "^$"
status=PASS
echo "$out" | grep -qE "^(FAIL|psql)|ERROR" && status=FAIL

echo "== mutation checks (each mutant must make the suite fail)"
# Mutants are loaded into a scratch copy, never into courtbook_test: putting 0105 back afterwards would also undo
# every later migration that replaced one of its functions, and later suites would test old code.
T=courtbook_fee_mut
$PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T template courtbook_test" >/dev/null || { echo "could not make the scratch copy"; exit 2; }
trap '$PSQL -q -d postgres -c "drop database if exists courtbook_fee_mut" >/dev/null 2>&1' EXIT
# name | text in 0105 | replacement
MUTANTS=(
  "M1 a wrong amount confirms|elsif p_amount <> a.amount_usd then|elsif false then"
  "M2 a wrong currency confirms|if v_currency <> a.currency then|if false then"
  "M3 a duplicate success confirms again (no duplicate rule)|elsif p.status = 'paid' then v_outcome := 'duplicate'; v_reason := 'duplicate';|"
  "M4 a failed attempt kills the hold|             finished_at = now(), last_checked_at = now(), checks = checks + 1 where id = a.id;\n      return p_result;|             finished_at = now(), last_checked_at = now(), checks = checks + 1 where id = a.id;\n      update bookings set status = 'expired' where id = b.id and status = 'pending';\n      return p_result;"
  "M5 the player's cancellation refunds the fee|    if p_cause <> 'club' then return false; end if;|"
  "M6 no limit on attempts|  if v_n >= 3 then raise exception 'attempts_exhausted'; end if;|"
  "M7 a new attempt after the hold's deadline|  if b.hold_expires_at is null or b.hold_expires_at <= now() then raise exception 'hold_expired'; end if;|"
  "M8 club staff may complete a fee refund|  if not is_admin() then raise exception 'forbidden'; end if;\n  if p_method|  if p_method"
  "M9 mark_refunded accepts the fee|  if p.kind = 'fee_only' then raise exception 'courtbook_fee_refund'; end if;|"
  "M10 a late success is not recorded|  v_real := a.provider <> 'simulated';|  if not (p.status = 'pending' and b.status = 'pending') then return 'late'; end if; v_real := a.provider <> 'simulated';"
  "M11 a refund can be recorded twice|    if c.refund_reference = v_ref and c.refund_amount = p_amount then return 'already_refunded'; end if;\n    raise exception 'already_refunded';|    null;"
  "M12 a \$0 fee takes the online path|    if c.service_fee_usd = 0 then|    if false then"
  "M13 any amount refunded|  if p_amount is distinct from c.amount then raise exception 'refund_amount_mismatch'; end if;|"
  "M15 two unresolved attempts allowed at once|  if exists (select 1 from payment_attempts where payment_id = p.id and status in ('starting', 'open')) then\n    raise exception 'attempt_in_progress';\n  end if;|"
  "M16 an extra charge proven by the provider's records is dropped|    values (a.provider, v_ref, a.id, a.payment_id, a.club_id, p_amount, v_currency, a.provider <> 'simulated',\n            'refund_due', 'extra_charge', now())\n    on conflict (provider, provider_ref) do nothing;|    select 1 where false;"
  "M17 a callback may add a charge to a paid attempt|    raise exception 'attempt_evidence_conflict';|    v_outcome := null;"
  "M18 refunding an extra charge marks the booking's fee refunded|provider_ref = c.attempt_id::text and c.reason is distinct from 'extra_charge';|provider_ref = c.attempt_id::text;"
  "M19 a recorded reference counts as recorded whatever its evidence|  if c.amount = p_amount and c.currency = p_currency and c.attempt_id is not distinct from p_attempt then return true; end if;|  return true;"
  "M14 an unmatched charge is dropped|  insert into fee_charges (provider, provider_ref, amount, currency, collected, disposition, reason, refund_due_at)\n  values (p_provider, v_ref, p_amount, v_currency, p_provider <> 'simulated', 'refund_due', 'unmatched', now())\n  on conflict (provider, provider_ref) do nothing;|"
)
# 0109 review (S1): each mutant is made in the definition IN FORCE — the newest of 0109, 0108, 0105 that contains the
# text — and loaded into a fresh copy of courtbook_test. A mutant of 0105 is followed by 0108 and 0109 again, so the
# functions they replaced are theirs again (reloading 0105 alone put back 0105's record_attempt_result, which breaks
# 0109's end_reason constraint: every mutant then "failed" for that reason, not its own). X0, a no-op, must pass.
# 0132 (payment state) replaced start_payment_attempt, record_attempt_result, abandon_payment_attempt, hold_slot and
# attempts_to_check again, and 0133 moved hold_slot's body to hold_slot_core: they are the newest definitions in force,
# and are loaded again after any older mutant.
LATER=(supabase/migrations/0108_closed_account_fee_payments.sql supabase/migrations/0109_m12_late_charges_release_actor.sql supabase/migrations/0132_payment_state.sql supabase/migrations/0133_legacy_booking_expand.sql)
MUTANTS=("X0 no-op control (must NOT be caught)|-- Lock order everywhere: club (share)|-- Lock order everywhere: club (share)" "${MUTANTS[@]}")
fresh() { $PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T template courtbook_test" >/dev/null; }
# 0.9.0 (14 Dec, rc2 numbered CI): 0136 rewrote the gates of mark_refunded, payments_summary, payments_list, refunds_due
# and club_balances in place, and 0149 revoked internal helpers; neither can be loaded again. Reloading 0105 (and the
# files after it) put back 0105's ungated functions and grants, so even the no-op control X0 failed. At the 0.9.0 stage
# each mutant is therefore made in the one function definition in force (pg_get_functiondef in courtbook_test) that
# contains the text, and only that function is replaced in the copy; nothing else is reloaded.
STAGE090=$($PSQL -At -d courtbook_test -c "select to_regclass('public.club_access_log') is not null")
inforce() {   # $1 = mutated SQL file to write; FROM/TO in the environment; prints the function's name, exit 1 unless exactly one
  local defs; defs=$(mktemp /tmp/m0105d.XXXXXX)
  # psql substitutes :'from' only in what it reads, not in -c
  echo "select p.oid::regprocedure::text || chr(1) || pg_get_functiondef(p.oid) || chr(2) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and position(:'from' in pg_get_functiondef(p.oid)) > 0;" \
    | $PSQL -X -At -d courtbook_test -v from="$(printf '%b' "$FROM")" > "$defs"
  python3 - "$defs" "$1" <<'PYM'
import os, sys
f = os.environ['FROM'].replace('\\n', '\n'); t = os.environ['TO'].replace('\\n', '\n')
items = [x for x in open(sys.argv[1]).read().split('\x02') if '\x01' in x]
if len(items) != 1: sys.exit(1)
name, body = items[0].lstrip('\n').split('\x01', 1)
if body.count(f) != 1: sys.exit(1)
open(sys.argv[2], 'w').write(body.replace(f, t) + ';\n'); print(name)
PYM
  local rc=$?; rm -f "$defs"; return $rc
}
caught=0; total=0
for m in "${MUTANTS[@]}"; do
  name=${m%%|*}; rest=${m#*|}; from=${rest%%|*}; to=${rest#*|}
  if [ "$STAGE090" = t ]; then
    # two texts are not in any function in force: X0's is a file comment (outside every function), and M5's rule was
    # rewritten by 0114/0127 (club or platform). The same mutation is made on the text in force.
    case "$name" in
      X0*) from="  if p.kind = 'fee_only' then raise exception 'courtbook_fee_refund'; end if;"; to="$from";;   # mark_refunded, unchanged
      M5*) from="    if p_cause not in ('club', 'platform') then return false; end if;"; to="";;                # settle_payment_on_cancel
    esac
    tmp=$(mktemp /tmp/m0105.XXXXXX); chmod 644 "$tmp"
    target=$(FROM="$from" TO="$to" inforce "$tmp") || { echo "  MUTANT NOT APPLIED: $name (not exactly one function in force contains it)"; status=FAIL; rm -f "$tmp"; continue; }
    fresh
    $PSQL -q -d $T -v ON_ERROR_STOP=1 -1 -f "$tmp" >/dev/null 2>&1 || { echo "  MUTANT DID NOT LOAD: $name ($target)"; status=FAIL; rm -f "$tmp"; continue; }
    mo=$(suite)
    hit=no; echo "$mo" | grep -qE "^(FAIL|psql)|ERROR" && hit=yes
    if [[ "$name" == X0* ]]; then
      if [ $hit = no ]; then echo "  ok      $name (in force: $target)"; else echo "  FAIL    $name was caught: the harness itself fails ($(echo "$mo" | grep -m1 -E '^FAIL|ERROR' | cut -c1-90))"; status=FAIL; fi
    else
      total=$((total+1))
      if [ $hit = yes ]; then caught=$((caught+1)); echo "  caught  $name in force: $target ($(echo "$mo" | grep -m1 '^FAIL' | cut -c1-70))"
      else echo "  MISSED  $name (in force: $target)"; status=FAIL; fi
    fi
    rm -f "$tmp"; continue
  fi
  target=""
  for f in supabase/migrations/0133_legacy_booking_expand.sql supabase/migrations/0132_payment_state.sql supabase/migrations/0109_m12_late_charges_release_actor.sql supabase/migrations/0108_closed_account_fee_payments.sql "$MIG"; do   # newest first
    [ -f "$f" ] || continue
    FROM="$from" python3 -c "import os,sys; f=os.environ['FROM'].replace('\\\\n','\n'); sys.exit(0 if open(sys.argv[1]).read().count(f)==1 else 1)" "$f" && { target=$f; break; }
  done
  [ -n "$target" ] || { echo "  MUTANT NOT APPLIED: $name"; status=FAIL; continue; }
  tmp=$(mktemp /tmp/m0105.XXXXXX); chmod 644 "$tmp"   # read by the database's own user
  FROM="$from" TO="$to" python3 -c "import os,sys; s=open(sys.argv[1]).read(); f=os.environ['FROM'].replace('\\\\n','\n'); t=os.environ['TO'].replace('\\\\n','\n'); n=s.count(f); assert n==1, (n, f); open(sys.argv[2],'w').write(s.replace(f,t))" "$target" "$tmp" \
    || { echo "  MUTANT NOT APPLIED: $name"; status=FAIL; rm -f "$tmp"; continue; }
  fresh
  loaded=ok
  $PSQL -q -d $T -v ON_ERROR_STOP=1 -1 -f "$tmp" >/dev/null 2>&1 || loaded=no
  # every migration newer than the one mutated is loaded again after it, so only the mutated definition differs
  if [ $loaded = ok ]; then
    newer=no
    for f in "$MIG" "${LATER[@]}"; do
      if [ $newer = yes ] && [ -f "$f" ]; then $PSQL -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>&1 || loaded=no; fi
      [ "$f" = "$target" ] && newer=yes
    done
  fi
  [ $loaded = ok ] || { echo "  MUTANT DID NOT LOAD: $name ($(basename "$target"))"; status=FAIL; rm -f "$tmp"; continue; }
  mo=$(suite)
  hit=no; echo "$mo" | grep -qE "^(FAIL|psql)|ERROR" && hit=yes
  if [[ "$name" == X0* ]]; then
    if [ $hit = no ]; then echo "  ok      $name (in $(basename "$target"))"; else echo "  FAIL    $name was caught: the harness itself fails ($(echo "$mo" | grep -m1 -E '^FAIL|ERROR' | cut -c1-90))"; status=FAIL; fi
  else
    total=$((total+1))
    if [ $hit = yes ]; then caught=$((caught+1)); echo "  caught  $name in $(basename "$target") ($(echo "$mo" | grep -m1 '^FAIL' | cut -c1-70))"
    else echo "  MISSED  $name (in $(basename "$target"))"; status=FAIL; fi
  fi
  rm -f "$tmp"
done
[ "$(fp)" = "$before" ] || { echo "courtbook_test's functions changed during the run"; status=FAIL; }
echo "mutants caught: $caught of $total"
echo "RESULT: $status"
[ $status = PASS ]
