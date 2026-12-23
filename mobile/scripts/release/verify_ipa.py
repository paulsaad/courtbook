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
import base64, datetime, hashlib, json, os, plistlib, re, sys, zipfile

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


# The same reviewed rules as verify_aab.py (kept in step; this script runs with -I, so it cannot import that one).
# Files reviewed by Main and Aux on #517 (22 Dec), by sha256. The two exceptions below apply ONLY to these files;
# any other file gets the strict rules (no sb_secret_ match at all, no bare live ref). A new build needs a new review
# that adds its hash here.
REVIEWED_FILES = {
    "fe01d86188ff4ae72b32c73456fe08ff9d226eb136abd87fc1ca28117dddc1dc": "c6 Android build 2 (EAS d4be291c), reviewed 22 Dec",
    "28d36329bb6156fc136a5dbb37a2d5af0110459db7c0863d91672d3836d865d6": "c6 iOS build 1 (EAS 54b9f3e0), reviewed 22 Dec",
}


def file_sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


# One exact byte sequence, reviewed on c6 (22 Dec): supabase-js's literal "sb_secret_" (isNewApiKey) packed by Hermes
# so that its trailing "_" overlaps Sentry's "_INTERNAL_safeMathRandom". In a reviewed file it is exempt only where it
# starts a match; scanning resumes right after it, so a real key next to it is still found, and more than one copy fails.
EXEMPT_SECRET_TEXT = b"sb_secret_INTERNAL_safeMathRandom"


def secret_hits(data, name, reviewed=False):
    hits = []
    for rx, label in SECRET_PATTERNS:
        pos = exempt = 0
        while True:
            m = rx.search(data, pos)
            if not m:
                break
            if reviewed and data.startswith(EXEMPT_SECRET_TEXT, m.start()):
                exempt += 1
                pos = m.start() + len(EXEMPT_SECRET_TEXT)
                continue
            hits.append(f"{label} in {name.split('/')[-1]}")
            break
        if exempt > 1:
            hits.append(f"{label} in {name.split('/')[-1]} (reviewed library text seen {exempt} times, expected at most 1)")
    return hits


# The app's identity table (lib/variant.ts PROJECT_REF, used by checkConnection only to REFUSE a mismatched database)
# names both projects once. So the bare live ref may appear at most once; what must never appear is a live address
# or a key issued for the live project, and staging must be the only Supabase address. "x" is the fake address of
# lib/crash.ts's redaction self-test, allowed by exact name.
ALLOWED_TEST_HOSTS = {"x"}


def database_checks(bundle, staging_ref, live_ref, reviewed=False):
    hosts = sorted({h.decode() for h in re.findall(rb"https?://([a-z0-9-]+)\.supabase\.(?:co|in)", bundle)})
    others = [h for h in hosts if h not in ({staging_ref} | ALLOWED_TEST_HOSTS)]
    live_addr = re.search(re.escape(live_ref.encode()) + rb"\.supabase\.(?:co|in)", bundle) is not None
    jwt_refs = sorted(set(jwt_refs_in(bundle)))
    bare = bundle.count(live_ref.encode())
    return [
        (staging_ref in hosts, "database: the bundle connects to the staging project", f"https://{staging_ref}.supabase.co" if staging_ref in hosts else "missing"),
        (not others, "database: no other Supabase address (staging only)", ", ".join(others) or "none"),
        (not live_addr, "database: no live project address", "present" if live_addr else "none"),
        (live_ref not in jwt_refs, "database: no key issued for the live project", ", ".join(jwt_refs) or "no keys"),
        (bare <= (1 if reviewed else 0), "database: live ref only in the refusal table (once, reviewed files only)" if reviewed else "database: the bundle never names the live project", f"{bare} occurrence(s)"),
    ]


def jwt_refs_in(data):
    out = []
    for m in re.finditer(rb"eyJ[A-Za-z0-9_\-]+\.(eyJ[A-Za-z0-9_\-]+)", data):
        body = m.group(1) + b"=" * (-len(m.group(1)) % 4)
        try:
            out.append(str(json.loads(base64.urlsafe_b64decode(body)).get("ref", "?")))
        except (ValueError, TypeError, AttributeError):
            out.append("?")
    return out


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
    reviewed = REVIEWED_FILES.get(file_sha256(path))
    ok("review: exceptions apply only to a reviewed file", True, reviewed or "not a reviewed file: strict rules")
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
    for passed, name, got in database_checks(bundle, EXPECT["stagingRef"], EXPECT["liveRef"], bool(reviewed)):
        ok(name, passed, got)
    leaks = [hit for n, d in [("main.jsbundle", bundle)] + assets for hit in secret_hits(d, n, bool(reviewed))]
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
