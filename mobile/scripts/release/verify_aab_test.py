#!/usr/bin/env python3
"""Tests for verify_aab.py: python3 -I mobile/scripts/release/verify_aab_test.py

Builds synthetic bundles whose manifest is encoded in the aapt2 protobuf XmlNode format (string values for most
attributes, a compiled integer for targetSdkVersion as aapt2 writes it), then checks pass and each failure.
"""
import io, json, os, struct, sys, tempfile, unittest, zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import verify_aab as v  # noqa: E402

NS = v.ANDROID_NS


def _vi(n):
    out = bytearray()
    while True:
        b = n & 0x7F; n >>= 7
        out.append(b | (0x80 if n else 0))
        if not n:
            return bytes(out)


def _ld(fn, data):
    return _vi(fn << 3 | 2) + _vi(len(data)) + data


def _vf(fn, n):
    return _vi(fn << 3) + _vi(n)


def attr(name, value=None, ns=NS, prim=None):
    b = (_ld(1, ns.encode()) if ns else b"") + _ld(2, name.encode())
    if value is not None:
        b += _ld(3, value.encode())
    if prim is not None:
        b += _ld(6, _ld(7, _vf(6, prim)))   # Item.prim = Primitive.int_decimal_value
    return b


def el(name, attrs=(), children=()):
    e = _ld(3, name.encode()) + b"".join(_ld(4, x) for x in attrs) + b"".join(_ld(5, c) for c in children)
    return _ld(1, e)   # XmlNode.element


GOOD_PERMS = ["android.permission.INTERNET", "android.permission.VIBRATE", "android.permission.ACCESS_COARSE_LOCATION",
              "android.permission.POST_NOTIFICATIONS", "android.permission.CAMERA", "android.permission.ACCESS_NETWORK_STATE"]


def elf(align=16384):
    """Minimal 64-bit little-endian ELF with two PT_LOAD headers of the given alignment."""
    hdr = bytearray(64); hdr[:4] = b"\x7fELF"; hdr[4] = 2; hdr[5] = 1
    struct.pack_into("<Q", hdr, 0x20, 64); struct.pack_into("<HH", hdr, 0x36, 56, 2)
    ph = b"".join(struct.pack("<IIQQQQQQ", 1, 5, 0, 0, 0, 0, 0, align) for _ in range(2))
    return bytes(hdr) + ph


def manifest(perms=GOOD_PERMS, target=36, channel="closedtest", runtime="0.9.0", pkg="app.matchslot.mobile",
             app_attrs=(), extra_children=(), scheme="matchslot"):
    meta = [
        ("expo.modules.updates.UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY", json.dumps({"expo-channel-name": channel})),
        ("expo.modules.updates.EXPO_RUNTIME_VERSION", runtime),
        ("expo.modules.updates.EXPO_UPDATE_URL", "https://u.expo.dev/e55084d2-3e65-4c58-aa2e-5529dcafc77f"),
    ]
    main = el("activity", [attr("name", "app.matchslot.mobile.MainActivity"), attr("exported", "true")], [
        el("intent-filter", [], [el("action", [attr("name", "android.intent.action.VIEW")]), el("data", [attr("scheme", scheme)])])])
    app = el("application", list(app_attrs), [main] + [el("meta-data", [attr("name", k), attr("value", val)]) for k, val in meta] + list(extra_children))
    kids = [el("uses-sdk", [attr("minSdkVersion", prim=24), attr("targetSdkVersion", prim=target)])]
    kids += [el("uses-permission", [attr("name", p)]) for p in perms] + [app]
    return el("manifest", [attr("package", pkg, ns=""), attr("versionCode", "1"), attr("versionName", "0.9.0")], kids)


def bundle(path, man=None, js=b'createClient("https://pwznauyioqykdwodwpvx.supabase.co")', dex=b"dex\nLcom/facebook/react/", so=None):
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("base/dex/classes.dex", dex)
        z.writestr("base/lib/arm64-v8a/libhermes.so", so if so is not None else elf())
        z.writestr("base/lib/armeabi-v7a/libhermes.so", b"\x7fELF\x01")
        z.writestr("base/manifest/AndroidManifest.xml", man if man is not None else manifest())
        z.writestr("base/assets/index.android.bundle", js)
        z.writestr("base/assets/app.config", json.dumps({"slug": "courtbook"}))


class VerifyAab(unittest.TestCase):
    def run_on(self, **kw):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "t.aab"); bundle(p, **kw)
            return {name: passed for passed, name, _ in v.verify(p)}

    def assertOnlyFails(self, r, *substrings):
        failed = [n for n, p in r.items() if not p]
        self.assertTrue(failed, "expected a failure")
        for n in failed:
            self.assertTrue(any(s in n for s in substrings), f"unexpected failure: {n}")

    def test_good_bundle_passes(self):
        r = self.run_on()
        self.assertTrue(all(r.values()), [n for n, p in r.items() if not p])
        self.assertIn("Play 'Advertising ID' answer = No (AD_ID absent)", r)

    def test_ad_id_fails(self):
        r = self.run_on(man=manifest(GOOD_PERMS + ["com.google.android.gms.permission.AD_ID"]))
        self.assertOnlyFails(r, "forbidden", "Advertising ID", "unexpected")

    def test_old_target_api_fails(self):
        self.assertOnlyFails(self.run_on(man=manifest(target=35)), "target API")

    def test_media_permission_fails(self):
        self.assertOnlyFails(self.run_on(man=manifest(GOOD_PERMS + ["android.permission.READ_MEDIA_IMAGES"])), "forbidden", "unexpected")

    def test_missing_camera_fails(self):
        self.assertOnlyFails(self.run_on(man=manifest([p for p in GOOD_PERMS if "CAMERA" not in p])), "expected one present")

    def test_wrong_channel_fails(self):
        self.assertOnlyFails(self.run_on(man=manifest(channel="production")), "channel")

    def test_wrong_package_fails(self):
        self.assertOnlyFails(self.run_on(man=manifest(pkg="app.matchslot.mobile.staging")), "package")

    def test_live_database_in_bundle_fails(self):
        r = self.run_on(js=b'"https://lgujfbwunokobjxlvpuf.supabase.co"')
        self.assertOnlyFails(r, "database")

    def test_debuggable_fails(self):
        self.assertOnlyFails(self.run_on(man=manifest(app_attrs=[attr("debuggable", "true")])), "debuggable")

    def test_cleartext_fails(self):
        self.assertOnlyFails(self.run_on(man=manifest(app_attrs=[attr("usesCleartextTraffic", "true")])), "cleartext")

    def test_web_deep_link_fails(self):
        self.assertOnlyFails(self.run_on(man=manifest(scheme="https")), "deep links")

    def test_ad_sdk_fails(self):
        self.assertOnlyFails(self.run_on(dex=b"dex Lcom/google/android/gms/ads/MobileAds;"), "ad SDKs")

    def test_4k_native_lib_fails(self):
        self.assertOnlyFails(self.run_on(so=elf(4096)), "16 KB")

    def test_service_role_key_fails(self):
        jwt = b'"eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.sig"'
        self.assertOnlyFails(self.run_on(js=b'x("https://pwznauyioqykdwodwpvx.supabase.co",' + jwt + b")"), "secrets")

    def test_cli_exit_codes(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "t.aab"); bundle(p)
            out = io.StringIO(); sys.stdout, saved = out, sys.stdout
            real = v.cert_sha256
            try:
                v.cert_sha256 = lambda _p: "AB:" * 31 + "AB"
                m = os.path.join(d, "m.json")
                self.assertEqual(v.main(["x", p, "--manifest-out", m]), 0)
                with open(m) as fh:
                    rec = json.load(fh)
                self.assertEqual(len(rec["sha256"]), 64)
                self.assertTrue(all(r["pass"] for r in rec["results"]))
                self.assertEqual(v.main(["x", p, "--cert-sha256", "00" * 32]), 1)   # wrong upload key
                v.cert_sha256 = lambda _p: None
                self.assertEqual(v.main(["x", p]), 1)   # unsigned
                v.cert_sha256 = lambda _p: "AB:" * 31 + "AB"
                bundle(p, man=manifest(target=34))
                self.assertEqual(v.main(["x", p]), 1)
            finally:
                sys.stdout = saved; v.cert_sha256 = real
            self.assertIn("do NOT upload", out.getvalue())


if __name__ == "__main__":
    unittest.main(verbosity=1)
