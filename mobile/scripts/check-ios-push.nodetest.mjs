import test from "node:test";
import assert from "node:assert/strict";
import { checkIos } from "./check-ios-push.mjs";

const good = (bundle) => ({ owner: "paulsaad", slug: "courtbook", extra: { eas: { projectId: "e55084d2-3e65-4c58-aa2e-5529dcafc77f" } },
  ios: { bundleIdentifier: bundle, entitlements: { "aps-environment": "development", "com.apple.developer.applesignin": ["Default"] } } });
const fails = (cfg, v) => checkIos(cfg, v).filter((c) => c.status === "FAIL").map((c) => c.id);

test("both apps as configured pass", () => {
  assert.deepEqual(fails(good("app.matchslot.mobile"), "live"), []);
  assert.deepEqual(fails(good("app.matchslot.mobile.staging"), "staging"), []);
});
test("no push entitlement, no Sign in with Apple, the legacy identifier, another Expo project: each refused", () => {
  const c = good("app.matchslot.mobile"); delete c.ios.entitlements["aps-environment"];
  assert.deepEqual(fails(c, "live"), ["live:aps"]);
  const d = good("app.matchslot.mobile"); d.ios.entitlements["com.apple.developer.applesignin"] = [];
  assert.deepEqual(fails(d, "live"), ["live:siwa"]);
  assert.deepEqual(fails(good("app.courtbook.mobile"), "live"), ["live:bundle", "live:legacy"]);
  const e = good("app.matchslot.mobile.staging"); e.extra.eas.projectId = "another";
  assert.deepEqual(fails(e, "staging"), ["staging:project"]);
  assert.deepEqual(fails(good("app.matchslot.mobile"), "staging"), ["staging:bundle"]);
});
