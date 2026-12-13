#!/usr/bin/env bash
# WS5 (13 Dec): lost-response recovery qualification + deliberate-breakage controls. LOCAL ONLY.
#   bash e2e/journeys/lost-response-run.sh [stage]      (from mobile/; default 090s8)
# 1. lost-response.journey.tsx (10) and fault-gate.journey.tsx (4) must pass 14 of 14 on a freshly built database.
# 2. Each control breaks ONE rule of the app's reservation store (lib/pendingReservation.ts) in place, runs the journey,
#    and must see the named cases FAIL; the file is restored from its saved copy whatever happens (and checked by hash).
#    C1 "absent" believed before the quiet time        -> L2 and L4 must fail
#    C2 a retry after "not booked" sends a NEW token    -> L2 must fail
#    C3 a second Reserve is allowed while one is open (both layers removed: the submit check and the stored-record
#       write's refusal of another attempt; either one alone still blocks, as seen when only the first is removed) -> L10 must fail
set -u
cd "$(dirname "$0")/../.."
stage=${1:-090m}   # 13 Dec: the reviewed drafts (090s8 pins older ones)
F=lib/pendingReservation.ts; G=lib/testFaults.ts
SAVE=$(mktemp); cp "$F" "$SAVE"; H=$(sha256sum "$F" | cut -d' ' -f1)
SAVEG=$(mktemp); cp "$G" "$SAVEG"; HG=$(sha256sum "$G" | cut -d' ' -f1)
restore() { cp "$SAVE" "$F"; cp "$SAVEG" "$G"; [ "$(sha256sum "$F" | cut -d' ' -f1)" = "$H" ] && [ "$(sha256sum "$G" | cut -d' ' -f1)" = "$HG" ] || { echo "RESTORE FAILED"; exit 9; }; }
trap 'restore; rm -f "$SAVE" "$SAVEG"' EXIT
run() { bash e2e/journeys/run.sh "$stage" e2e/journeys/lost-response.journey.tsx e2e/journeys/fault-gate.journey.tsx 2>&1; }
failed() { echo "$1" | grep -oE '● .* › [LF][0-9]+[a-z]? ' | grep -oE '[LF][0-9]+[a-z]?' | sort -u | tr '\n' ' '; }

out=$(run); echo "$out" | grep -E "Tests:"
echo "$out" | grep -q "Tests:       15 passed, 15 total" || { echo "LOST-RESPONSE: FAIL (baseline)"; exit 1; }

rc=0
control() {  # name, perl substitution, cases that must fail [, file]
  local name=$1 sub=$2 want=$3 file=${4:-$F}
  restore
  perl -0pi -e "$sub" "$file"
  if cmp -s "$F" "$SAVE" && cmp -s "$G" "$SAVEG"; then echo "CONTROL $name: NOT APPLIED (pattern not found)"; rc=1; return; fi
  local o; o=$(run); local got; got=$(failed "$o")
  local miss=""; for c in $want; do case " $got " in *" $c "*) ;; *) miss="$miss $c";; esac; done
  if [ -z "$miss" ]; then echo "CONTROL $name: CAUGHT (applied; failing: $got)"; else echo "CONTROL $name: NOT CAUGHT (missing:$miss; failing: $got)"; rc=1; fi
}
control C1 's/r\.kind === "absent" && now >= p\.quietAfter/r.kind === "absent"/' "L2 L4"
control C2 's/\? this\.retry\.attempt\n/? this.deps.newAttempt({ mode: sel.mode, clubId: sel.clubId, courtId: sel.courtId, start, end: new Date(start.getTime() + sel.minutes * 60_000), quote: sel.quote ?? null })\n/' "L2"
control C3 's/if \(this\.busy \|\| this\.mine\(\)\) return "blocked";/if (this.busy) return "blocked";/; s/if \(cur && cur\.token !== p\.token\) return \{ kind: "other" as const, stored: cur \};//' "L10"
#    C4 (13 Dec) the fixture gate lets every account and club through  -> F1 and F2 must fail
control C4 's/const realGate: Gate = async \(clubId\) => \{/const realGate: Gate = async (clubId) => { if (clubId) return { ok: true };/' "F1 F2" "$G"
#    C5 the fixture ACCOUNT id is not checked (email alone)  -> F1b must fail
control C5 's/!FIXTURE_ACCOUNT_ID\.test\(user\?\.id \?\? ""\) \|\| //' "F1b" "$G"
#    C6 the fixture CLUB mark is not checked                   -> F2 must fail
control C6 's/!\/\^dfx-090-\/\.test\(club\?\.fixture_generation \?\? ""\)/false/' "F2" "$G"
restore
[ $rc = 0 ] && echo "LOST-RESPONSE: PASS (15 of 15 incl. the fixture gate, 6 controls caught)" || echo "LOST-RESPONSE: FAIL"
exit $rc
