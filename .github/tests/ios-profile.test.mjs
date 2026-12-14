// WS2 (10 Dec): synthetic provisioning profiles against .github/scripts/ios-profile.mjs.   node --test .github/tests/ios-profile.test.mjs
// Certificates are self-signed test certificates made here with openssl (key deleted with the temp dir). No Apple data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkIosProfile, readProfile, ProfileError } from "../scripts/ios-profile.mjs";
import { CERT_A, CERT_B, TEAM, STG, LIVE, IPHONE, DAY, NOW, profile } from "./lib/profile-fixture.mjs";

const REQ = { "aps-environment": true, "com.apple.developer.applesignin": ["Default"] };
const expectStg = (over = {}) => ({ bundleId: STG, teamId: TEAM, distribution: "AD_HOC", certificateSerial: "1A2B3C4D", devices: [IPHONE],
  requiredEntitlements: REQ, otherBundleIds: [LIVE], now: NOW, ...over });
const codes = (r) => r.problems.map(([c]) => c).sort();

test("a correct staging ad hoc profile passes, and the summary carries no secret", () => {
  const r = checkIosProfile(profile(), expectStg());
  assert.deepEqual(r.problems, []);
  assert.equal(r.ok, true);
  assert.deepEqual(r.summary, { name: "*[expo] app.matchslot.mobile.staging AdHoc 1", team: TEAM, bundle: STG, kind: "AD_HOC",
    expires: "2027-10-06", devices: 1, certificates: 1, entitlements: ["aps-environment", "com.apple.developer.applesignin"] });
  assert.ok(!JSON.stringify(r).includes(CERT_A.toString("base64").slice(0, 40)));
});
test("#22 reproduced: a profile without Push Notifications is refused, naming the capability", () => {
  const r = checkIosProfile(profile({ entitlements: { "aps-environment": undefined } }), expectStg());
  assert.deepEqual(codes(r), ["entitlement"]);
  assert.match(r.problems[0][1], /does not include aps-environment \(Push Notifications capability\)/);
});
test("missing Sign In with Apple, or one that does not allow Default, is refused", () => {
  assert.deepEqual(codes(checkIosProfile(profile({ entitlements: { "com.apple.developer.applesignin": undefined } }), expectStg())), ["entitlement"]);
  assert.deepEqual(codes(checkIosProfile(profile({ entitlements: { "com.apple.developer.applesignin": [] } }), expectStg())), ["entitlement"]);
});
test("wrong application variant: the live app's profile offered for staging (and the reverse)", () => {
  const live = profile({ entitlements: { "application-identifier": `${TEAM}.${LIVE}` } });
  const r = checkIosProfile(live, expectStg());
  assert.deepEqual(codes(r), ["wrong-variant"]);
  assert.match(r.problems[0][1], /other MatchSlot app \(app\.matchslot\.mobile\)/);
  assert.deepEqual(codes(checkIosProfile(profile(), expectStg({ bundleId: LIVE, otherBundleIds: [STG] }))), ["wrong-variant"]);
});
test("an unrelated bundle (the retired CourtBook identifier) is refused as a wrong bundle", () => {
  assert.deepEqual(codes(checkIosProfile(profile({ entitlements: { "application-identifier": `${TEAM}.app.courtbook.mobile.staging` } }), expectStg())), ["bundle"]);
});
test("another team is refused", () => {
  const r = checkIosProfile(profile({ TeamIdentifier: ["ZZZZZZZZZZ"], entitlements: { "application-identifier": `ZZZZZZZZZZ.${STG}` } }), expectStg());
  assert.deepEqual(codes(r), ["team"]);
});
test("expired is refused; expiring within 14 days only warns", () => {
  assert.deepEqual(codes(checkIosProfile(profile({ ExpirationDate: new Date(+NOW - DAY) }), expectStg())), ["expired"]);
  const soon = checkIosProfile(profile({ ExpirationDate: new Date(+NOW + 5 * DAY) }), expectStg());
  assert.equal(soon.ok, true); assert.equal(soon.warnings.length, 1);
  assert.deepEqual(codes(checkIosProfile(profile({ ExpirationDate: undefined }), expectStg())), ["expiry"]);
});
test("devices: none, or a device registered in EAS missing from the profile", () => {
  assert.deepEqual(codes(checkIosProfile(profile({ ProvisionedDevices: [] }), expectStg())), ["devices", "devices"]);
  const r = checkIosProfile(profile(), expectStg({ devices: [IPHONE, "00008110-000000000000AAAA"] }));
  assert.deepEqual(codes(r), ["devices"]);
  assert.match(r.problems[0][1], /…AAAA\)$/);   // only the last four characters of a device ID are named
});
test("distribution kind: App Store profile for an ad hoc build, ad hoc for App Store, development profile", () => {
  assert.deepEqual(codes(checkIosProfile(profile({ ProvisionedDevices: undefined }), expectStg())), ["devices", "devices", "distribution"]);
  assert.deepEqual(codes(checkIosProfile(profile(), expectStg({ distribution: "APP_STORE" }))), ["distribution"]);
  assert.deepEqual(codes(checkIosProfile(profile({ entitlements: { "get-task-allow": true } }), expectStg())), ["distribution"]);
  const store = profile({ ProvisionedDevices: undefined, entitlements: { "application-identifier": `${TEAM}.${LIVE}` } });
  assert.equal(checkIosProfile(store, expectStg({ bundleId: LIVE, otherBundleIds: [STG], distribution: "APP_STORE", devices: [] })).ok, true);
});
test("distribution certificate: the one in EAS must be among the profile's certificates", () => {
  assert.deepEqual(codes(checkIosProfile(profile({ DeveloperCertificates: [CERT_B] }), expectStg())), ["certificate"]);
  assert.equal(checkIosProfile(profile({ DeveloperCertificates: [CERT_B, CERT_A] }), expectStg()).ok, true);
  assert.equal(checkIosProfile(profile(), expectStg({ certificateSerial: "001a2b3c4d" })).ok, true);   // case and leading zeros
  assert.deepEqual(codes(checkIosProfile(profile({ DeveloperCertificates: [Buffer.from("not a certificate")] }), expectStg())), ["certificate"]);
});
test("missing or malformed profile content is a ProfileError, never a pass", () => {
  for (const [bytes, code] of [[Buffer.alloc(0), "missing"], [null, "missing"], [Buffer.from("garbage without a plist"), "malformed"],
    [Buffer.from('<?xml version="1.0"?><plist><dict><key>Name</key></plist>'), "malformed"],
    [Buffer.from('<?xml version="1.0"?><plist><dict><key>Name</key><string>x</string></dict></plist>'), "malformed"]]) {
    assert.throws(() => checkIosProfile(bytes, expectStg()), (e) => e instanceof ProfileError && e.code === code);
  }
});
test("a required entitlement the profile lacks is always refused, whatever its name (future capabilities)", () => {
  const r = checkIosProfile(profile(), expectStg({ requiredEntitlements: { ...REQ, "com.apple.developer.associated-domains": ["applinks:matchslot.app"] } }));
  assert.deepEqual(codes(r), ["entitlement"]);
});
test("readProfile parses the escaped and nested values", () => {
  const p = readProfile(profile({ Name: "A & <B>" }));
  assert.equal(p.Name, "A & <B>");
  assert.deepEqual(p.Entitlements["com.apple.developer.applesignin"], ["Default"]);
  assert.ok(p.ExpirationDate instanceof Date);
});
