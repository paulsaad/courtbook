#!/usr/bin/env python3
"""Verify a closed-test iOS build (.ipa) before it is submitted to App Store Connect (Aux, 20 Dec; WP-A25).

    python3 -I mobile/scripts/release/verify_ipa.py <file.ipa> [--team-id XXXXXXXXXX] [--manifest-out record.json]

Read only, standard library only. An .ipa is a zip: Payload/<App>.app/ holds Info.plist (binary or XML), Expo.plist,
PrivacyInfo.xcprivacy, main.jsbundle and embedded.mobileprovision (a CMS envelope around an XML plist). Checks:

  identity      CFBundleIdentifier app.matchslot.mobile, version 0.9.0, a build number
  export        ITSAppUsesNonExemptEncryption = false
  usage texts   camera and location-when-in-use present; microphone, contacts, photo-library add, always-location,
                tracking absent
  updates       Expo.plist runtime 0.9.0, channel closedtest (request headers), the project's update URL
  privacy       PrivacyInfo: no tracking, no tracking domains; Device ID declared and not linked (closed-test variant)
  profile       App Store distribution (no ProvisionedDevices, get-task-allow false), not expired, the team if given;
                entitlements aps-environment=production and Sign in with Apple; no associated domains
  database      the JS bundle names the staging project and never the live one
  secrets       no service-role key, secret key, private key or access token in the bundle
Exit 0 when every check passes, 1 otherwise. Prints no secret.
"""
import datetime, hashlib, json, os, plistlib, re, sys, zipfile

EXPECT = {
    "bundleId": "app.matchslot.mobile", "version": "0.9.0", "runtime": "0.9.0", "channel": "closedtest",
    "updateUrl": "https://u.expo.dev/e55084d2-3e65-4c58-aa2e-5529dcafc77f",
    "stagingRef": "pwznauyioqykdwodwpvx", "liveRef": "lgujfbwunokobjxlvpuf",
    "usageRequired": ["NSCameraUsageDescription", "NSLocationWhenInUseUsageDescription"],
    "usageForbidden": ["NSMicrophoneUsageDescription", "NSContactsUsageDescription", "NSPhotoLibraryAddUsageDescription",
                       "NSLocationAlwaysAndWhenInUseUsageDescription", "NSLocationAlwaysUsageDescription",
                       "NSUserTrackingUsageDescription", "NSMotionUsageDescription", "NSBluetoothAlwaysUsageDescription"],
}

SECRET_PATTERNS = [
    (re.compile(rb"sb_secret_[A-Za-z0-9_\-]{10,}"), "Supabase secret key"),
    (re.compile(rb"eyJ[A-Za-z0-9_\-]+\.eyJ[A-Za-z0-9_\-]*(InNlcnZpY2Vfcm9sZS|J2aWNlX3JvbGUi|c2VydmljZV9yb2xl)"), "service_role JWT"),
    (re.compile(rb"-----BEGIN [A-Z ]*PRIVATE KEY-----"), "private key"),
    (re.compile(rb"sntrys_[A-Za-z0-9_]{20,}"), "Sentry auth token"),
    (re.compile(rb"\bAKIA[0-9A-Z]{16}\b"), "AWS access key"),
    (re.compile(rb"sk_live_[0-9A-Za-z]{10,}"), "live payment secret key"),
]


def provision_plist(data):
    """The XML plist inside embedded.mobileprovision (a CMS SignedData envelope)."""
    a, b = data.find(b"<?xml"), data.find(b"</plist>")
    if a < 0 or b < 0:
        return None
    return plistlib.loads(data[a:b + len(b"</plist>")])


def verify(path, team=None, now=None):
    now = now or datetime.datetime.now(datetime.timezone.utc)
    out = []
    ok = lambda name, cond, got="": out.append((bool(cond), name, got))
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        apps = sorted({m.group(1) for n in names for m in [re.match(r"(Payload/[^/]+\.app)/", n)] if m})
        ok("structure: one Payload/*.app", len(apps) == 1, ", ".join(apps) or "none")
        if len(apps) != 1:
            return out
        app = apps[0]
        rd = lambda rel: z.read(f"{app}/{rel}") if f"{app}/{rel}" in names else None
        info = plistlib.loads(rd("Info.plist") or b"<plist><dict/></plist>")
        expo = plistlib.loads(rd("Expo.plist")) if rd("Expo.plist") else {}
        priv = plistlib.loads(rd("PrivacyInfo.xcprivacy")) if rd("PrivacyInfo.xcprivacy") else None
        prov = provision_plist(rd("embedded.mobileprovision") or b"")
        bundle = rd("main.jsbundle") or b""
        assets = [(n, z.read(n)) for n in names if n.startswith(app + "/assets/") and n.endswith((".json", ".js"))]

    ok("identity: bundle id", info.get("CFBundleIdentifier") == EXPECT["bundleId"], info.get("CFBundleIdentifier", ""))
    ok("identity: version", info.get("CFBundleShortVersionString") == EXPECT["version"], info.get("CFBundleShortVersionString", ""))
    ok("identity: build number present", str(info.get("CFBundleVersion", "")).strip() != "", info.get("CFBundleVersion", ""))
    ok("export: ITSAppUsesNonExemptEncryption = false", info.get("ITSAppUsesNonExemptEncryption") is False, str(info.get("ITSAppUsesNonExemptEncryption")))
    missing = [k for k in EXPECT["usageRequired"] if not str(info.get(k, "")).strip()]
    ok("usage texts: camera and location-when-in-use present", not missing, ", ".join(missing) or "both")
    extra = [k for k in EXPECT["usageForbidden"] if k in info]
    ok("usage texts: nothing else (microphone, contacts, always-location, tracking …)", not extra, ", ".join(extra) or "none")
    headers = expo.get("EXUpdatesRequestHeaders") or {}
    ok("updates: runtime", expo.get("EXUpdatesRuntimeVersion") == EXPECT["runtime"], str(expo.get("EXUpdatesRuntimeVersion")))
    ok("updates: channel", headers.get("expo-channel-name") == EXPECT["channel"], str(headers.get("expo-channel-name")))
    ok("updates: update URL is the project's", expo.get("EXUpdatesURL") == EXPECT["updateUrl"], str(expo.get("EXUpdatesURL")))
    if priv is None:
        ok("privacy: PrivacyInfo.xcprivacy present", False, "missing")
    else:
        ok("privacy: no tracking", priv.get("NSPrivacyTracking") is False and not priv.get("NSPrivacyTrackingDomains"), str(priv.get("NSPrivacyTracking")))
        dev = [t for t in priv.get("NSPrivacyCollectedDataTypes", []) if t.get("NSPrivacyCollectedDataType") == "NSPrivacyCollectedDataTypeDeviceID"]
        ok("privacy: Device ID declared, not linked (closed test)", len(dev) == 1 and dev[0].get("NSPrivacyCollectedDataTypeLinked") is False,
           "not declared" if not dev else f"linked={dev[0].get('NSPrivacyCollectedDataTypeLinked')}")
    if prov is None:
        ok("profile: embedded.mobileprovision readable", False, "missing")
    else:
        ent = prov.get("Entitlements", {})
        ok("profile: App Store distribution (no device list, no get-task-allow)", "ProvisionedDevices" not in prov and ent.get("get-task-allow") is False and not prov.get("ProvisionsAllDevices"),
           f"devices={len(prov.get('ProvisionedDevices', []))} get-task-allow={ent.get('get-task-allow')}")
        exp = prov.get("ExpirationDate")
        if isinstance(exp, datetime.datetime) and exp.tzinfo is None:
            exp = exp.replace(tzinfo=datetime.timezone.utc)
        ok("profile: not expired", isinstance(exp, datetime.datetime) and exp > now, str(exp))
        teams = prov.get("TeamIdentifier", [])
        if team:
            ok("profile: team", team in teams, ", ".join(teams))
        appid = str(ent.get("application-identifier", ""))
        ok("profile: application identifier ends with the bundle id", appid.endswith("." + EXPECT["bundleId"]), appid)
        ok("entitlements: push (aps-environment production)", ent.get("aps-environment") == "production", str(ent.get("aps-environment")))
        ok("entitlements: Sign in with Apple", "com.apple.developer.applesignin" in ent, "present" if "com.apple.developer.applesignin" in ent else "missing")
        ok("entitlements: no associated domains", "com.apple.developer.associated-domains" not in ent)
    ok("database: JS bundle embedded", bool(bundle))
    ok("database: the bundle names the staging project", EXPECT["stagingRef"].encode() in bundle)
    ok("database: the bundle never names the live project", EXPECT["liveRef"].encode() not in bundle)
    leaks = [f"{label} in {n.split('/')[-1]}" for n, d in [("main.jsbundle", bundle)] + assets for rx, label in SECRET_PATTERNS if rx.search(d)]
    ok("secrets: none in the bundle or assets", not leaks, ", ".join(leaks) or "none")
    return out


def main(argv):
    if len(argv) < 2 or argv[1].startswith("-"):
        print(__doc__.strip().splitlines()[2]); return 2
    opts = dict(zip(argv[2::2], argv[3::2]))
    results = verify(argv[1], opts.get("--team-id"))
    for passed, name, got in results:
        print(f"{'PASS' if passed else 'FAIL'}  {name}" + (f"  [{got}]" if got != "" else ""))
    failed = sum(1 for r in results if not r[0])
    print(f"{len(results) - failed}/{len(results)} checks passed" + ("" if not failed else " — do NOT submit"))
    if "--manifest-out" in opts:
        with open(argv[1], "rb") as f:
            digest = hashlib.sha256(f.read()).hexdigest()
        with open(opts["--manifest-out"], "w") as f:
            json.dump({"file": os.path.basename(argv[1]), "sha256": digest, "bytes": os.path.getsize(argv[1]),
                       "results": [{"pass": p, "check": n, "value": str(g)} for p, n, g in results]}, f, indent=1)
    return 0 if not failed else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
