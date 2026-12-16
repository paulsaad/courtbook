/**
 * Paul (16 Dec): Google Play closed testing = the live app's identity (app.matchslot.mobile) on the STAGING database,
 * Android only, profile/channel "closedtest". Prepared, not built. Both locks still hold everywhere else: the build
 * guard refuses any other pairing, and the app connects to staging only from a binary on the closedtest channel.
 */
import { BUNDLE_ID, CLOSED_TEST_CHANNEL, LEGACY_BUNDLE_ID, PROJECT_REF, checkConnection } from "../lib/variant";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const guard = require("../config/buildGuard.js");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const eas = require("../eas.json");

const live = `https://${PROJECT_REF.production}.supabase.co`, staging = `https://${PROJECT_REF.staging}.supabase.co`;
const ct = { EAS_BUILD: "true", EAS_BUILD_PROFILE: "closedtest", EAS_BUILD_PLATFORM: "android", EXPO_PUBLIC_SUPABASE_URL: staging };
const check = (env: Record<string, string>) => { try { return guard.checkBuildEnv(env, [], {}); } catch (e) { return (e as Error).message; } };

describe("the closed-test build (prepared only)", () => {
  test("eas.json: store app bundle, channel closedtest, staging environment, no app variant, no feature switch", () => {
    const p = eas.build.closedtest;
    expect(p).toEqual({ distribution: "store", environment: "development", autoIncrement: true, android: { buildType: "app-bundle" }, channel: "closedtest" });
    expect(p.env).toBeUndefined();
    expect(eas.build.closedtest.channel).toBe(CLOSED_TEST_CHANNEL);
  });

  test("the guard allows exactly: Android, the live app, the staging database", () => {
    expect(check(ct)).toBeNull();
    expect(check({ ...ct, EXPO_PUBLIC_SUPABASE_URL: live })).toMatch(/needs EXPO_PUBLIC_SUPABASE_URL to be the staging project's address/);
    expect(check({ ...ct, EAS_BUILD_PLATFORM: "ios" })).toMatch(/builds android only/);
    expect(check({ ...ct, APP_VARIANT: "staging" })).toMatch(/must build the live app/);
    expect(check({ ...ct, EXPO_PUBLIC_PUSH: "1" })).toMatch(/does not approve push/);
  });

  test("every other profile keeps its own database: the live app on staging is still refused for pilot, production and preview", () => {
    for (const profile of ["pilot", "production", "preview"]) {
      expect(check({ ...ct, EAS_BUILD_PROFILE: profile })).toMatch(/needs EXPO_PUBLIC_SUPABASE_URL to be the live project's address/);
    }
  });

  test("the resolved configuration must be the live package (the Play listing that becomes production)", () => {
    const cfg = { ios: { bundleIdentifier: BUNDLE_ID.production }, android: { package: BUNDLE_ID.production }, version: "0.9.0", runtimeVersion: { policy: "appVersion" } };
    expect(() => guard.checkResolvedConfig({ ...cfg, android: { package: BUNDLE_ID.staging } }, ct, "0.9.0", {})).toThrow(/must build Android package app\.matchslot\.mobile/);
  });

  test("the app: the live app reaches staging only from a closedtest binary; its channel is native, so no update can move another binary there", () => {
    expect(checkConnection(BUNDLE_ID.production, staging, CLOSED_TEST_CHANNEL)).toEqual({ ok: true, variant: "staging" });
    expect(checkConnection(BUNDLE_ID.production, live, CLOSED_TEST_CHANNEL)).toEqual({ ok: true, variant: "production" });
    for (const channel of ["pilot", "production", "preview", null]) expect(checkConnection(BUNDLE_ID.production, staging, channel).ok).toBe(false);
    expect(checkConnection(LEGACY_BUNDLE_ID.production, staging, CLOSED_TEST_CHANNEL).ok).toBe(false);
    expect(checkConnection(BUNDLE_ID.staging, live, CLOSED_TEST_CHANNEL).ok).toBe(false);
  });
});
