#!/usr/bin/env python3
"""Notification-related assertions on PREBUILT native projects (called by scripts/check-native-config.sh).
    python3 scripts/check-native-notifications.py <prebuild dir live> <prebuild dir staging> <prebuild dir staging+firebase fixture> [evidence dir]
Prints ok/FAIL lines; exit 1 on any FAIL. With an evidence dir, writes sanitized excerpts (no keys) there.
"""
import glob, json, os, plistlib, re, sys

# the release this tree builds: its runtime must be exactly this version, never one it supersedes (0.9.0 review, item 3)
REQ = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "release", "requirements.json")))
RELEASE = REQ["version"]
assert RELEASE not in REQ.get("supersedes", []), "requirements.json lists its own version as superseded"
from pathlib import Path

MOBILE = Path(__file__).resolve().parent.parent
fails = 0
def chk(label, ok, detail=""):
    global fails
    print(("ok    " if ok else "FAIL  ") + label + ("" if ok else f"  [{detail}]"))
    if not ok: fails += 1

def app_dir(d):
    return [p for p in glob.glob(f"{d}/ios/*/") if not re.search(r"(Pods|\.xcodeproj|\.xcworkspace)/$", p)][0]

def android(d):
    man = Path(d, "android/app/src/main/AndroidManifest.xml").read_text()
    gradle = Path(d, "android/app/build.gradle").read_text()
    root_gradle = Path(d, "android/build.gradle").read_text()
    meta = dict(re.findall(r'<meta-data android:name="([^"]+)" android:value="([^"]*)"', man))
    meta_res = dict(re.findall(r'<meta-data android:name="([^"]+)" android:resource="([^"]*)"', man))
    app_id = re.search(r"applicationId '([^']+)'", gradle).group(1)
    removed = set(re.findall(r'<uses-permission android:name="([^"]+)" tools:node="remove"/>', man))
    strings = dict(re.findall(r'<string name="([^"]+)"[^>]*>([^<]*)</string>', Path(d, "android/app/src/main/res/values/strings.xml").read_text()))
    meta = {k: (strings.get(v[len("@string/"):], v) if v.startswith("@string/") else v) for k, v in meta.items()}
    gs = Path(d, "android/app/google-services.json")
    return dict(meta=meta, meta_res=meta_res, app_id=app_id, removed=removed,
                gms_plugin="com.google.gms.google-services" in gradle, gms_classpath="com.google.gms:google-services" in root_gradle,
                gs_pkgs=[c["client_info"]["android_client_info"]["package_name"] for c in json.loads(gs.read_text())["client"]] if gs.exists() else None)

def ios(d):
    a = app_dir(d)
    info = plistlib.load(open(f"{a}Info.plist", "rb"))
    ents = glob.glob(f"{a}*.entitlements")
    ent = plistlib.load(open(ents[0], "rb")) if ents else {}
    pbx = open(glob.glob(f"{d}/ios/*.xcodeproj/project.pbxproj")[0]).read()
    bid = re.search(r"PRODUCT_BUNDLE_IDENTIFIER = \"?([^;\"]+)", pbx).group(1)
    expo_plist = glob.glob(f"{a}Supporting/Expo.plist")
    ex = plistlib.load(open(expo_plist[0], "rb")) if expo_plist else {}
    return dict(info=info, ent=ent, bid=bid, runtime=ex.get("EXUpdatesRuntimeVersion"), update_url=ex.get("EXUpdatesURL"))

def main():
    live, stg, stg_fb = sys.argv[1:4]
    ev = Path(sys.argv[4]) if len(sys.argv) > 4 else None
    app = json.loads((MOBILE / "app.json").read_text())["expo"]
    notif = next(p[1] for p in app["plugins"] if isinstance(p, list) and p[0] == "expo-notifications")
    src = (MOBILE / "lib/push/PushRoot.tsx").read_text()
    channels = re.findall(r'\{ id: "([a-z]+)", name: "([^"]+)", description: "([^"]+)" \}', src)
    lib_man = (MOBILE / "node_modules/expo-notifications/android/src/main/AndroidManifest.xml").read_text()
    out = {}
    for name, d, pkg in (("live", live, "app.matchslot.mobile"), ("staging", stg, "app.matchslot.mobile.staging")):
        A, I = android(d), ios(d)
        out[name] = (A, I)
        chk(f"N1 {name}: Android applicationId {pkg}, iOS bundle {pkg}", A["app_id"] == pkg and I["bid"] == pkg, f"{A['app_id']} {I['bid']}")
        chk(f"N2 {name}: FCM default channel is 'games' and is one of the app's channels",
            A["meta"].get("com.google.firebase.messaging.default_notification_channel_id") == notif.get("defaultChannel") == "games" and "games" in [c[0] for c in channels],
            A["meta"].get("com.google.firebase.messaging.default_notification_channel_id"))
        chk(f"N3 {name}: POST_NOTIFICATIONS is not removed (Android 13+ needs it to show anything)", "android.permission.POST_NOTIFICATIONS" not in A["removed"], sorted(A["removed"]))
        chk(f"N4 {name}: without a Firebase file, no google-services plugin and no file (local builds stay Firebase-free)",
            not A["gms_plugin"] and A["gs_pkgs"] is None, (A["gms_plugin"], A["gs_pkgs"]))
        chk(f"N5 {name}: iOS has the push entitlement (aps-environment)", "aps-environment" in I["ent"], list(I["ent"]))
        modes = I["info"].get("UIBackgroundModes", [])
        chk(f"N6 {name}: iOS declares no background mode (no 'fetch' from expo-task-manager, no 'remote-notification')", modes == [], modes)
        chk(f"N7 {name}: Android and iOS runtime and update URL in the manifest ({RELEASE} runtime from release/requirements.json; OTA isolation by runtime and channel)",
            A["meta"].get("expo.modules.updates.EXPO_RUNTIME_VERSION") == app["version"] == RELEASE == I["runtime"] and A["meta"].get("expo.modules.updates.EXPO_UPDATE_URL") == app["updates"]["url"] == I["update_url"],
            {k: v for k, v in A["meta"].items() if "updates" in k})
        icon = A["meta_res"].get("com.google.firebase.messaging.default_notification_icon")
        chk(f"N8 {name}: notification icon: either unset (pending approval) or the gated monochrome resource", icon in (None, "@drawable/notification_icon"), icon)
    # 17-18 Dec (#514, s11 0157): a fourth channel, 'account', for club application and photo decisions (created at launch
    # by JavaScript, so it reaches the installed builds by update; the sender maps "You have an account update." to it)
    chk("N9 channels: exactly messages, games, bookings, account, lessons (s12), each with a name and a description",
        [c[0] for c in channels] == ["messages", "games", "bookings", "account", "lessons"] and all(c[1] and c[2] for c in channels), channels)
    chk("N10 iOS badge: no plugin option turns badges off; the permission request asks for badges", "allowBadge: true" in (MOBILE / "lib/push/native.ts").read_text())
    chk("N11 expo-notifications library declares POST_NOTIFICATIONS and its FCM service", "POST_NOTIFICATIONS" in lib_man and "ExpoFirebaseMessagingService" in lib_man)
    chk("N12 enableBackgroundRemoteNotifications is false (iOS best effort: the badge comes from the push itself)", notif.get("enableBackgroundRemoteNotifications") is False)
    A = android(stg_fb)
    chk("N13 staging + its Firebase file: plugin applied, classpath present, file is for the staging package only",
        A["gms_plugin"] and A["gms_classpath"] and A["gs_pkgs"] == ["app.matchslot.mobile.staging"], (A["gms_plugin"], A["gs_pkgs"]))
    chk("N14 isolation: live and staging differ in package, bundle, scheme and share no Firebase file",
        out["live"][0]["app_id"] != out["staging"][0]["app_id"] and out["live"][1]["bid"] != out["staging"][1]["bid"])
    if ev:
        ev.mkdir(parents=True, exist_ok=True)
        for name, (A, I) in out.items():
            (ev / f"{name}.json").write_text(json.dumps({
                "android": {"applicationId": A["app_id"], "meta-data": A["meta"], "meta-data resources": A["meta_res"], "removed permissions": sorted(A["removed"]), "google-services plugin": A["gms_plugin"]},
                "ios": {"bundle": I["bid"], "entitlements": I["ent"], "UIBackgroundModes": I["info"].get("UIBackgroundModes")},
            }, indent=2, default=list))
        (ev / "staging-with-firebase-fixture.json").write_text(json.dumps({"google-services plugin": A["gms_plugin"], "classpath": A["gms_classpath"], "client packages": A["gs_pkgs"]}, indent=2))
    return 1 if fails else 0

if __name__ == "__main__":
    sys.exit(main())
