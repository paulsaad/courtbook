#!/usr/bin/env python3
"""Tests for verify_ipa.py: python3 -I mobile/scripts/release/verify_ipa_test.py (synthetic .ipa files)."""
import base64, re, datetime, io, json, os, plistlib, sys, tempfile, unittest, zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import verify_ipa as v  # noqa: E402

APP = "Payload/MatchSlot.app/"


def info(**over):
    d = {"CFBundleIdentifier": "app.matchslot.mobile", "CFBundleShortVersionString": "0.9.0", "CFBundleVersion": "3",
         "ITSAppUsesNonExemptEncryption": False, "NSCameraUsageDescription": "MatchSlot uses the camera only when you choose to take your profile photo.",
         "NSLocationWhenInUseUsageDescription": "To show clubs near you."}
    d.update(over)
    return {k: val for k, val in d.items() if val is not None}


def expo(channel="closedtest", runtime="0.9.0"):
    return {"EXUpdatesRuntimeVersion": runtime, "EXUpdatesRequestHeaders": {"expo-channel-name": channel},
            "EXUpdatesURL": "https://u.expo.dev/e55084d2-3e65-4c58-aa2e-5529dcafc77f"}


def privacy(linked=False):
    return {"NSPrivacyTracking": False, "NSPrivacyTrackingDomains": [],
            "NSPrivacyCollectedDataTypes": [{"NSPrivacyCollectedDataType": "NSPrivacyCollectedDataTypeDeviceID", "NSPrivacyCollectedDataTypeLinked": linked}]}


def provision(devices=None, task=False, expires=None, aps="production", extra=None):
    ent = {"application-identifier": "ABCDE12345.app.matchslot.mobile", "get-task-allow": task, "aps-environment": aps,
           "com.apple.developer.applesignin": ["Default"]}
    ent.update(extra or {})
    p = {"TeamIdentifier": ["ABCDE12345"], "ExpirationDate": expires or datetime.datetime(2027, 11, 13), "Entitlements": ent}
    if devices:
        p["ProvisionedDevices"] = devices
    return b"0\x82CMS-envelope" + plistlib.dumps(p) + b"\x00signature"


def ipa(path, i=None, e=None, pr=None, prov=None, js=b'createClient("https://pwznauyioqykdwodwpvx.supabase.co")', asset=None):
    with zipfile.ZipFile(path, "w") as z:
        if asset is not None:
            z.writestr(APP + "assets/extra.json", asset)
        z.writestr(APP + "Info.plist", plistlib.dumps(i or info(), fmt=plistlib.FMT_BINARY))
        z.writestr(APP + "Expo.plist", plistlib.dumps(e or expo()))
        z.writestr(APP + "PrivacyInfo.xcprivacy", plistlib.dumps(pr or privacy()))
        z.writestr(APP + "embedded.mobileprovision", prov or provision())
        z.writestr(APP + "main.jsbundle", js)


def b64(d):
    return base64.urlsafe_b64encode(json.dumps(d).encode()).rstrip(b"=")


def jwt(ref, role="anon"):
    return b64({"alg": "HS256", "typ": "JWT"}) + b"." + b64({"iss": "supabase", "ref": ref, "role": role}) + b".c2ln"


def random_secret_key():
    """Built at run time so no key-looking text is tracked (noCredentials guard)."""
    return b"sb_" + b"secret_" + base64.urlsafe_b64encode(os.urandom(24)).rstrip(b"=")


STAGING = b'createClient("https://pwznauyioqykdwodwpvx.supabase.co")'
C6_LIKE = (STAGING + b' PROJECT_REF={production:"lgujfbwunokobjxlvpuf",staging:"pwznauyioqykdwodwpvx"} "https://x.supabase.co/rest" '
           b"readApplicationOfferingsb_secret_INTERNAL_safeMathRandomCompleteYour sb_publishable_INTERNAL_safeDateNow *.supabase.co")


LIVE = b"lgujfbwunokobjxlvpuf"
EXEMPT = b"sb_secret_INTERNAL_safeMathRandom"


class VerifyIpa(unittest.TestCase):
    def run_on(self, reviewed=False, record_from=None, **kw):
        """reviewed=True: register this test file's hash with the occurrences found in record_from (default: its own
        bundle) as the reviewed record, for this run only; record_from lets a test register offsets that differ."""
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "t.ipa"); ipa(p, **kw)
            h = v.file_sha256(p)
            if reviewed:
                src = record_from if record_from is not None else kw.get("js", b"")
                v.REVIEWED[h] = {"name": "test", "liveRef": {"main.jsbundle": [m.start() for m in re.finditer(LIVE, src)]},
                                 "exemptSecret": {"main.jsbundle": [m.start() for m in re.finditer(re.escape(EXEMPT), src)]}}
            try:
                return {n: ok for ok, n, _ in v.verify(p, team="ABCDE12345", now=datetime.datetime(2026, 12, 20, tzinfo=datetime.timezone.utc))}
            finally:
                v.REVIEWED.pop(h, None)

    def only_fails(self, r, *subs):
        failed = [n for n, ok in r.items() if not ok]
        self.assertTrue(failed, "expected a failure")
        for n in failed:
            self.assertTrue(any(s in n for s in subs), f"unexpected failure: {n}")

    def test_good(self):
        r = self.run_on()
        self.assertTrue(all(r.values()), [n for n, ok in r.items() if not ok])
        self.assertGreaterEqual(len(r), 20)

    def test_wrong_bundle(self): self.only_fails(self.run_on(i=info(CFBundleIdentifier="app.matchslot.mobile.staging")), "bundle id")
    def test_encryption_flag(self): self.only_fails(self.run_on(i=info(ITSAppUsesNonExemptEncryption=True)), "export")
    def test_microphone_text(self): self.only_fails(self.run_on(i=info(NSMicrophoneUsageDescription="x")), "usage texts")
    def test_no_camera_text(self): self.only_fails(self.run_on(i=info(NSCameraUsageDescription=None)), "usage texts")
    def test_wrong_channel(self): self.only_fails(self.run_on(e=expo(channel="production")), "channel")
    def test_device_id_linked(self): self.only_fails(self.run_on(pr=privacy(linked=True)), "Device ID")
    def test_adhoc_profile(self): self.only_fails(self.run_on(prov=provision(devices=["00008030-001"])), "App Store distribution")
    def test_development_profile(self): self.only_fails(self.run_on(prov=provision(task=True, aps="development")), "App Store distribution", "aps-environment")
    def test_expired_profile(self): self.only_fails(self.run_on(prov=provision(expires=datetime.datetime(2026, 1, 1))), "expired")
    def test_associated_domains(self): self.only_fails(self.run_on(prov=provision(extra={"com.apple.developer.associated-domains": ["applinks:matchslot.app"]})), "associated domains")
    def test_live_database(self): self.only_fails(self.run_on(js=b'"https://lgujfbwunokobjxlvpuf.supabase.co"'), "database")
    def test_secret(self):
        fake_header = ("-----BEGIN " + "PRIVATE KEY-----").encode()   # built at run time: no key text is ever tracked
        self.only_fails(self.run_on(js=b'"https://pwznauyioqykdwodwpvx.supabase.co" ' + fake_header), "secrets")

    # ── 22 Dec calibration (c6) ──
    def test_c6_like_bundle_passes(self):
        r = self.run_on(reviewed=True, js=C6_LIKE)
        self.assertTrue(all(r.values()), [n for n, ok in r.items() if not ok])

    def test_live_key(self): self.only_fails(self.run_on(reviewed=True, js=C6_LIKE + b' "' + jwt("lgujfbwunokobjxlvpuf") + b'"'), "database")
    def test_live_address_without_scheme(self): self.only_fails(self.run_on(reviewed=True, js=C6_LIKE + b" lgujfbwunokobjxlvpuf.supabase.co"), "database")
    def test_other_supabase_address(self): self.only_fails(self.run_on(reviewed=True, js=C6_LIKE + b' "https://abcdefghijabcdefghij.supabase.co"'), "database")
    def test_second_live_ref(self): self.only_fails(self.run_on(reviewed=True, record_from=C6_LIKE, js=C6_LIKE + b' "lgujfbwunokobjxlvpuf"'), "database")
    def test_no_staging_address(self): self.only_fails(self.run_on(js=b'x("pwznauyioqykdwodwpvx")'), "database")
    def test_real_secret_key(self): self.only_fails(self.run_on(js=STAGING + b' "' + random_secret_key() + b'"'), "secrets")

    def test_real_secret_key_next_to_reviewed_text(self):
        key = random_secret_key()
        for js in (C6_LIKE + key, STAGING + b" sb_secret_INTERNAL_safeMathRandom" + key, STAGING + key + b"sb_secret_INTERNAL_safeMathRandom"):
            self.only_fails(self.run_on(reviewed=True, js=js), "secrets")

    def test_reviewed_text_twice(self): self.only_fails(self.run_on(reviewed=True, record_from=C6_LIKE, js=C6_LIKE + b" sb_secret_INTERNAL_safeMathRandomOther"), "secrets")
    def test_privileged_key(self): self.only_fails(self.run_on(reviewed=True, js=C6_LIKE + b' "' + jwt("pwznauyioqykdwodwpvx", "service_role") + b'"'), "secrets")

    def test_exceptions_are_bound_to_reviewed_files(self):
        # the same c6-like contents in a file nobody reviewed: no bare live ref and no sb_secret_ match allowed
        r = self.run_on(js=C6_LIKE)
        self.only_fails(r, "database", "secrets")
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
        self.only_fails(self.run_on(js=STAGING + b' "https://lgujfbwunokobjxlvpuf.functions.supabase.co/x"'), "database")

    def test_probe_live_pooler_user(self):
        self.only_fails(self.run_on(js=STAGING + b' "postgres.lgujfbwunokobjxlvpuf@aws-0-eu.pooler.supabase.com"'), "database")

    def test_probe_live_dashboard_link(self):
        self.only_fails(self.run_on(js=STAGING + b' "https://supabase.com/dashboard/project/lgujfbwunokobjxlvpuf"'), "database")

    def test_probe_third_project_functions_address(self):
        self.only_fails(self.run_on(js=STAGING + b' "https://abcdefghijklmnopqrst.functions.supabase.co"'), "database")

    def test_probe_uppercase_live_address(self):
        self.only_fails(self.run_on(js=STAGING + b' "https://LGUJFBWUNOKOBJXLVPUF.supabase.co"'), "database")

    def test_probe_exempt_text_in_an_unreviewed_file(self):
        self.only_fails(self.run_on(js=STAGING + b" readApplicationOffering" + EXEMPT + b"CompleteYour"), "secrets")

    def test_probe_exempt_text_with_a_key_tail_in_an_unreviewed_file(self):
        self.only_fails(self.run_on(js=STAGING + b" " + EXEMPT + b"Q7hKx"), "secrets")

    def test_probe_live_functions_address_with_the_table(self):
        self.only_fails(self.run_on(reviewed=True, record_from=C6_LIKE, js=C6_LIKE + b' "https://lgujfbwunokobjxlvpuf.functions.supabase.co"'), "database")

    def test_reviewed_file_with_the_live_ref_at_another_offset(self):
        r = self.run_on(reviewed=True, record_from=C6_LIKE, js=b"  " + C6_LIKE)
        self.only_fails(r, "database", "secrets")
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
        self.only_fails(self.run_on(reviewed=True, record_from=C6_LIKE, js=C6_LIKE + b" " + EXEMPT + b"Other"), "secrets")

    def test_exempt_text_in_an_asset_of_a_reviewed_file(self):
        self.only_fails(self.run_on(reviewed=True, js=C6_LIKE, asset=b'{"k": "' + EXEMPT + b'"}'), "secrets")

    def test_cli(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "t.ipa"); ipa(p)
            buf = io.StringIO(); saved, sys.stdout = sys.stdout, buf
            try:
                self.assertEqual(v.main(["x", p, "--team-id", "ABCDE12345", "--manifest-out", os.path.join(d, "m.json")]), 0)
                self.assertEqual(v.main(["x", p, "--team-id", "ZZZZZ99999"]), 1)
            finally:
                sys.stdout = saved
            self.assertIn("do NOT submit", buf.getvalue())


if __name__ == "__main__":
    unittest.main(verbosity=1)
