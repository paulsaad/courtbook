#!/usr/bin/env bash
# maps-key.sh (13 Dec): the update's fingerprint gates load the Android Maps key exactly as an EAS build sees it.
set -uo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd); fails=0
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
mkdir -p "$t/bin"
cat > "$t/bin/eas" <<'F'
#!/usr/bin/env bash
# fake eas: env:pull <env> --path <file>; behaviour from FAKE_ENV_CONTENT / FAKE_FAIL
[ "${FAKE_FAIL:-}" = 1 ] && exit 3
path=""; while [ $# -gt 0 ]; do [ "$1" = --path ] && path=$2; shift; done
printf '%b' "${FAKE_ENV_CONTENT:-}" > "$path"
F
chmod +x "$t/bin/eas"
run() { PATH="$t/bin:$PATH" FAKE_ENV_CONTENT="$1" FAKE_FAIL="${2:-}" bash "$root/.github/scripts/maps-key.sh" development; }
check() { if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "FAIL  $1 (got '$2', want '$3')"; fails=$((fails+1)); fi; }
K=AIzaSyA1234567890abcdefghijklmnopqrstuv
check "present: the value, nothing else" "$(run "EXPO_PUBLIC_SUPABASE_URL=x\nMATCHSLOT_GOOGLE_MAPS_ANDROID_KEY=$K\n")" "$K"
check "quoted by env:pull: unquoted" "$(run "MATCHSLOT_GOOGLE_MAPS_ANDROID_KEY=\"$K\"\n")" "$K"
check "absent: empty" "$(run "EXPO_PUBLIC_SUPABASE_URL=x\n")" ""
check "a similar name is not the key" "$(run "XMATCHSLOT_GOOGLE_MAPS_ANDROID_KEY=$K\n")" ""
out=$(run "" 1); rc=$?
check "env:pull fails: non-zero (the gate step stops)" "$([ $rc -ne 0 ] && echo stop || echo continued)" "stop"
# both fingerprint gates in mobile-update.yml load the key before computing a fingerprint, mask it, never echo it
python3 - "$root/.github/workflows/mobile-update.yml" <<'P' || fails=$((fails+1))
import sys, re
y = open(sys.argv[1]).read()
bad = []
for anchor in ("fingerprint:generate --platform", "approved-build-gate.sh"):
    i = y.index(anchor)
    step = y[y.rindex("      - name:", 0, i):i]
    if "maps-key.sh" not in step: bad.append(f"{anchor}: no maps-key.sh before it")
    elif step.index("add-mask") < step.index("maps-key.sh"): bad.append(f"{anchor}: masked before reading")
for l in y.splitlines():
    if re.search(r'echo[^\n]*\$\{?(k|MATCHSLOT_GOOGLE_MAPS_ANDROID_KEY)\b', l) and "add-mask" not in l: bad.append("echoes the key: " + l.strip())
print("\n".join("FAIL  " + b for b in bad) if bad else "ok    both fingerprint gates load and mask the key, none echoes it")
sys.exit(1 if bad else 0)
P
echo "maps-key: $([ $fails -eq 0 ] && echo PASS || echo "FAIL ($fails)")"; exit $fails
