#!/usr/bin/env python3
"""Tests for verify_ipa.py: python3 -I mobile/scripts/release/verify_ipa_test.py (synthetic .ipa files)."""
import datetime, io, os, plistlib, sys, tempfile, unittest, zipfile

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


def ipa(path, i=None, e=None, pr=None, prov=None, js=b'createClient("https://pwznauyioqykdwodwpvx.supabase.co")'):
    with zipfile.ZipFile(path, "w") as z:
        z.writestr(APP + "Info.plist", plistlib.dumps(i or info(), fmt=plistlib.FMT_BINARY))
        z.writestr(APP + "Expo.plist", plistlib.dumps(e or expo()))
        z.writestr(APP + "PrivacyInfo.xcprivacy", plistlib.dumps(pr or privacy()))
        z.writestr(APP + "embedded.mobileprovision", prov or provision())
        z.writestr(APP + "main.jsbundle", js)


class VerifyIpa(unittest.TestCase):
    def run_on(self, **kw):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "t.ipa"); ipa(p, **kw)
            return {n: ok for ok, n, _ in v.verify(p, team="ABCDE12345", now=datetime.datetime(2026, 12, 20, tzinfo=datetime.timezone.utc))}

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
