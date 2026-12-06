#!/usr/bin/env bash
# Local test of .github/scripts/approved-build-gate.sh with a fake `eas build:view` and a fake fingerprint (no network).
#   bash .github/tests/approved-build-gate.test.sh
# Protects: an update is accepted only against the named, approved builds — the right platform, finished, on the
# channel, same version and runtime, same fingerprint — and refused when anything is missing, different or unreadable.
set -u
here=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin" "$work/app" "$work/builds"
echo '{"expo":{"version":"0.7.0"}}' > "$work/app/app.json"
cat > "$work/bin/eas" <<'FAKE'
#!/usr/bin/env bash
[ "$1" = build:view ] || exit 2
f="$BUILDS/$2.json"; [ -f "$f" ] || { echo "not found" >&2; exit 1; }; cat "$f"
FAKE
chmod +x "$work/bin/eas"
printf '#!/usr/bin/env bash\ncase "$1" in ios) echo "$FP_IOS";; android) echo "$FP_AND";; esac\n' > "$work/bin/fp"; chmod +x "$work/bin/fp"
A=7b9371a8-d4f4-47ed-b85d-c1796a299fe9; I=b2397fa4-f8d9-4bde-9cda-96e87bc4ad40; X=11111111-2222-3333-4444-555555555555
build() { # id platform status channel appVersion runtime fingerprint
  printf '{"id":"%s","platform":"%s","status":"%s","channel":"%s","appVersion":"%s","runtimeVersion":"%s","fingerprintHash":"%s"}' "$@" > "$work/builds/$1.json"; }
good() { rm -f "$work/builds/"*; build $A ANDROID FINISHED staging 0.7.0 0.7.0 fa; build $I IOS FINISHED staging 0.7.0 0.7.0 fi; }
pass=0; fail=0
check() { if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "ok   $1"; else fail=$((fail+1)); echo "FAIL $1  [got: $2 | want: $3]"; cat "$work/out"; fi; }
run() { (cd "$work/app" && PATH="$work/bin:$PATH" BUILDS="$work/builds" FP_IOS="${FP_IOS:-fi}" FP_AND="${FP_AND:-fa}" FINGERPRINT_CMD=fp \
  bash "$here/scripts/approved-build-gate.sh" staging "$1" "$2" > "$work/out" 2>&1); echo $?; }

good
check "both approved builds, both platforms: accepted" "$(run "ios android" "$A,$I")" 0
check "order and spaces in the list don't matter" "$(run "ios android" " $I , $A ")" 0
check "one platform needs only its own build" "$(run android "$A")" 0
check "no builds named: refused" "$(run "ios android" "")" 1
check "only the Android build named for an iOS update: refused" "$(run ios "$A")" 1
check "a build that doesn't exist: refused" "$(run android "$X")" 1
check "not a build id: refused" "$(run android "latest")" 1
good; build $X ANDROID FINISHED staging 0.7.0 0.7.0 fa
check "two Android builds named: refused (one approved build per platform)" "$(run android "$A,$X")" 1
good; check "this code's Android fingerprint differs from the approved build: refused" "$(FP_AND=changed run android "$A")" 1
good; check "iOS fingerprint differs: refused" "$(FP_IOS=changed run "ios android" "$A,$I")" 1
good; build $A ANDROID FINISHED staging 0.7.0 0.7.0 ""; check "approved build with no recorded fingerprint: refused" "$(run android "$A")" 1
good; build $A ANDROID ERRORED staging 0.7.0 0.7.0 fa; check "approved build not finished: refused" "$(run android "$A")" 1
good; build $A ANDROID FINISHED preview 0.7.0 0.7.0 fa; check "approved build on another channel: refused" "$(run android "$A")" 1
good; build $A ANDROID FINISHED staging 0.6.0 0.6.0 fa; check "approved build at another version/runtime: refused" "$(run android "$A")" 1
good; build $A ANDROID FINISHED staging 0.7.0 0.7.1 fa; check "runtime differs from the version: refused" "$(run android "$A")" 1
good; check "the accepted run names the build and fingerprint" "$(run android "$A" >/dev/null; grep -c "matches approved build $A" "$work/out")" 1

# ── The real answer (workflow run #61, 5 Dec): `eas build:view <id> --json` from eas-cli 28.1.1 prints its GraphQL
# BuildFragment as is, nulls and __typename removed. channel, runtime and fingerprint are OBJECTS. Sanitized copies of
# the structure (URLs, account and actor values replaced; the channel object is the one run #61 printed).
real() { # id platform status channelName appVersion runtimeVersion fingerprintHash [extra jq filter]
  jq -n --arg id "$1" --arg pl "$2" --arg st "$3" --arg ch "$4" --arg av "$5" --arg rt "$6" --arg fp "$7" '{
    id: $id, status: $st, platform: $pl,
    artifacts: { buildUrl: "https://example.invalid/build", applicationArchiveUrl: "https://example.invalid/archive" },
    fingerprint: { id: "00000000-0000-0000-0000-00000000f1f1", hash: $fp },
    initiatingActor: { id: "00000000-0000-0000-0000-0000000000a1", displayName: "robot" },
    logFileUrls: [ "https://example.invalid/log" ],
    app: { id: "00000000-0000-0000-0000-0000000000b2", name: "MatchSlot Staging", slug: "courtbook", ownerAccount: { id: "00000000-0000-0000-0000-0000000000c3", name: "owner" } },
    updateChannel: { id: "01a1dfb7-8f88-72f2-b297-b75afbdbf895", name: $ch },
    distribution: "INTERNAL", buildProfile: "staging", appIdentifier: "app.matchslot.mobile.staging", sdkVersion: "58.0.0",
    appVersion: $av, appBuildVersion: "18", runtime: { id: "00000000-0000-0000-0000-0000000000d4", version: $rt },
    gitCommitHash: "5360fc01", priority: "NORMAL", createdAt: "2026-12-05T14:41:51.000Z", updatedAt: "2026-12-05T15:20:00.000Z",
    completedAt: "2026-12-05T15:20:00.000Z", isForIosSimulator: false, metrics: { buildDuration: 1000 } }'"${8:+ | $8}" > "$work/builds/$1.json"; }
RFA=1f46f08eaed8eb26bb972eac7fc67d424bc05584; RFI=f45ced20ddf607c3240477cd5a218c23e9bcb77a
realgood() { rm -f "$work/builds/"*; real $A ANDROID FINISHED staging 0.7.0 0.7.0 $RFA; real $I IOS FINISHED staging 0.7.0 0.7.0 $RFI; }
rf() { FP_AND=$RFA FP_IOS=$RFI run "$@"; }

realgood
check "REAL shape (run #61): both approved builds accepted" "$(rf "ios android" "$A,$I")" 0
check "REAL shape: the record shows every field read" "$(rf "ios android" "$A,$I" >/dev/null; grep -c "build .*: status FINISHED · channel staging · app version 0.7.0 · runtime 0.7.0 · fingerprint " "$work/out")" 2
check "REAL shape: both platforms named as matching" "$(rf "ios android" "$A,$I" >/dev/null; grep -c "matches approved build" "$work/out")" 2
realgood; real $I IOS FINISHED preview 0.7.0 0.7.0 $RFI
check "REAL shape, channel object on another channel: refused" "$(rf ios "$I")" 1
realgood; real $I IOS FINISHED staging 0.7.0 0.7.0 $RFI '.updateChannel = {id: "x"}'
check "channel object without a name: refused (an object is never read as the channel)" "$(rf ios "$I")" 1
realgood; real $I IOS FINISHED staging 0.7.0 0.7.0 $RFI '.channel = "staging" | .updateChannel.name = "preview"'
check "two places disagree on the channel: refused" "$(rf ios "$I")" 1
realgood; real $I IOS FINISHED staging 0.7.0 0.7.0 $RFI '.channel = "staging"'
check "the same channel in both places: accepted" "$(rf ios "$I")" 0
realgood; real $I IOS FINISHED staging 0.7.0 0.6.0 $RFI
check "REAL shape, runtime object at another version: refused" "$(rf ios "$I")" 1
realgood; real $I IOS FINISHED staging 0.7.0 0.7.0 $RFI 'del(.runtime)'
check "no runtime at all: refused" "$(rf ios "$I")" 1
realgood; real $I IOS FINISHED staging 0.7.0 0.7.0 $RFI '.fingerprint = {id: "x"}'
check "fingerprint object without a hash: refused" "$(rf ios "$I")" 1
realgood; real $I IOS FINISHED staging 0.7.0 0.7.0 changedhash
check "REAL shape, fingerprint differs: refused" "$(rf ios "$I")" 1
realgood; real $I IOS FINISHED staging 0.7.0 0.7.0 $RFI '.appVersion = {v: "0.7.0"}'
check "app version given as an object: refused" "$(rf ios "$I")" 1
realgood; real $I IOS IN_PROGRESS staging 0.7.0 0.7.0 $RFI
check "REAL shape, not finished: refused" "$(rf ios "$I")" 1
realgood; real $I IOS FINISHED staging 0.7.0 0.7.0 $RFI ".id = \"$X\""
check "the answer is about another build than the one asked: refused" "$(rf ios "$I")" 1
realgood; real $I WEB FINISHED staging 0.7.0 0.7.0 $RFI
check "an unexpected platform: refused" "$(rf ios "$I")" 1
realgood; echo "not json" > "$work/builds/$I.json"
check "an answer that is not JSON: refused" "$(rf ios "$I")" 1
realgood; real $I IOS FINISHED preview 0.7.0 0.7.0 $RFI; real $A ANDROID FINISHED staging 0.7.0 0.6.0 $RFA
rf "ios android" "$A,$I" >/dev/null
check "every problem is reported in the same run (iOS channel AND Android runtime)" "$(grep -c '::error::Approved' "$work/out")" 2

# Review 5 Dec: "matches approved build" only when every check of that build passed.
realgood; real $I IOS FINISHED preview 0.7.0 0.7.0 $RFI
rf ios "$I" >/dev/null
check "fingerprint agrees but the channel does not: never printed as a match" "$(grep -c 'matches approved build' "$work/out")" 0
check "...and said plainly that it does not match" "$(grep -c 'does NOT match' "$work/out")" 1
realgood; real $I IOS FINISHED staging 0.7.0 0.6.0 $RFI; rf "ios android" "$A,$I" >/dev/null
check "one build failing does not stop the other's match line, and the run is refused" "$(grep -c "android: matches approved build $A" "$work/out")/$(grep -c 'ios: approved build .* does NOT match' "$work/out")/$(grep -c 'Nothing was published' "$work/out")" "1/1/1"

echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
