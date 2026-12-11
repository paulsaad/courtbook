// node --test scripts/release-checks.nodetest.mjs   (from mobile/)
// Each release check passes on the real configuration and FAILS on a deliberately wrong one.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { separation, devTools, notificationCapability, migrationLevel, blockerShape, identity } from "./release-checks.mjs";
import { resolvedConfig } from "./release-manifest.mjs";

const eas = JSON.parse(fs.readFileSync(new URL("../eas.json", import.meta.url), "utf8")).build;
const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const req = JSON.parse(fs.readFileSync(new URL("../release/requirements.json", import.meta.url), "utf8"));
const clone = (o) => JSON.parse(JSON.stringify(o));

test("separation: real eas.json passes", () => assert.deepEqual(separation(eas), []));
test("separation: staging app on the production environment fails", () => {
  const e = clone(eas); e.staging.environment = "production"; assert.match(separation(e).join(), /staging app would read the production/);
});
test("separation: staging app on a live channel fails", () => {
  const e = clone(eas); e.staging.channel = "pilot"; assert.match(separation(e).join(), /pilot update channel/);
});
test("separation: a store build on the development environment fails", () => {
  const e = clone(eas); e.pilot.environment = "development"; assert.match(separation(e).join(), /must use the production environment/);
});
test("dev tools: real configuration passes", () => assert.deepEqual(devTools(eas, pkg), []));
test("dev tools: developmentClient on a store profile fails", () => {
  const e = clone(eas); e.production.developmentClient = true; assert.match(devTools(e, pkg).join(), /developmentClient/);
});
test("dev tools: expo-dev-client as a dependency fails", () => {
  assert.match(devTools(eas, { dependencies: { ...pkg.dependencies, "expo-dev-client": "~6.0.0" } }).join(), /expo-dev-client/);
});
test("dev tools: a test switch in a store environment fails", () => {
  const e = clone(eas); e.pilot.env = { EXPO_PUBLIC_E2E_GAMES: "1" }; assert.match(devTools(e, pkg).join(), /test switch/);
});
const cfg = resolvedConfig("live");
test("notifications: resolved live config passes", () => assert.deepEqual(notificationCapability(cfg), []));
test("notifications: missing plugin fails", () => {
  const c = clone(cfg); c.plugins = c.plugins.filter((p) => (Array.isArray(p) ? p[0] : p) !== "expo-notifications"); assert.match(notificationCapability(c).join(), /plugin missing/);
});
test("notifications: blocked POST_NOTIFICATIONS fails", () => {
  const c = clone(cfg); c.android.blockedPermissions = [...(c.android.blockedPermissions ?? []), "android.permission.POST_NOTIFICATIONS"]; assert.match(notificationCapability(c).join(), /POST_NOTIFICATIONS/);
});
test("notifications: iOS background fetch fails", () => {
  const c = clone(cfg); c.ios.infoPlist = { ...(c.ios.infoPlist ?? {}), UIBackgroundModes: ["remote-notification", "fetch"] }; assert.match(notificationCapability(c).join(), /background fetch/);
});
const pins = { stages: { "0123": [{ file: "supabase/migrations/0123_booking_confirmations.sql" }],
  "0126": ["0123_booking_confirmations", "0124_push_infrastructure", "0125_m1_expand", "0126_m1_restrict"].map((f) => ({ file: `supabase/migrations/${f}.sql` })) } };
test("migration level: 0126 meets 0126; 0123 and an unknown stage fail", () => {
  assert.deepEqual(migrationLevel("0126", pins, "0126"), []);
  assert.match(migrationLevel("0123", pins, "0126").join(), /reaches migration 0123/);
  assert.match(migrationLevel("nope", pins, "0126").join(), /not a pinned stage/);
});
test("blockers: every real blocker is categorised; a bad category fails", () => {
  assert.deepEqual(blockerShape(req.blockers), []);
  assert.match(blockerShape([{ id: "x", what: "y", owner: "z", category: "later" }]).join(), /not one of/);
});

const stagingCfg = resolvedConfig("staging");
// the release this tree builds (0.9.0 review item 3): read from release/requirements.json, never typed here
const REL = JSON.parse(fs.readFileSync("release/requirements.json", "utf8"));
test("identity: both real resolved configs pass for this release's version; a superseded version is refused", () => {
  assert.deepEqual(identity(cfg, "live", REL.version), []);
  assert.deepEqual(identity(stagingCfg, "staging", REL.version), []);
  for (const old of REL.supersedes) assert.match(identity(cfg, "live", old).join(), /expected/);
});
test("identity: planted faults are each caught", () => {
  const swap = clone(cfg); swap.ios.bundleIdentifier = "app.matchslot.mobile.staging"; assert.match(identity(swap, "live", REL.version).join(), /ios bundle/);
  const scheme = clone(cfg); scheme.scheme = ["matchslot", "matchslot-staging"]; assert.match(identity(scheme, "live", REL.version).join(), /other app's scheme/);
  const name = clone(stagingCfg); name.name = "CourtBook Staging"; assert.match(identity(name, "staging", REL.version).join(), /old brand/);
  const rt = clone(cfg); rt.runtimeVersion = "0.7.0"; assert.match(identity(rt, "live", REL.version).join(), /runtime/);
  const ver = clone(cfg); ver.version = "0.7.9"; assert.match(identity(ver, "live", REL.version).join(), /version 0.7.9/);
  const upd = clone(cfg); upd.updates = { url: "http://example.com/updates" }; assert.match(identity(upd, "live", REL.version).join(), /updates URL/);
  assert.match(identity(cfg, "staging", REL.version).join(), /android package app.matchslot.mobile,/);   // the live config used as staging
});
