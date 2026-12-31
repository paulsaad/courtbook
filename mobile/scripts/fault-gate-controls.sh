#!/usr/bin/env bash
# 13 Dec (Paul item 2): deliberate-breakage controls for the fixture-only test fault, unit level. LOCAL ONLY.
# Each control breaks ONE restriction in lib/testFaults.ts, runs the unit tests, and must see them fail; the file is
# restored from its saved copy and checked by hash whatever happens. The real-database journey controls (C1-C4) are in
# e2e/journeys/lost-response-run.sh.
set -u
cd "$(dirname "$0")/.."
F=lib/testFaults.ts; SAVE=$(mktemp); cp "$F" "$SAVE"; H=$(sha256sum "$F" | cut -d' ' -f1)
restore() { cp "$SAVE" "$F"; [ "$(sha256sum "$F" | cut -d' ' -f1)" = "$H" ] || { echo "RESTORE FAILED: $F"; exit 9; }; }
trap 'restore; rm -f "$SAVE"' EXIT
T="__tests__/testFaults.test.ts __tests__/testBuild.test.tsx __tests__/testFaultStrip.test.tsx"
npx jest $T > /tmp/fgc-base.log 2>&1 || { echo "FAULT GATE CONTROLS: baseline FAILS"; exit 1; }
rc=0
control() {
  restore; perl -0pi -e "$2" "$F"
  if cmp -s "$F" "$SAVE"; then echo "CONTROL $1: NOT APPLIED"; rc=1; return; fi
  if npx jest $T > /tmp/fgc-$1.log 2>&1; then echo "CONTROL $1: NOT CAUGHT ($3)"; rc=1; else echo "CONTROL $1: CAUGHT ($3; failing: $(grep -cE '^  ● ' /tmp/fgc-$1.log))"; fi
}
control U1 's/let available = installedVariant === "staging";/let available = true;/' "offered in every build, live included"
control U2 's/let fault: Fault = "off";/let fault: Fault = "answer-lost";/' "on by default"
control U3 's/!FIXTURE_ACCOUNT_ID\.test\(user\?\.id \?\? ""\) \|\| //' "fixture account id not checked"
control U4 's/!\/\^dfx-090-\/\.test\(club\?\.fixture_generation \?\? ""\)/false/' "fixture club mark not checked"
control U5 's/import \{ installedVariant \} from "\.\/appIdentity";/import { installedVariant } from ".\/appIdentity";\nimport { TEST_BUILD } from ".\/testBuild";/; s/let available = installedVariant === "staging";/let available = TEST_BUILD;/' "the old mechanism back (any test build)"
control U6 's/if \(fault !== "off" && acted\.has\(token\)\)/if (fault !== "off")/' "lookups held back for every attempt"
restore
[ $rc = 0 ] && echo "FAULT GATE CONTROLS: PASS (6 caught)" || echo "FAULT GATE CONTROLS: FAIL"
exit $rc
