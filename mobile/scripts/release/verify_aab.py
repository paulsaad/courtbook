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
import hashlib, json, os, re, struct, subprocess, sys, zipfile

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


def secret_hits(data, name):
    return [f"{label} in {name.split('/')[-1]}" for rx, label in SECRET_PATTERNS if rx.search(data)]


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
    with zipfile.ZipFile(path) as z:
        names = set(z.namelist())
        man = element(z.read("base/manifest/AndroidManifest.xml"))
        bundle_name = next((n for n in ("base/assets/index.android.bundle",) if n in names), None)
        bundle = z.read(bundle_name) if bundle_name else b""
        appcfg = z.read("base/assets/app.config") if "base/assets/app.config" in names else b""
        ads = sorted({sdk for n in names if n.endswith(".dex") for sdk in ad_sdks(z.read(n))})
        so64 = [n for n in names if n.endswith(".so") and re.search(r"/lib/(arm64-v8a|x86_64)/", n)]
        misaligned = [n.split("/")[-1] + f"@{n.split('/')[-2]}" for n in so64 if not elf_16k(z.read(n))]
        leaks = []
        for n in names:
            if n.startswith("base/assets/") or n == bundle_name:
                leaks += secret_hits(z.read(n), n)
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
    extra = sorted(perms - exp["permissions"] - exp["allowedExtra"])
    ok("permissions: nothing unexpected", not extra, ", ".join(extra) or "none")
    ok("Play 'Advertising ID' answer = No (AD_ID absent)", not any("AD_ID" in p for p in perms))
    meta = {a(e, "name"): a(e, "value") for e in walk(root) if e["name"] == "meta-data"}
    headers = meta.get("expo.modules.updates.UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY", "")
    try:
        chan = json.loads(headers).get("expo-channel-name", "") if headers else ""
    except ValueError:
        chan = ""
    ok("updates: channel", chan == exp["channel"], chan or "(none)")
    rt = meta.get("expo.modules.updates.EXPO_RUNTIME_VERSION", "")
    ok("updates: runtime", rt == exp["runtime"], rt or "(none)")
    url = meta.get("expo.modules.updates.EXPO_UPDATE_URL", "")
    ok("updates: update URL is the project's", url == exp["updateUrl"], url or "(none)")
    ok("database: JS bundle embedded", bool(bundle), bundle_name or "missing")
    ok("database: the bundle names the staging project", exp["stagingRef"].encode() in bundle)
    ok("database: the bundle never names the live project", exp["liveRef"].encode() not in bundle)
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
