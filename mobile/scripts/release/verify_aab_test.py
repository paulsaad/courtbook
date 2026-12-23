#!/usr/bin/env python3
"""Tests for verify_aab.py: python3 -I mobile/scripts/release/verify_aab_test.py

Builds synthetic bundles whose manifest is encoded in the aapt2 protobuf XmlNode format (string values for most
attributes, a compiled integer for targetSdkVersion as aapt2 writes it), then checks pass and each failure.
"""
import base64, re, io, json, os, struct, sys, tempfile, unittest, zipfile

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


def resources(values=(("", "0.9.0"),), name="expo_runtime_version"):
    """resources.pb with one string entry: one ConfigValue per (configuration bytes, value) pair."""
    cvs = b"".join(_ld(6, _ld(1, cfg.encode()) + _ld(2, _ld(4, _ld(2, _ld(1, val.encode()))))) for cfg, val in values)
    entry = _ld(1, _vf(1, 110)) + _ld(2, name.encode()) + cvs
    typ = _ld(2, b"string") + _ld(3, entry)
    return _ld(2, _ld(3, typ))


LIBRARY_PERMS = sorted(v.EXPECT["closedtest"]["libraryExtra"])


def b64(d):
    return base64.urlsafe_b64encode(json.dumps(d).encode()).rstrip(b"=")


def jwt(ref, role="anon"):
    return b64({"alg": "HS256", "typ": "JWT"}) + b"." + b64({"iss": "supabase", "ref": ref, "role": role}) + b".c2ln"


def random_secret_key():
    """A key-shaped value, built at run time so no key-looking text is tracked (noCredentials guard)."""
    return b"sb_" + b"secret_" + base64.urlsafe_b64encode(os.urandom(24)).rstrip(b"=")


STAGING = b'createClient("https://pwznauyioqykdwodwpvx.supabase.co")'
# What c6 really carries (22 Dec): the refusal table names the live ref once, the redaction self-test's fake address,
# the reviewed library text, and its publishable twin.
C6_LIKE = (STAGING + b' PROJECT_REF={production:"lgujfbwunokobjxlvpuf",staging:"pwznauyioqykdwodwpvx"} "https://x.supabase.co/rest" '
           b"readApplicationOfferingsb_secret_INTERNAL_safeMathRandomCompleteYour sb_publishable_INTERNAL_safeDateNow *.supabase.co")


def bundle(path, man=None, js=STAGING, dex=b"dex\nLcom/facebook/react/", so=None, res=None, asset=None):
    with zipfile.ZipFile(path, "w") as z:
        if asset is not None:
            z.writestr("base/assets/extra.json", asset)
        if res is not None:
            z.writestr("base/resources.pb", res)
        z.writestr("base/dex/classes.dex", dex)
        z.writestr("base/lib/arm64-v8a/libhermes.so", so if so is not None else elf())
        z.writestr("base/lib/armeabi-v7a/libhermes.so", b"\x7fELF\x01")
        z.writestr("base/manifest/AndroidManifest.xml", man if man is not None else manifest())
        z.writestr("base/assets/index.android.bundle", js)
        z.writestr("base/assets/app.config", json.dumps({"slug": "courtbook"}))


LIVE = b"lgujfbwunokobjxlvpuf"
EXEMPT = b"sb_secret_INTERNAL_safeMathRandom"


class VerifyAab(unittest.TestCase):
    def run_on(self, reviewed=False, record_from=None, **kw):
        """reviewed=True: register this test file's hash with the occurrences found in record_from (default: its own
        bundle) as the reviewed record, for this run only; record_from lets a test register offsets that differ."""
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "t.aab"); bundle(p, **kw)
            h = v.file_sha256(p)
            if reviewed:
                src = record_from if record_from is not None else kw.get("js", b"")
                v.REVIEWED[h] = {"name": "test", "liveRef": {"base/assets/index.android.bundle": [m.start() for m in re.finditer(LIVE, src)]},
                                 "exemptSecret": {"base/assets/index.android.bundle": [m.start() for m in re.finditer(re.escape(EXEMPT), src)]}}
            try:
                return {n: ok for ok, n, _ in v.verify(p)}
            finally:
                v.REVIEWED.pop(h, None)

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

    # ── 22 Dec calibration (c6): each relaxed check keeps failing on a genuine violation ──
    def test_reviewed_library_permissions_pass(self):
        r = self.run_on(man=manifest(GOOD_PERMS + LIBRARY_PERMS))
        self.assertTrue(all(r.values()), [n for n, p in r.items() if not p])
        self.assertEqual(len(LIBRARY_PERMS), 20)

    def test_forbidden_permissions_still_fail_next_to_library_ones(self):
        for bad in ("android.permission.ACCESS_FINE_LOCATION", "com.google.android.gms.permission.AD_ID",
                    "android.permission.READ_MEDIA_IMAGES"):
            self.assertOnlyFails(self.run_on(man=manifest(GOOD_PERMS + LIBRARY_PERMS + [bad])), "forbidden", "unexpected", "Advertising ID")

    def test_unknown_permission_still_fails(self):
        self.assertOnlyFails(self.run_on(man=manifest(GOOD_PERMS + LIBRARY_PERMS + ["com.example.X"])), "unexpected")

    def test_a_21st_badge_looking_permission_still_fails(self):
        self.assertOnlyFails(self.run_on(man=manifest(GOOD_PERMS + ["com.foo.launcher.permission.READ_SETTINGS"])), "unexpected")

    def test_runtime_resource_resolved(self):
        r = self.run_on(man=manifest(runtime="@string/expo_runtime_version"), res=resources())
        self.assertTrue(all(r.values()), [n for n, p in r.items() if not p])

    def test_runtime_resource_unresolved_fails(self):
        self.assertOnlyFails(self.run_on(man=manifest(runtime="@string/expo_runtime_version")), "runtime")
        self.assertOnlyFails(self.run_on(man=manifest(runtime="@string/expo_runtime_version"), res=resources(name="other")), "runtime")

    def test_runtime_resource_with_a_differing_configuration_fails(self):
        res = resources((("", "0.9.0"), ("\x08\x01", "0.8.0")))
        self.assertOnlyFails(self.run_on(man=manifest(runtime="@string/expo_runtime_version"), res=res), "runtime")

    def test_runtime_resource_wrong_value_fails(self):
        self.assertOnlyFails(self.run_on(man=manifest(runtime="@string/expo_runtime_version"), res=resources((("", "1.0.0"),))), "runtime")

    def test_wrong_literal_runtime_fails(self):
        self.assertOnlyFails(self.run_on(man=manifest(runtime="0.8.0")), "runtime")

    def test_c6_like_bundle_passes(self):
        r = self.run_on(reviewed=True, js=C6_LIKE)
        self.assertTrue(all(r.values()), [n for n, p in r.items() if not p])

    def test_live_key_fails(self):
        self.assertOnlyFails(self.run_on(reviewed=True, js=C6_LIKE + b' "' + jwt("lgujfbwunokobjxlvpuf") + b'"'), "database")

    def test_live_address_without_scheme_fails(self):
        self.assertOnlyFails(self.run_on(reviewed=True, js=C6_LIKE + b" lgujfbwunokobjxlvpuf.supabase.in"), "database")

    def test_another_supabase_address_fails(self):
        self.assertOnlyFails(self.run_on(reviewed=True, js=C6_LIKE + b' "https://abcdefghijabcdefghij.supabase.co"'), "database")

    def test_a_second_copy_of_the_live_ref_fails(self):
        self.assertOnlyFails(self.run_on(reviewed=True, record_from=C6_LIKE, js=C6_LIKE + b' "lgujfbwunokobjxlvpuf"'), "database")

    def test_no_staging_address_fails(self):
        self.assertOnlyFails(self.run_on(js=b'x("pwznauyioqykdwodwpvx")'), "database")

    def test_real_secret_key_fails(self):
        self.assertOnlyFails(self.run_on(js=STAGING + b' "' + random_secret_key() + b'"'), "secrets")

    def test_real_secret_key_next_to_the_reviewed_text_fails(self):
        key = random_secret_key()
        for js in (C6_LIKE + key, STAGING + b" sb_secret_INTERNAL_safeMathRandom" + key, STAGING + key + b"sb_secret_INTERNAL_safeMathRandom"):
            self.assertOnlyFails(self.run_on(reviewed=True, js=js), "secrets")

    def test_reviewed_text_twice_fails(self):
        self.assertOnlyFails(self.run_on(reviewed=True, record_from=C6_LIKE, js=C6_LIKE + b" sb_secret_INTERNAL_safeMathRandomOther"), "secrets")

    def test_privileged_key_still_fails(self):
        self.assertOnlyFails(self.run_on(reviewed=True, js=C6_LIKE + b' "' + jwt("pwznauyioqykdwodwpvx", "service_role") + b'"'), "secrets")

    def test_exceptions_are_bound_to_reviewed_files(self):
        # the same c6-like contents in a file nobody reviewed: no bare live ref and no sb_secret_ match allowed
        r = self.run_on(js=C6_LIKE)
        self.assertOnlyFails(r, "database", "secrets")
        self.assertFalse(r["database: the bundle never names the live project"])
        self.assertFalse(next(ok for n, ok in r.items() if n.startswith("secrets")))

    # ── Main's review of ccf7e051 (23 Dec): exceptions bound to the recorded c6 occurrences ──
    def test_reviewed_record_is_exactly_the_two_c6_files_and_offsets(self):
        self.assertEqual(v.REVIEWED["fe01d86188ff4ae72b32c73456fe08ff9d226eb136abd87fc1ca28117dddc1dc"]["liveRef"], {"base/assets/index.android.bundle": [633150]})
        self.assertEqual(v.REVIEWED["fe01d86188ff4ae72b32c73456fe08ff9d226eb136abd87fc1ca28117dddc1dc"]["exemptSecret"], {"base/assets/index.android.bundle": [607844]})
        self.assertEqual(v.REVIEWED["28d36329bb6156fc136a5dbb37a2d5af0110459db7c0863d91672d3836d865d6"]["liveRef"], {"main.jsbundle": [641994]})
        self.assertEqual(v.REVIEWED["28d36329bb6156fc136a5dbb37a2d5af0110459db7c0863d91672d3836d865d6"]["exemptSecret"], {"main.jsbundle": [608933]})
        self.assertEqual(len(v.REVIEWED), 2)

    def test_probe_live_functions_address_without_table(self):
        self.assertOnlyFails(self.run_on(js=STAGING + b' "https://lgujfbwunokobjxlvpuf.functions.supabase.co/x"'), "database")

    def test_probe_live_pooler_user(self):
        self.assertOnlyFails(self.run_on(js=STAGING + b' "postgres.lgujfbwunokobjxlvpuf@aws-0-eu.pooler.supabase.com"'), "database")

    def test_probe_live_dashboard_link(self):
        self.assertOnlyFails(self.run_on(js=STAGING + b' "https://supabase.com/dashboard/project/lgujfbwunokobjxlvpuf"'), "database")

    def test_probe_third_project_functions_address(self):
        self.assertOnlyFails(self.run_on(js=STAGING + b' "https://abcdefghijklmnopqrst.functions.supabase.co"'), "database")

    def test_probe_uppercase_live_address(self):
        self.assertOnlyFails(self.run_on(js=STAGING + b' "https://LGUJFBWUNOKOBJXLVPUF.supabase.co"'), "database")

    def test_probe_exempt_text_in_an_unreviewed_file(self):
        self.assertOnlyFails(self.run_on(js=STAGING + b" readApplicationOffering" + EXEMPT + b"CompleteYour"), "secrets")

    def test_probe_exempt_text_with_a_key_tail_in_an_unreviewed_file(self):
        self.assertOnlyFails(self.run_on(js=STAGING + b" " + EXEMPT + b"Q7hKx"), "secrets")

    def test_probe_live_functions_address_with_the_table(self):
        self.assertOnlyFails(self.run_on(reviewed=True, record_from=C6_LIKE, js=C6_LIKE + b' "https://lgujfbwunokobjxlvpuf.functions.supabase.co"'), "database")

    def test_reviewed_file_with_the_live_ref_at_another_offset(self):
        r = self.run_on(reviewed=True, record_from=C6_LIKE, js=b"  " + C6_LIKE)
        self.assertOnlyFails(r, "database", "secrets")
        self.assertFalse(r["database: live ref only at the reviewed c6 occurrence (#517)"])

    def test_project_patterns_catch_the_live_ref_even_where_its_occurrence_is_recorded(self):
        # the bare-ref rule is satisfied (the occurrence is "recorded"), so only the address patterns can refuse these
        for form in (b'"postgres.lgujfbwunokobjxlvpuf@aws-0-eu.pooler.supabase.com"', b'"https://supabase.com/dashboard/project/lgujfbwunokobjxlvpuf"',
                     b'"https://lgujfbwunokobjxlvpuf.functions.supabase.co/x"', b'"db.lgujfbwunokobjxlvpuf.supabase.co"'):
            js = STAGING + b" " + form
            r = self.run_on(reviewed=True, js=js)
            self.assertTrue(r["database: live ref only at the reviewed c6 occurrence (#517)"], form)
            self.assertFalse(r["database: staging is the only Supabase project"], form)

    def test_reviewed_file_with_a_second_exempt_text(self):
        self.assertOnlyFails(self.run_on(reviewed=True, record_from=C6_LIKE, js=C6_LIKE + b" " + EXEMPT + b"Other"), "secrets")

    def test_exempt_text_in_an_asset_of_a_reviewed_file(self):
        self.assertOnlyFails(self.run_on(reviewed=True, js=C6_LIKE, asset=b'{"k": "' + EXEMPT + b'"}'), "secrets")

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
