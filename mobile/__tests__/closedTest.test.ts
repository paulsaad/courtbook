/**
 * Paul (16 Dec, architecture approved for preparation only): Google Play closed testing = the live app's identity
 * (app.matchslot.mobile) on the STAGING database, Android only, profile and native update channel "closedtest".
 * Two independent locks, each tested over every combination:
 *   build guard (config/buildGuard.js): profile × package × database × platform;
 *   the app at start (lib/variant.ts checkConnection): package × database × native channel.
 * And WS11: a session of one database never survives into another (lib/environmentReset.ts).
 */
import { BUNDLE_ID, CLOSED_TEST_CHANNEL, LEGACY_BUNDLE_ID, PROJECT_REF, checkConnection } from "../lib/variant";
import { BACKEND_KEY, authKey, settleEnvironment, type Store } from "../lib/environmentReset";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const guard = require("../config/buildGuard.js");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const eas = require("../eas.json");

const live = `https://${PROJECT_REF.production}.supabase.co`, staging = `https://${PROJECT_REF.staging}.supabase.co`;
const URLS = { live, staging } as const;
const build = (env: Record<string, string>) => { try { return guard.checkBuildEnv({ EAS_BUILD: "true", ...env }, [], {}) ?? "allowed"; } catch (e) { return (e as Error).message; } };

describe("build guard: every profile × app variant × database × platform", () => {
  // exactly these are allowed; everything else in the grid is refused
  const ALLOWED = new Set([
    "staging|staging|staging|android", "staging|staging|staging|ios",
    "preview|live|live|android", "preview|live|live|ios", "pilot|live|live|android", "pilot|live|live|ios",
    "production|live|live|android", "production|live|live|ios",
    "closedtest|live|staging|android",
  ]);
  for (const profile of ["staging", "preview", "pilot", "production", "closedtest"]) {
    for (const variant of ["staging", "live"]) {
      for (const db of ["staging", "live"] as const) {
        for (const platform of ["android", "ios"]) {
          const key = `${profile}|${variant}|${db}|${platform}`;
          test(`${key} → ${ALLOWED.has(key) ? "allowed" : "refused"}`, () => {
            const env: Record<string, string> = { EAS_BUILD_PROFILE: profile, EAS_BUILD_PLATFORM: platform, EXPO_PUBLIC_SUPABASE_URL: URLS[db] };
            if (variant === "staging") env.APP_VARIANT = "staging";
            const r = build(env);
            if (ALLOWED.has(key)) expect(r).toBe("allowed"); else expect(r).toMatch(/MatchSlot build refused/);
          });
        }
      }
    }
  }
  test("closedtest: no feature switch, and the resolved package must be the live one", () => {
    for (const sw of ["EXPO_PUBLIC_PUSH", "EXPO_PUBLIC_PHOTO_UPLOADS", "EXPO_PUBLIC_FEE_PAYMENTS"]) {
      expect(build({ EAS_BUILD_PROFILE: "closedtest", EAS_BUILD_PLATFORM: "android", EXPO_PUBLIC_SUPABASE_URL: staging, [sw]: "1" })).toMatch(/does not approve/);
    }
    const cfg = { ios: { bundleIdentifier: BUNDLE_ID.production }, android: { package: BUNDLE_ID.staging }, version: "0.9.0", runtimeVersion: { policy: "appVersion" } };
    expect(() => guard.checkResolvedConfig(cfg, { EAS_BUILD: "true", EAS_BUILD_PROFILE: "closedtest" }, "0.9.0", {})).toThrow(/must build Android package app\.matchslot\.mobile/);
  });
  test("eas.json closedtest: store app bundle, its own channel, staging values, nothing set in its env", () => {
    expect(eas.build.closedtest).toEqual({ distribution: "store", environment: "development", autoIncrement: true, android: { buildType: "app-bundle" }, channel: CLOSED_TEST_CHANNEL });
    const channels = Object.values(eas.build as Record<string, { channel: string }>).map((p) => p.channel);
    expect(channels.filter((c) => c === CLOSED_TEST_CHANNEL)).toHaveLength(1);   // no other profile shares the channel
  });
});

describe("the app at start: every package × database × native channel", () => {
  const PKGS = { live: BUNDLE_ID.production, staging: BUNDLE_ID.staging, legacyLive: LEGACY_BUNDLE_ID.production, legacyStaging: LEGACY_BUNDLE_ID.staging, unknown: "com.example.other" };
  const CHANNELS = ["closedtest", "production", "pilot", "preview", "staging", "development", null];
  const allowed = (pkg: keyof typeof PKGS, db: keyof typeof URLS, ch: string | null) => {
    if (ch === CLOSED_TEST_CHANNEL) return pkg === "live" && db === "staging";          // the closed test: staging only
    if (pkg === "live" || pkg === "legacyLive") return db === "live";                    // unchanged
    if (pkg === "staging" || pkg === "legacyStaging") return db === "staging";           // unchanged
    return false;
  };
  for (const pkg of Object.keys(PKGS) as (keyof typeof PKGS)[]) {
    for (const db of ["live", "staging"] as const) {
      for (const ch of CHANNELS) {
        const want = allowed(pkg, db, ch);
        test(`${pkg} × ${db} × ${ch ?? "(none)"} → ${want ? "connects" : "refused"}`, () => {
          expect(checkConnection(PKGS[pkg], URLS[db], ch).ok).toBe(want);
        });
      }
    }
  }
  test("the closed test is the staging environment inside the app; a closed-test binary given the live database says so", () => {
    expect(checkConnection(BUNDLE_ID.production, staging, CLOSED_TEST_CHANNEL)).toEqual({ ok: true, variant: "staging" });
    const r = checkConnection(BUNDLE_ID.production, live, CLOSED_TEST_CHANNEL);
    expect(r.ok === false && r.message).toMatch(/closed-test app; it uses the test database only/);
  });
});

describe("WS11: a session of one database never survives into another", () => {
  const mem = (init: Record<string, string> = {}, fail: string[] = []) => {
    const m = new Map(Object.entries(init));
    const s: Store = {
      get: async (k) => m.get(k) ?? null,
      set: async (k, v) => { if (fail.includes(`set:${k}`)) throw new Error("x"); m.set(k, v); },
      removeChunked: async (k) => { if (fail.includes(`rm:${k}`)) throw new Error("x"); m.delete(k); },
    };
    return { m, s };
  };
  test("closed test (staging) → production (live): the staging token goes, the live one is never touched", async () => {
    const { m, s } = mem({ [BACKEND_KEY]: PROJECT_REF.staging, [authKey(PROJECT_REF.staging)]: "staging-session", [`${authKey(PROJECT_REF.staging)}-user`]: "u", [`${authKey(PROJECT_REF.staging)}-code-verifier`]: "v", [authKey(PROJECT_REF.production)]: "live-session" });
    expect(await settleEnvironment(live, s)).toBe("reset");
    expect([...m.keys()].sort()).toEqual([BACKEND_KEY, authKey(PROJECT_REF.production)].sort());
    expect(m.get(BACKEND_KEY)).toBe(PROJECT_REF.production);
    expect(await settleEnvironment(live, s)).toBe("same");
  });
  test("a binary from before this check (nothing remembered): every other database's token is removed too", async () => {
    const { m, s } = mem({ [authKey(PROJECT_REF.staging)]: "staging-session" });
    expect(await settleEnvironment(live, s)).toBe("first");
    expect(m.has(authKey(PROJECT_REF.staging))).toBe(false);
  });
  test("a failed removal is retried at the next start (the remembered database is not moved on)", async () => {
    const { m, s } = mem({ [BACKEND_KEY]: PROJECT_REF.staging, [authKey(PROJECT_REF.staging)]: "staging-session" }, [`rm:${authKey(PROJECT_REF.staging)}`]);
    expect(await settleEnvironment(live, s)).toBe("failed");
    expect(m.get(BACKEND_KEY)).toBe(PROJECT_REF.staging);
    expect(await settleEnvironment(live, mem(Object.fromEntries(m)).s)).toBe("reset");
  });
  test("the same database: nothing is removed", async () => {
    const { m, s } = mem({ [BACKEND_KEY]: PROJECT_REF.staging, [authKey(PROJECT_REF.staging)]: "staging-session" });
    expect(await settleEnvironment(staging, s)).toBe("same");
    expect(m.get(authKey(PROJECT_REF.staging))).toBe("staging-session");
  });
  test("per-database session keys (supabase-js default sb-<ref>-auth-token): the live client cannot read a staging token", () => {
    expect(authKey(PROJECT_REF.staging)).not.toBe(authKey(PROJECT_REF.production));
  });
});
