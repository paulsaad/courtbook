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
# Files reviewed on #517 (Aux, then Main independently, 22-23 Dec), keyed by sha256, with every reviewed occurrence at
# its byte offset in the named member. Only these exact occurrences are accepted, only in these files; anything else,
# in these files or any other, fails and needs a new review. Offsets reproduced by both reviewers.
REVIEWED = {
    "fe01d86188ff4ae72b32c73456fe08ff9d226eb136abd87fc1ca28117dddc1dc": {
        "name": "c6 Android build 2 (EAS d4be291c)",
        "liveRef": {"base/assets/index.android.bundle": [633150]},
        "exemptSecret": {"base/assets/index.android.bundle": [607844]},
    },
    "28d36329bb6156fc136a5dbb37a2d5af0110459db7c0863d91672d3836d865d6": {
        "name": "c6 iOS build 1 (EAS 54b9f3e0)",
        "liveRef": {"main.jsbundle": [641994]},
        "exemptSecret": {"main.jsbundle": [608933]},
    },
}


def file_sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


# supabase-js's literal "sb_secret_" (isNewApiKey), packed by Hermes so that its trailing "_" overlaps Sentry's
# "_INTERNAL_safeMathRandom". Accepted only as this exact text at a recorded offset of a reviewed file.
EXEMPT_SECRET_TEXT = b"sb_secret_INTERNAL_safeMathRandom"


def secret_hits(data, name, review=None):
    """Secrets in one member. The reviewed text is skipped only at its recorded offsets for this member."""
    allowed = set(((review or {}).get("exemptSecret") or {}).get(name, []))
    hits = []
    for rx, label in SECRET_PATTERNS:
        pos = 0
        while True:
            m = rx.search(data, pos)
            if not m:
                break
            if m.start() in allowed and data.startswith(EXEMPT_SECRET_TEXT, m.start()):
                pos = m.start() + len(EXEMPT_SECRET_TEXT)
                continue
            short = name.split("/")[-1]
            if data.startswith(EXEMPT_SECRET_TEXT, m.start()):
                hits.append(f"{label} in {short} at {m.start()} (reviewed for c6 only; needs a new review)")
            else:
                hits.append(f"{label} in {short}")
            break
    return hits


# lib/crash.ts's redaction self-test uses this fake address; it is allowed only as exactly this text.
ALLOWED_TEST_ADDRESS = b"https://x.supabase.co"
REF_PATTERNS = [
    re.compile(rb"([a-z0-9]{20})\.(?:[a-z0-9-]+\.)*supabase\.(?:co|in|com)", re.I),
    re.compile(rb"postgres\.([a-z0-9]{20})@", re.I),
    re.compile(rb"supabase\.com/dashboard/project/([a-z0-9]{20})", re.I),
]


def database_checks(bundle, staging_ref, live_ref, review=None, member=""):
    refs = sorted({m.group(1).decode().lower() for rx in REF_PATTERNS for m in rx.finditer(bundle)})
    others = [r for r in refs if r != staging_ref]
    hosts = {h.decode().lower() for h in re.findall(rb"(?i)https?://([a-z0-9-]+)\.supabase\.(?:co|in|com)", bundle)}
    stray = sorted(h for h in hosts if len(h) != 20 and h != "x")
    x_ok = all(bundle[m.start():m.start() + len(ALLOWED_TEST_ADDRESS) + 1][len(ALLOWED_TEST_ADDRESS):] in (b"", b"/", b'"', b"'")
               for m in re.finditer(rb"(?i)https?://x\.supabase\.", bundle))
    jwt_refs = sorted(set(jwt_refs_in(bundle)))
    at = [m.start() for m in re.finditer(re.escape(live_ref.encode()), bundle, re.I)]
    recorded = ((review or {}).get("liveRef") or {}).get(member)
    if recorded is not None:
        bare_ok, bare_name = at == recorded, "database: live ref only at the reviewed c6 occurrence (#517)"
    else:
        bare_ok, bare_name = not at, "database: the bundle never names the live project"
    bare_got = (f"{len(at)} occurrence(s) at {at}" if at else "none") + ("" if bare_ok or recorded is not None else ": live ref present, needs a new review (#517)")
    return [
        (staging_ref in refs, "database: the bundle connects to the staging project", f"{staging_ref}" if staging_ref in refs else "missing"),
        (not others and not stray and x_ok, "database: staging is the only Supabase project", ", ".join(others + stray) or ("none" if x_ok else "x.supabase.co used beyond the self-test address")),
        (live_ref not in jwt_refs, "database: no key issued for the live project", ", ".join(jwt_refs) or "no keys"),
        (bare_ok, bare_name, bare_got),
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
    review = REVIEWED.get(file_sha256(path))
    ok("review: recorded occurrences apply only to a reviewed file (#517)", True, review["name"] if review else "not a reviewed file: strict rules")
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
    for passed, name, got in database_checks(bundle, EXPECT["stagingRef"], EXPECT["liveRef"], review, "main.jsbundle"):
        ok(name, passed, got)
    leaks = [hit for n, d in [("main.jsbundle", bundle)] + assets for hit in secret_hits(d, n, review)]
    ok("secrets: none in the bundle or assets", not leaks, ", ".join(leaks) or ("none (reviewed c6 occurrence " + str(review["exemptSecret"]) + ", #517)" if review else "none"))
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
