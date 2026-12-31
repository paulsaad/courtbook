#!/usr/bin/env bash
# WS3 (Aux, 13 Dec): runs web browser journeys with the JOURNEY's clock moved, so that the day it books (now + N days,
# Beirut) falls on each weekday, and so that the journey starts just before / just after midnight Beirut. LOCAL ONLY.
# Only the journey processes are shifted (a `node` wrapper first on PATH adds a preload for supabase/tests/web_e2e/*.mjs);
# the website server, PostgREST and Postgres keep the real clock. Nothing in the journeys or run.sh is changed.
#
#   PSQL="sudo -u postgres psql" bash supabase/tests/web_e2e/aux_calendar_matrix.sh weekdays [journey...]
#   ... midnight [journey...]       23:55 and 00:05 Beirut
#   ... repeat N [journey...]       N plain runs
#   ... order [journey...]          the journey first, then last, among the CI list
# Needs courtbook_test built by supabase/tests/run.sh (the full core suite) first, as in CI.
set -u
cd "$(dirname "$0")/../../.."
mode=${1:?weekdays|midnight|repeat N|order}; shift
if [ "$mode" = repeat ]; then N=${1:?N}; shift; fi
J=${*:-price_acceptance}
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
REAL_NODE=$(command -v node)
cat > "$W/shift.mjs" <<'EOF'
const s = Number(process.env.AUX_JOURNEY_SHIFT_MS || 0);
if (s) {
  const R = Date;
  class D extends R { constructor(...a) { if (a.length === 0) super(R.now() + s); else super(...a); } static now() { return R.now() + s; } }
  globalThis.Date = D;
}
EOF
cat > "$W/node" <<EOF
#!/usr/bin/env bash
case "\${1:-}" in supabase/tests/web_e2e/*.mjs) exec "$REAL_NODE" --import "$W/shift.mjs" "\$@";; esac
exec "$REAL_NODE" "\$@"
EOF
chmod +x "$W/node"
CI_LIST="staff_calendar walkin_ids player_booking courts_list games read_rules admin_layout price_acceptance route_access a11y_responsive club_onboarding"
# ms to add (zero or negative) so that the journey's "now" is at Beirut wall time HH:MM on a day whose (+6 d) target has weekday wd (0=Sun)
shift_for() { python3 - "$@" <<'EOF'
import sys, datetime as dt, zoneinfo
mode, a = sys.argv[1], sys.argv[2:]
tz = zoneinfo.ZoneInfo("Asia/Beirut"); now = dt.datetime.now(tz)
if mode == "wd":
    wd = int(a[0]); t = now
    for d in range(0, -7, -1):        # backwards: every target stays within the next 7 days (the booking range)
        c = now + dt.timedelta(days=d)
        if (c + dt.timedelta(days=6)).isoweekday() % 7 == wd: t = c; break
    print(int((t - now).total_seconds() * 1000) + 0)
else:
    hh, mm = map(int, a[0].split(":"))
    t = now.replace(hour=hh, minute=mm, second=0, microsecond=0)
    if t > now: t -= dt.timedelta(days=1)   # the most recent such instant (backwards: target stays in range)
    print(int((t - now).total_seconds() * 1000))
EOF
}
# weekdays: a temporary copy of each journey in which ONLY the line choosing the booking day (`const day = ...`) adds
# AUX_DAY_SHIFT_MS; tokens and everything else keep the real clock. Refuses if that line is not found exactly once.
dayshift_copy() {  # journey -> name of the copy
  local src=supabase/tests/web_e2e/$1.mjs dst=supabase/tests/web_e2e/zz_aux_dayshift_$1.mjs
  [ "$(grep -c '^const day = .*Date\.now()' "$src")" = 1 ] || { echo "no single 'const day = ... Date.now()' line in $src" >&2; return 1; }
  perl -pe 's/^(const day = .*?)Date\.now\(\)/$1(Date.now() + Number(process.env.AUX_DAY_SHIFT_MS || 0))/' "$src" > "$dst"
  COPIES="${COPIES:-} $dst"; echo "zz_aux_dayshift_$1"
}
trap 'rm -rf "$W"; rm -f ${COPIES:-}' EXIT
run() {  # label, shift ms, journeys
  local label=$1 ms=$2; shift 2
  local out; out=$(PATH="$W:$PATH" AUX_JOURNEY_SHIFT_MS=$ms AUX_DAY_SHIFT_MS=${AUX_DAY_SHIFT_MS:-0} JOURNEYS="$*" bash supabase/tests/web_e2e/run.sh 2>&1); local rc=$?
  local day; day=$(echo "$out" | grep -oE "on 20[0-9]{2}-[0-9]{2}-[0-9]{2}" | head -1)
  local s; s=$(echo "$out" | grep -E "^summary:" | tr '\n' ';')
  printf '%-22s shift %9s ms day %10s ms  %s  rc=%s  %s\n' "$label" "$ms" "${AUX_DAY_SHIFT_MS:-0}" "${day:-?}" "$rc" "$s"
  [ $rc = 0 ] || { echo "$out" | grep -E "^FAIL|^     " | head -6; }
  return $rc
}
rc=0
case "$mode" in
  weekdays) C=""; for x in $J; do c=$(dayshift_copy "$x") || exit 2; C="$C $c"; COPIES="${COPIES:-} supabase/tests/web_e2e/$c.mjs"; done
            for wd in 0 1 2 3 4 5 6; do AUX_DAY_SHIFT_MS=$(shift_for wd $wd) run "target weekday $wd" 0 $C || rc=1; done ;;
  # the day line computes exactly what it would at 23:55 and 00:05 Beirut (the whole-clock shift can only be used within
  # an hour of the real instant: the journeys' own sign-in tokens expire after an hour). The server keeps the real clock.
  midnight) C=""; for x in $J; do c=$(dayshift_copy "$x") || exit 2; C="$C $c"; COPIES="${COPIES:-} supabase/tests/web_e2e/$c.mjs"; done
            for t in 23:55 00:05; do AUX_DAY_SHIFT_MS=$(shift_for at $t) run "Beirut $t" 0 $C || rc=1; done ;;
  repeat)   for i in $(seq 1 "$N"); do run "repeat $i" 0 $J || rc=1; done ;;
  order)    rest=$(for x in $CI_LIST; do case " $J " in *" $x "*) ;; *) printf '%s ' "$x";; esac; done)
            run "first" 0 $J $rest || rc=1; run "last" 0 $rest $J || rc=1 ;;
esac
[ $rc = 0 ] && echo "CALENDAR MATRIX ($mode): PASS" || echo "CALENDAR MATRIX ($mode): FAIL"
exit $rc
