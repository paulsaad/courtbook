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

echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
