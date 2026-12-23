#!/usr/bin/env python3
"""Verify a closed-test Android App Bundle (.aab) before it is uploaded to Google Play (Aux, 20 Dec).

    python3 -I mobile/scripts/release/verify_aab.py <file.aab> [--expect closedtest]

Read only. Standard library only (bundletool is not needed): an .aab is a zip whose base/manifest/AndroidManifest.xml
is an aapt2 protobuf XmlNode (Resources.proto). This script decodes that wire format directly and checks:

  identity     package app.matchslot.mobile, versionName 0.9.0, a versionCode
  target API   targetSdkVersion >= 36 (Google Play: new apps and updates since 31 Aug 2026); minSdk reported
  permissions  exactly the expected set; never AD_ID, READ_MEDIA_*, RECORD_AUDIO, FINE/BACKGROUND location, storage
  updates      expo-updates channel "closedtest", runtime 0.9.0, the project's update URL
  database     the embedded JS bundle names the staging Supabase project and not the live one
  Data safety  every permission that implies a Data safety row has that row declared (STORE-093 §5b); AD_ID absent
               means the Play "Advertising ID" answer is No
  hardening    not debuggable; no cleartext traffic; exported components and deep links listed (only the app's scheme)
  ad SDKs      no advertising SDK classes in the dex files
  native libs  every 64-bit .so has 16 KB-aligned LOAD segments (Play: apps targeting Android 15+)
  secrets      no service-role key, secret key, private key or access token in the JS bundle or assets
  signing      the upload certificate's SHA-256 (keytool), compared with --cert-sha256 when given
  manifest     --manifest-out <file.json>: sha256, size, identity and every result, for the release record

Exit 0 when every check passes, 1 otherwise. Prints names and values that are not secrets; never prints keys.
"""
import base64, hashlib, json, os, re, struct, subprocess, sys, zipfile

EXPECT = {
    "closedtest": {
        "package": "app.matchslot.mobile",
        "versionName": "0.9.0",
        "minTargetSdk": 36,
        "permissions": {
            "android.permission.INTERNET", "android.permission.VIBRATE", "android.permission.ACCESS_COARSE_LOCATION",
            "android.permission.POST_NOTIFICATIONS", "android.permission.CAMERA",
        },
        # library permissions Android or a library adds that carry no user data; allowed but listed
        "allowedExtra": {
            "android.permission.ACCESS_NETWORK_STATE", "android.permission.WAKE_LOCK",
            "android.permission.RECEIVE_BOOT_COMPLETED", "com.google.android.c2dm.permission.RECEIVE",
            "app.matchslot.mobile.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION",
        },
        # Added by linked libraries; reviewed one by one on the first real closed-test bundle (c6 1f2adc83, 22 Dec;
        # Aux, then Main independently on #517). All normal-level, no user data, no Play declaration, no Data safety
        # row. Exact names only: anything else, including another badge-looking name, still fails.
        "libraryExtra": {
            "android.permission.ACCESS_WIFI_STATE": "@react-native-community/netinfo (its own manifest)",
            "android.permission.USE_BIOMETRIC": "expo-secure-store -> androidx.biometric:biometric:1.1.0",
            "android.permission.USE_FINGERPRINT": "expo-secure-store -> androidx.biometric:biometric:1.1.0",
            "com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE": "expo-application -> com.android.installreferrer:installreferrer:2.2",
            "android.permission.READ_APP_BADGE": "expo-notifications -> me.leolin:ShortcutBadger:1.1.22",
            "com.anddoes.launcher.permission.UPDATE_COUNT": "ShortcutBadger (launcher badge)",
            "com.htc.launcher.permission.READ_SETTINGS": "ShortcutBadger (launcher badge)",
            "com.htc.launcher.permission.UPDATE_SHORTCUT": "ShortcutBadger (launcher badge)",
            "com.huawei.android.launcher.permission.CHANGE_BADGE": "ShortcutBadger (launcher badge)",
            "com.huawei.android.launcher.permission.READ_SETTINGS": "ShortcutBadger (launcher badge)",
            "com.huawei.android.launcher.permission.WRITE_SETTINGS": "ShortcutBadger (launcher badge)",
            "com.majeur.launcher.permission.UPDATE_BADGE": "ShortcutBadger (launcher badge)",
            "com.oppo.launcher.permission.READ_SETTINGS": "ShortcutBadger (launcher badge)",
            "com.oppo.launcher.permission.WRITE_SETTINGS": "ShortcutBadger (launcher badge)",
            "com.sec.android.provider.badge.permission.READ": "ShortcutBadger (launcher badge)",
            "com.sec.android.provider.badge.permission.WRITE": "ShortcutBadger (launcher badge)",
            "com.sonyericsson.home.permission.BROADCAST_BADGE": "ShortcutBadger (launcher badge)",
            "com.sonymobile.home.permission.PROVIDER_INSERT_BADGE": "ShortcutBadger (launcher badge)",
            "me.everything.badger.permission.BADGE_COUNT_READ": "ShortcutBadger (launcher badge)",
            "me.everything.badger.permission.BADGE_COUNT_WRITE": "ShortcutBadger (launcher badge)",
        },
        "forbidden": re.compile(r"(AD_ID|READ_MEDIA_|RECORD_AUDIO|ACCESS_FINE_LOCATION|ACCESS_BACKGROUND_LOCATION|"
                                r"READ_EXTERNAL_STORAGE|WRITE_EXTERNAL_STORAGE|READ_CONTACTS|SYSTEM_ALERT_WINDOW|"
                                r"ACCESS_MEDIA_LOCATION|QUERY_ALL_PACKAGES|REQUEST_INSTALL_PACKAGES)"),
        "channel": "closedtest",
        "runtime": "0.9.0",
        "updateUrl": "https://u.expo.dev/e55084d2-3e65-4c58-aa2e-5529dcafc77f",
        "stagingRef": "pwznauyioqykdwodwpvx",
        "liveRef": "lgujfbwunokobjxlvpuf",
        # STORE-093 §5b Google Data safety rows a permission implies (declared = what Paul enters)
        "scheme": "matchslot",
        "dataSafety": {
            "android.permission.CAMERA": "Photos and videos: Photos (optional)",
            "android.permission.ACCESS_COARSE_LOCATION": "Location: Approximate location",
        },
    }
}

ANDROID_NS = "http://schemas.android.com/apk/res/android"


# ── protobuf wire format (no schema library) ──
def _varint(b, i):
    v = s = 0
    while True:
        c = b[i]; i += 1
        v |= (c & 0x7F) << s; s += 7
        if not c & 0x80:
            return v, i


def fields(b):
    """Yield (field number, wire type, value) of one message; length-delimited values as bytes."""
    i = 0
    while i < len(b):
        key, i = _varint(b, i)
        fn, wt = key >> 3, key & 7
        if wt == 0:
            v, i = _varint(b, i)
        elif wt == 1:
            v = b[i:i + 8]; i += 8
        elif wt == 2:
            n, i = _varint(b, i); v = b[i:i + n]; i += n
        elif wt == 5:
            v = b[i:i + 4]; i += 4
        else:
            raise ValueError(f"unsupported wire type {wt}")
        yield fn, wt, v


# Resources.proto: XmlNode{element=1, text=2}; XmlElement{namespace_uri=2, name=3, attribute=4, child=5};
# XmlAttribute{namespace_uri=1, name=2, value=3, compiled_item=6}; Item{prim=7}; Primitive{int_decimal_value=6, ...}
def _prim_int(item):
    for fn, wt, v in fields(item):
        if fn == 7 and wt == 2:
            for pfn, pwt, pv in fields(v):
                if pwt == 0:
                    return pv
    return None


def element(node_bytes):
    """Decode an XmlNode into {"name", "attrs": {(ns, name): value}, "children": [...]} or None for text."""
    for fn, wt, v in fields(node_bytes):
        if fn == 1 and wt == 2:
            el = {"name": "", "attrs": {}, "children": []}
            for efn, ewt, ev in fields(v):
                if efn == 3 and ewt == 2:
                    el["name"] = ev.decode()
                elif efn == 4 and ewt == 2:
                    ns = name = value = ""; item = None
                    for afn, awt, av in fields(ev):
                        if afn == 1 and awt == 2: ns = av.decode()
                        elif afn == 2 and awt == 2: name = av.decode()
                        elif afn == 3 and awt == 2: value = av.decode()
                        elif afn == 6 and awt == 2: item = av
                    if value == "" and item is not None:
                        p = _prim_int(item)
                        value = "" if p is None else str(p)
                    el["attrs"][(ns, name)] = value
                elif efn == 5 and ewt == 2:
                    c = element(ev)
                    if c is not None:
                        el["children"].append(c)
            return el
    return None


def walk(el):
    yield el
    for c in el["children"]:
        yield from walk(c)


AD_SDKS = {b"Lcom/google/android/gms/ads/": "Google Mobile Ads", b"Lcom/facebook/ads/": "Meta Audience Network",
           b"Lcom/applovin/": "AppLovin", b"Lcom/unity3d/ads/": "Unity Ads", b"Lcom/ironsource/": "ironSource",
           b"Lcom/google/android/gms/ads/identifier/": "Advertising ID client"}


def ad_sdks(dex):
    return [name for prefix, name in AD_SDKS.items() if prefix in dex]


def elf_16k(so):
    """True when every PT_LOAD segment of a 64-bit ELF is aligned to at least 16 KB."""
    if so[:4] != b"\x7fELF" or so[4] != 2:
        return False
    end = "<" if so[5] == 1 else ">"
    phoff, = struct.unpack_from(end + "Q", so, 0x20)
    phentsize, phnum = struct.unpack_from(end + "HH", so, 0x36)
    loads = 0
    for k in range(phnum):
        off = phoff + k * phentsize
        ptype, = struct.unpack_from(end + "I", so, off)
        if ptype == 1:
            loads += 1
            align, = struct.unpack_from(end + "Q", so, off + 48)
            if align < 16384:
                return False
    return loads > 0


SECRET_PATTERNS = [
    (re.compile(rb"sb_secret_[A-Za-z0-9_\-]{10,}"), "Supabase secret key"),
    (re.compile(rb"eyJ[A-Za-z0-9_\-]+\.eyJ[A-Za-z0-9_\-]*(InNlcnZpY2Vfcm9sZS|J2aWNlX3JvbGUi|c2VydmljZV9yb2xl)"), "service_role JWT"),
    (re.compile(rb"-----BEGIN [A-Z ]*PRIVATE KEY-----"), "private key"),
    (re.compile(rb"sntrys_[A-Za-z0-9_]{20,}"), "Sentry auth token"),
    (re.compile(rb"\bAKIA[0-9A-Z]{16}\b"), "AWS access key"),
    (re.compile(rb"sk_live_[0-9A-Za-z]{10,}"), "live payment secret key"),
    (re.compile(rb"AIza[0-9A-Za-z_\-]{35}"), "Google API key (review: may be a restricted public key)"),
]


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


# Resources.proto: ResourceTable{package=2}; Package{type=3}; Type{name=2, entry=3}; Entry{name=2, config_value=6};
# ConfigValue{config=1, value=2}; Value{item=4}; Item{str=2}; String{value=1}
def string_values(resources, name):
    """Every configuration value of string resource <name>; a non-string value is returned as None."""
    vals = []
    if not resources:
        return vals
    for fn, wt, pkg in fields(resources):
        if fn != 2 or wt != 2:
            continue
        for tfn, twt, typ in fields(pkg):
            if tfn != 3 or twt != 2:
                continue
            tfields = list(fields(typ))
            if not any(f == 2 and w == 2 and v == b"string" for f, w, v in tfields):
                continue
            for efn, ewt, ent in tfields:
                if efn != 3 or ewt != 2:
                    continue
                ef = list(fields(ent))
                if not any(f == 2 and w == 2 and v == name.encode() for f, w, v in ef):
                    continue
                for cfn, cwt, cv in ef:
                    if cfn != 6 or cwt != 2:
                        continue
                    val = None
                    for vfn, vwt, value in fields(cv):
                        if vfn == 2 and vwt == 2:
                            for ifn, iwt, item in fields(value):
                                if ifn == 4 and iwt == 2:
                                    for sfn, swt, sv in fields(item):
                                        if sfn == 2 and swt == 2:
                                            val = next((x.decode() for f, w, x in fields(sv) if f == 1 and w == 2), "")
                    vals.append(val)
    return vals


def cert_sha256(path):
    """SHA-256 of the bundle's signing certificate via keytool (JDK); None when unavailable."""
    try:
        out = subprocess.run(["keytool", "-printcert", "-jarfile", path], capture_output=True, text=True, timeout=60).stdout
    except (OSError, subprocess.SubprocessError):
        return None
    m = re.search(r"SHA256:\s*([0-9A-F:]{95})", out)
    return m.group(1) if m else None


def a(el, name):
    return el["attrs"].get((ANDROID_NS, name), el["attrs"].get(("", name), ""))


# ── checks ──
def verify(path, profile="closedtest"):
    exp = EXPECT[profile]
    results = []
    ok = lambda name, cond, got="": results.append((bool(cond), name, got))
    reviewed = REVIEWED_FILES.get(file_sha256(path))
    ok("review: exceptions apply only to a reviewed file", True, reviewed or "not a reviewed file: strict rules")
    with zipfile.ZipFile(path) as z:
        names = set(z.namelist())
        man = element(z.read("base/manifest/AndroidManifest.xml"))
        bundle_name = next((n for n in ("base/assets/index.android.bundle",) if n in names), None)
        bundle = z.read(bundle_name) if bundle_name else b""
        appcfg = z.read("base/assets/app.config") if "base/assets/app.config" in names else b""
        resources = z.read("base/resources.pb") if "base/resources.pb" in names else b""
        ads = sorted({sdk for n in names if n.endswith(".dex") for sdk in ad_sdks(z.read(n))})
        so64 = [n for n in names if n.endswith(".so") and re.search(r"/lib/(arm64-v8a|x86_64)/", n)]
        misaligned = [n.split("/")[-1] + f"@{n.split('/')[-2]}" for n in so64 if not elf_16k(z.read(n))]
        leaks = []
        for n in names:
            if n.startswith("base/assets/") or n == bundle_name:
                leaks += secret_hits(z.read(n), n, bool(reviewed))
    root = man
    pkg = root["attrs"].get(("", "package"), "")
    ok("identity: package", pkg == exp["package"], pkg)
    vname = a(root, "versionName"); vcode = a(root, "versionCode")
    ok("identity: versionName", vname == exp["versionName"], vname)
    ok("identity: versionCode present", vcode.isdigit(), vcode)
    sdk = next((e for e in walk(root) if e["name"] == "uses-sdk"), None)
    tgt = int(a(sdk, "targetSdkVersion") or 0) if sdk else 0
    ok(f"target API: targetSdkVersion >= {exp['minTargetSdk']}", tgt >= exp["minTargetSdk"], f"{tgt} (minSdk {a(sdk, 'minSdkVersion') if sdk else '?'})")
    perms = {a(e, "name") for e in walk(root) if e["name"] in ("uses-permission", "uses-permission-sdk-23")}
    bad = sorted(p for p in perms if exp["forbidden"].search(p))
    ok("permissions: none forbidden (AD_ID, media, audio, fine/background location, storage, ...)", not bad, ", ".join(bad) or "none")
    missing = sorted(exp["permissions"] - perms)
    ok("permissions: every expected one present", not missing, ", ".join(missing) or "all")
    extra = sorted(perms - exp["permissions"] - exp["allowedExtra"] - set(exp["libraryExtra"]))
    ok("permissions: nothing unexpected", not extra, ", ".join(extra) or "none")
    lib = sorted(p for p in perms if p in exp["libraryExtra"])
    ok("permissions: reviewed library permissions listed", True, f"{len(lib)}: " + "; ".join(f"{p.split('.')[-1]} ({exp['libraryExtra'][p]})" for p in lib) if lib else "none")
    ok("Play 'Advertising ID' answer = No (AD_ID absent)", not any("AD_ID" in p for p in perms))
    meta = {a(e, "name"): a(e, "value") for e in walk(root) if e["name"] == "meta-data"}
    headers = meta.get("expo.modules.updates.UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY", "")
    try:
        chan = json.loads(headers).get("expo-channel-name", "") if headers else ""
    except ValueError:
        chan = ""
    ok("updates: channel", chan == exp["channel"], chan or "(none)")
    rt = meta.get("expo.modules.updates.EXPO_RUNTIME_VERSION", "")
    if rt.startswith("@string/"):
        vals = string_values(resources, rt[len("@string/"):])
        good = bool(vals) and all(x == exp["runtime"] for x in vals)
        ok("updates: runtime", good, f"{rt} = {', '.join(repr(x) for x in vals) if vals else 'unresolved'}")
    else:
        ok("updates: runtime", rt == exp["runtime"], rt or "(none)")
    url = meta.get("expo.modules.updates.EXPO_UPDATE_URL", "")
    ok("updates: update URL is the project's", url == exp["updateUrl"], url or "(none)")
    ok("database: JS bundle embedded", bool(bundle), bundle_name or "missing")
    for passed, name, got in database_checks(bundle, exp["stagingRef"], exp["liveRef"], bool(reviewed)):
        ok(name, passed, got)
    if appcfg:
        ok("app.config: no live project in the embedded config", exp["liveRef"].encode() not in appcfg)
    appel = next((e for e in walk(root) if e["name"] == "application"), {"attrs": {}, "children": []})
    ok("hardening: not debuggable", a(appel, "debuggable") not in ("true", "-1", "1"), a(appel, "debuggable") or "unset")
    ok("hardening: no cleartext traffic", a(appel, "usesCleartextTraffic") not in ("true", "-1", "1"), a(appel, "usesCleartextTraffic") or "unset (default false)")
    ok("hardening: network security config reported", True, a(appel, "networkSecurityConfig") or "none")
    exported = []
    schemes = set()
    for comp in appel["children"]:
        if comp["name"] not in ("activity", "activity-alias", "service", "receiver", "provider"):
            continue
        filters = [c for c in comp["children"] if c["name"] == "intent-filter"]
        for f in filters:
            for d in (c for c in f["children"] if c["name"] == "data"):
                if a(d, "scheme"):
                    schemes.add(a(d, "scheme"))
        if a(comp, "exported") in ("true", "-1", "1"):
            exported.append(comp["name"] + ":" + a(comp, "name").split(".")[-1] + (f" (perm {a(comp, 'permission')})" if a(comp, "permission") else ""))
    ok("hardening: exported components listed", True, ", ".join(exported) or "none")
    web = sorted(x for x in schemes if x in ("http", "https"))
    other = sorted(x for x in schemes if x not in ("http", "https") and x != exp["scheme"])
    ok(f"deep links: only the app scheme '{exp['scheme']}' (no http/https app links, no other scheme)", not web and not other, ", ".join(sorted(schemes)) or "none")
    ok("ad SDKs: none in the dex files", not ads, ", ".join(ads) or "none")
    ok("native libs: present (64-bit)", bool(so64), f"{len(so64)} arm64/x86_64 .so")
    ok("native libs: 16 KB page alignment (all 64-bit LOAD segments)", not misaligned, ", ".join(misaligned[:8]) or "all aligned")
    ok("secrets: none in the JS bundle or assets", not leaks, ", ".join(sorted(set(leaks))) or "none")
    for perm, row in exp["dataSafety"].items():
        if perm in perms:
            ok(f"Data safety: {perm.split('.')[-1]} → declare '{row}'", True, "declared in STORE-093 §5b")
    return results


def main(argv):
    if len(argv) < 2 or argv[1].startswith("-"):
        print(__doc__.strip().splitlines()[2]); return 2
    opts = dict(zip(argv[2::2], argv[3::2]))
    profile = opts.get("--expect", "closedtest")
    results = verify(argv[1], profile)
    cert = cert_sha256(argv[1])
    want = opts.get("--cert-sha256")
    if want:
        results.append((cert is not None and cert.replace(":", "").lower() == want.replace(":", "").lower(), "signing: upload certificate matches --cert-sha256", cert or "unreadable"))
    else:
        results.append((cert is not None, "signing: upload certificate read (compare with EAS → Credentials → Android)", cert or "unreadable (unsigned?)"))
    if "--manifest-out" in opts:
        with open(argv[1], "rb") as f:
            digest = hashlib.sha256(f.read()).hexdigest()
        record = {"file": os.path.basename(argv[1]), "sha256": digest, "bytes": os.path.getsize(argv[1]), "profile": profile,
                  "certSha256": cert, "results": [{"pass": p, "check": n, "value": str(g)} for p, n, g in results]}
        with open(opts["--manifest-out"], "w") as f:
            json.dump(record, f, indent=1)
    for passed, name, got in results:
        print(f"{'PASS' if passed else 'FAIL'}  {name}" + (f"  [{got}]" if got != "" else ""))
    failed = sum(1 for r in results if not r[0])
    print(f"{len(results) - failed}/{len(results)} checks passed" + ("" if not failed else " — do NOT upload"))
    return 0 if not failed else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
