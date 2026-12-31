#!/usr/bin/env bash
# Checks what a native build would contain, without building: runs `expo prebuild` for both apps
# (live and APP_VARIANT=staging) into a throwaway copy, then inspects the generated Android manifest,
# iOS Info.plist and privacy manifest. Writes nothing to this checkout. Exit 0 only if every check holds.
#   bash scripts/check-native-config.sh            (from mobile/)
# Release-audit findings A1 (unused Android permissions) and I1 (iOS privacy manifest), and N2 (Face ID
# usage text), plus the staging/live isolation that must survive those changes.
set -u
cd "$(dirname "$0")/.."
here=$(pwd)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
fails=0
chk() { if [ "$2" = true ]; then echo "ok    $1"; else echo "FAIL  $1  [${3:-}]"; fails=$((fails+1)); fi; }
plist() { python3 -c "import plistlib,sys,json; print(json.dumps(plistlib.load(open(sys.argv[1],'rb'))))" "$1"; }

# staging-fb: the staging app with a FIXTURE Firebase client file (the approved staging project ID with fake identifiers and key, written outside the repo; WS3: local runs check the project too), to prove
# the Firebase wiring; it is inspected by check-native-notifications.py only.
fbfix=$work/fixture-google-services.json
printf '%s' '{"project_info":{"project_id":"matchslot-staging","project_number":"0"},"client":[{"client_info":{"mobilesdk_app_id":"0:0:android:0","android_client_info":{"package_name":"app.matchslot.mobile.staging"}},"api_key":[{"current_key":"fixture"}]}],"configuration_version":"1"}' > "$fbfix"
for variant in live staging staging-fb closedtest; do
  d=$work/$variant; mkdir -p "$d"
  # a copy of the project without node_modules (linked) and without any generated native folders
  tar -C "$here" --exclude=./node_modules --exclude=./ios --exclude=./android -cf - . | tar -C "$d" -xf -
  ln -s "$here/node_modules" "$d/node_modules"
  unset MATCHSLOT_FIREBASE_ANDROID_STAGING MATCHSLOT_FIREBASE_ANDROID_LIVE EAS_BUILD EAS_BUILD_PLATFORM EAS_BUILD_PROFILE
  # closedtest (19 Dec): the live package built with the closedtest profile, as EAS does (its environment also holds
  # APP_VARIANT=staging, which the closedtest profile must ignore)
  case $variant in live) unset APP_VARIANT;; staging) export APP_VARIANT=staging;; staging-fb) export APP_VARIANT=staging MATCHSLOT_FIREBASE_ANDROID_STAGING=$fbfix;; closedtest) export APP_VARIANT=staging EAS_BUILD_PROFILE=closedtest;; esac
  (cd "$d" && CI=1 npx expo prebuild --no-install --platform all >"$d/prebuild.log" 2>&1) || { echo "FAIL prebuild $variant (see log)"; tail -5 "$d/prebuild.log"; exit 1; }
done
unset APP_VARIANT MATCHSLOT_FIREBASE_ANDROID_STAGING EAS_BUILD_PROFILE

for variant in live staging closedtest; do
  d=$work/$variant
  man=$d/android/app/src/main/AndroidManifest.xml
  app=$(ls -d "$d"/ios/*/ | grep -v -e Pods -e '.xcodeproj' -e '.xcworkspace' | head -1)
  info=$app/Info.plist; priv=$app/PrivacyInfo.xcprivacy
  perms=$(grep -o 'uses-permission android:name="[^"]*"' "$man" | sed 's/.*name="//; s/"//' | sort | tr '\n' ' ')
  removed=$(grep -o '<uses-permission android:name="[^"]*" tools:node="remove"/>' "$man" | sed 's/.*name="//; s/".*//' | sort | tr '\n' ' ')
  kept=$(grep 'uses-permission' "$man" | grep -v 'tools:node="remove"' | sed 's/.*name="//; s/".*//' | sort | tr '\n' ' ')
  echo "== $variant: Android permissions declared by the app: $kept| removed from the merged manifest: $removed"
  # Near me (repeat-use-location): approximate location only, while the app is in use — never fine or background
  chk "A1 $variant: the app declares only INTERNET, VIBRATE (haptics) and approximate location" "$([ "$kept" = "android.permission.ACCESS_COARSE_LOCATION android.permission.INTERNET android.permission.VIBRATE " ] && echo true)" "$kept"
  chk "L1 $variant: precise and background location are removed even if a library adds them" \
    "$(for p in ACCESS_FINE_LOCATION ACCESS_BACKGROUND_LOCATION; do echo "$removed" | grep -q "android.permission.$p " || echo missing; done | grep -q missing || echo true)" "$removed"
  chk "L2 $variant: iOS asks for location only while in use, approximate by default; no background, precise or motion texts" \
    "$(plist "$info" | python3 -c "
import json,sys
i=json.load(sys.stdin)
ok = bool(i.get('NSLocationWhenInUseUsageDescription')) and i.get('NSLocationDefaultAccuracyReduced') is True \
  and 'NSLocationAlwaysAndWhenInUseUsageDescription' not in i and 'NSLocationAlwaysUsageDescription' not in i \
  and 'location' not in i.get('UIBackgroundModes', []) and 'NSLocationTemporaryUsageDescriptionDictionary' not in i and 'NSMotionUsageDescription' not in i
print('true' if ok else 'false')")" "$(plist "$info" | python3 -c "import json,sys; i=json.load(sys.stdin); print({k:v for k,v in i.items() if 'Location' in k or k=='UIBackgroundModes'})")"
  chk "A1 $variant: SYSTEM_ALERT_WINDOW and external storage are removed even if a library adds them" \
    "$(for p in SYSTEM_ALERT_WINDOW READ_EXTERNAL_STORAGE WRITE_EXTERNAL_STORAGE; do echo "$removed" | grep -q "android.permission.$p " || echo missing; done | grep -q missing || echo true)" "$removed"
  # B3 (profile pictures): the system photo picker needs no permission; 18 Dec (next native build): camera text for
  # "Take a photo" only; still no microphone or photo-library usage text
  chk "P1 $variant: camera usage text present; no microphone or photo-library usage text" "$(plist "$info" | python3 -c "import json,sys; i=json.load(sys.stdin); print('true' if i.get('NSCameraUsageDescription') and not any(k in i for k in ('NSMicrophoneUsageDescription','NSPhotoLibraryUsageDescription','NSPhotoLibraryAddUsageDescription')) else 'false')")"
  chk "N2 $variant: no Face ID usage text (the app never uses Face ID)" "$(plist "$info" | python3 -c "import json,sys; print('true' if 'NSFaceIDUsageDescription' not in json.load(sys.stdin) else 'false')")"
  chk "I1 $variant: the app target has a privacy manifest" "$([ -f "$priv" ] && echo true)" "$priv"
  if [ -f "$priv" ]; then
    got=$(plist "$priv" | python3 -c "
import json,sys
m=json.load(sys.stdin)
print(' '.join(sorted(t['NSPrivacyAccessedAPIType'].replace('NSPrivacyAccessedAPICategory','')+':'+','.join(sorted(t['NSPrivacyAccessedAPITypeReasons'])) for t in m.get('NSPrivacyAccessedAPITypes',[]))), m.get('NSPrivacyTracking'), len(m.get('NSPrivacyTrackingDomains',[])))")
    chk "I1 $variant: declares DiskSpace, FileTimestamp, SystemBootTime, UserDefaults with approved reasons; no tracking" \
      "$([ "$got" = "DiskSpace:E174.1 FileTimestamp:C617.1 SystemBootTime:35F9.1 UserDefaults:CA92.1 False 0" ] && echo true)" "$got"
    # Collected data (1 Dec): store-package §2, one entry per "Yes" row; L = linked, - = not linked; none tracking,
    # all App Functionality. mobile/__tests__/privacyManifest.test.ts keeps app.json and §2 in step.
    # 8 Dec (Paul): Device ID collected, NOT linked, App Functionality + Analytics for the push-OFF build.
    collected=$(plist "$priv" | python3 -c "
import json,sys
m=json.load(sys.stdin)
print(' '.join(sorted(t['NSPrivacyCollectedDataType'].replace('NSPrivacyCollectedDataType','')+':'+('L' if t['NSPrivacyCollectedDataTypeLinked'] else '-')+('T' if t['NSPrivacyCollectedDataTypeTracking'] else '')+':'+','.join(p.replace('NSPrivacyCollectedDataTypePurpose','') for p in t['NSPrivacyCollectedDataTypePurposes']) for t in m.get('NSPrivacyCollectedDataTypes',[]))))")
    # 18 Dec (WS17, next native build): push on -> Device ID LINKED; profile photo uploads off -> no Photos or Videos.
    # 19 Dec (Paul): Payment Info (the recorded form of payment; no card or bank data) in every build; the closed-test
    # build collects no push token, so its Device ID is NOT linked (app.config.ts closedTestPrivacy).
    dev=$([ "$variant" = closedtest ] && echo "DeviceID:-:AppFunctionality,Analytics" || echo "DeviceID:L:AppFunctionality,Analytics")
    want=$(echo "CoarseLocation:-:AppFunctionality CrashData:-:AppFunctionality CustomerSupport:L:AppFunctionality $dev EmailAddress:L:AppFunctionality EmailsOrTextMessages:L:AppFunctionality Name:L:AppFunctionality OtherDataTypes:L:AppFunctionality OtherUserContent:L:AppFunctionality PaymentInfo:L:AppFunctionality PhoneNumber:L:AppFunctionality PhotosorVideos:L:AppFunctionality PurchaseHistory:L:AppFunctionality UserID:L:AppFunctionality" | tr ' ' '\n' | LC_ALL=C sort | tr '\n' ' ' | sed 's/ $//')
    chk "I1 $variant: declares the collected data of store-package §2 (14 types; Payment Info 19 Dec; closedtest: Device ID not linked), none for tracking" "$([ "$collected" = "$want" ] && echo true)" "$collected"
  fi
  pkg=$(grep -o 'package="[^"]*"' "$man" | head -1); grep -q 'applicationId' "$d/android/app/build.gradle" && pkg=$(grep -o "applicationId '[^']*'" "$d/android/app/build.gradle")
  bid=$(plist "$info" | python3 -c "import json,sys; print(json.load(sys.stdin).get('CFBundleIdentifier',''))")
  [ "$bid" = '$(PRODUCT_BUNDLE_IDENTIFIER)' ] && bid=$(grep -o 'PRODUCT_BUNDLE_IDENTIFIER = [^;]*' "$d"/ios/*.xcodeproj/project.pbxproj | head -1 | sed 's/.*= //; s/"//g')
  name=$(plist "$info" | python3 -c "import json,sys; print(json.load(sys.stdin).get('CFBundleDisplayName',''))")
  schemes=$(plist "$info" | python3 -c "import json,sys; print(' '.join(s for t in json.load(sys.stdin).get('CFBundleURLTypes',[]) for s in t.get('CFBundleURLSchemes',[])))")
  echo "   identity: android $pkg; ios $bid; name '$name'; url schemes: $schemes"
  eval "id_$variant=\"\$pkg|\$bid|\$name|\$schemes\""
done
# Staging icon (25 Nov): the generated native icons and splash of the two apps must differ, so the
# staging app can never look like the live one on a phone.
art() { # sha256 of the generated iOS 1024 icon, Android xxxhdpi launcher foreground, and splash logo
  local d=$1 a
  a=$(ls -d "$d"/ios/*/ | grep -v -e Pods -e '.xcodeproj' -e '.xcworkspace' | head -1)
  for f in "$(ls "$a"Images.xcassets/AppIcon.appiconset/*.png 2>/dev/null | head -1)" \
           "$(ls "$d"/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.* 2>/dev/null | head -1)" \
           "$(ls "$d"/android/app/src/main/res/drawable-xxxhdpi/splashscreen_logo.* 2>/dev/null | head -1)"; do
    [ -n "$f" ] && [ -f "$f" ] && sha256sum "$f" | cut -c1-16 || echo missing
  done | tr '\n' ' '
}
art_live=$(art "$work/live"); art_staging=$(art "$work/staging")
echo "   artwork (ios icon, android foreground, splash) live: $art_live| staging: $art_staging"
chk "S1 staging: generated icons and splash exist and differ from live, one by one" \
  "$(paste -d' ' <(echo $art_live | tr ' ' '\n') <(echo $art_staging | tr ' ' '\n') | awk 'NF!=2 || $1=="missing" || $2=="missing" || $1==$2 {bad=1} END {if (!bad && NR==3) print "true"}')" \
  "live: $art_live staging: $art_staging"
chk "isolation: live is app.matchslot.mobile, 'MatchSlot', scheme matchslot" "$(echo "$id_live" | grep -q "applicationId 'app.matchslot.mobile'|app.matchslot.mobile|MatchSlot|matchslot " && echo true)" "$id_live"
chk "isolation: closedtest is the live package too: app.matchslot.mobile, 'MatchSlot', scheme matchslot" "$(echo "$id_closedtest" | grep -q "applicationId 'app.matchslot.mobile'|app.matchslot.mobile|MatchSlot|matchslot " && echo true)" "$id_closedtest"
chk "isolation: staging is app.matchslot.mobile.staging, 'MatchSlot Staging', scheme matchslot-staging, nothing shared" \
  "$(echo "$id_staging" | grep -q "applicationId 'app.matchslot.mobile.staging'|app.matchslot.mobile.staging|MatchSlot Staging|matchslot-staging " && ! echo "$id_staging" | grep -qE "(^| )matchslot( |$)" && echo true)" "$id_staging"
# B2 (2 Dec): no CourtBook identity, name or scheme is left in either generated app
chk "rebrand: neither app carries a CourtBook identifier, name or scheme" "$(echo "$id_live $id_staging" | grep -qi courtbook || echo true)" "$id_live $id_staging"
# Notifications (0.8.0): channels, permission, Firebase wiring, push entitlement, background modes, runtime
python3 "$here/scripts/check-native-notifications.py" "$work/live" "$work/staging" "$work/staging-fb" ${EVIDENCE:-} || fails=$((fails+1))
echo
[ $fails = 0 ] && echo "RESULT: PASS" || { echo "RESULT: FAIL ($fails)"; exit 1; }
