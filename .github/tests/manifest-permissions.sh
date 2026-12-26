#!/usr/bin/env bash
# M3 (26 Dec): .github/scripts/manifest-permissions.py on three merged-manifest fixtures (multi-line elements, a
# removed permission, the advertising ID, a blocked location permission). bash .github/tests/manifest-permissions.sh
set -uo pipefail
root=$(git rev-parse --show-toplevel); S="$root/.github/scripts/manifest-permissions.py"; A="$root/mobile/app.json"
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
cat > "$d/ok.xml" <<'X'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools" package="x">
  <uses-permission android:name="android.permission.INTERNET" />
  <uses-permission
      android:name="android.permission.CAMERA" />
  <uses-permission android:name="android.permission.RECORD_AUDIO" tools:node="remove" />
</manifest>
X
sed 's#android.permission.CAMERA#com.google.android.gms.permission.AD_ID#' "$d/ok.xml" > "$d/ad.xml"
sed 's#<uses-permission android:name="android.permission.INTERNET" />#<uses-permission-sdk-23 android:name="android.permission.ACCESS_FINE_LOCATION" />#' "$d/ok.xml" > "$d/fine.xml"
pass=0; fail=0
t() { python3 -I "$S" "$d/$2.xml" "$A" > "$d/out" 2>&1; local rc=$?; if [ "$rc" = "$3" ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 (exit $rc)"; cat "$d/out"; fail=$((fail+1)); fi; }
t "M1 allowed permissions (one on two lines; a removed one ignored)" ok 0
t "M2 control: the advertising ID is refused" ad 1
t "M3 control: a blocked permission via uses-permission-sdk-23 is refused" fine 1
echo "manifest permissions: $pass ok, $fail failed"; [ $fail = 0 ]
