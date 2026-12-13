#!/usr/bin/env bash
# WS5 (13 Dec): lost-response recovery qualification + deliberate-breakage controls. LOCAL ONLY.
#   bash e2e/journeys/lost-response-run.sh [stage]      (from mobile/; default 090s8)
# 1. lost-response.journey.tsx must pass 10 of 10 on a freshly built database.
# 2. Each control breaks ONE rule of the app's reservation store (lib/pendingReservation.ts) in place, runs the journey,
#    and must see the named cases FAIL; the file is restored from its saved copy whatever happens (and checked by hash).
#    C1 "absent" believed before the quiet time        -> L2 and L4 must fail
#    C2 a retry after "not booked" sends a NEW token    -> L2 must fail
#    C3 a second Reserve is allowed while one is open (both layers removed: the submit check and the stored-record
#       write's refusal of another attempt; either one alone still blocks, as seen when only the first is removed) -> L10 must fail
set -u
cd "$(dirname "$0")/../.."
stage=${1:-090m}   # 13 Dec: the reviewed drafts (090s8 pins older ones)
F=lib/pendingReservation.ts
SAVE=$(mktemp); cp "$F" "$SAVE"; H=$(sha256sum "$F" | cut -d' ' -f1)
restore() { cp "$SAVE" "$F"; [ "$(sha256sum "$F" | cut -d' ' -f1)" = "$H" ] || { echo "RESTORE FAILED: $F"; exit 9; }; }
trap 'restore; rm -f "$SAVE"' EXIT
run() { bash e2e/journeys/run.sh "$stage" e2e/journeys/lost-response.journey.tsx 2>&1; }
failed() { echo "$1" | grep -oE '● .* › L[0-9]+ ' | grep -oE 'L[0-9]+' | sort -u | tr '\n' ' '; }

out=$(run); echo "$out" | grep -E "Tests:"
echo "$out" | grep -q "Tests:       10 passed, 10 total" || { echo "LOST-RESPONSE: FAIL (baseline)"; exit 1; }

rc=0
control() {  # name, perl substitution, cases that must fail
  local name=$1 sub=$2 want=$3
  restore
  perl -0pi -e "$sub" "$F"
  if cmp -s "$F" "$SAVE"; then echo "CONTROL $name: NOT APPLIED (pattern not found)"; rc=1; return; fi
  local o; o=$(run); local got; got=$(failed "$o")
  local miss=""; for c in $want; do case " $got " in *" $c "*) ;; *) miss="$miss $c";; esac; done
  if [ -z "$miss" ]; then echo "CONTROL $name: CAUGHT (applied; failing: $got)"; else echo "CONTROL $name: NOT CAUGHT (missing:$miss; failing: $got)"; rc=1; fi
}
control C1 's/r\.kind === "absent" && now >= p\.quietAfter/r.kind === "absent"/' "L2 L4"
control C2 's/\? this\.retry\.attempt\n/? this.deps.newAttempt({ mode: sel.mode, clubId: sel.clubId, courtId: sel.courtId, start, end: new Date(start.getTime() + sel.minutes * 60_000), quote: sel.quote ?? null })\n/' "L2"
control C3 's/if \(this\.busy \|\| this\.mine\(\)\) return "blocked";/if (this.busy) return "blocked";/; s/if \(cur && cur\.token !== p\.token\) return \{ kind: "other" as const, stored: cur \};//' "L10"
restore
[ $rc = 0 ] && echo "LOST-RESPONSE: PASS (10 of 10, 3 controls caught)" || echo "LOST-RESPONSE: FAIL"
exit $rc
