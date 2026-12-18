/**
 * Paul (16 Dec, architecture approved for preparation only): Google Play closed testing = the live app's identity
 * (app.matchslot.mobile) on the STAGING database, Android (Play closed testing) and iOS (TestFlight, 18 Dec), profile and native
 * update channel "closedtest".
 * Two independent locks, each tested over every combination:
 *   build guard (config/buildGuard.js): profile × package × database × platform;
 *   the app at start (lib/variant.ts checkConnection): package × database × native channel.
 * And WS11: a session of one database never survives into another (lib/environmentReset.ts).
 */
import { readAuthReturn } from "../lib/authReturn";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BUNDLE_ID, CLOSED_TEST_CHANNEL, LEGACY_BUNDLE_ID, PROJECT_REF, checkConnection } from "../lib/variant";
import { BACKEND_KEY, authKey, settleEnvironment, type Store } from "../lib/environmentReset";
import { DESK_INDEX, accountsIndexKey, forgetDatabase, settleAccountRecords, type RecordStore } from "../lib/accountRecords";
import { accountKeys, closingMarkerKey, legacyAccountKeys } from "../lib/accountKeys";
import { legacyRecordsAreOurs, scopedAccount } from "../lib/backendIdentity";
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
    "closedtest|live|staging|android", "closedtest|live|staging|ios",   // iOS: TestFlight (18 Dec)
    // the closed test builds with the staging app's EAS environment, which holds APP_VARIANT=staging: ignored for this
    // profile (app.config.ts builds the live package; checkResolvedConfig enforces it, tested below)
    "closedtest|staging|staging|android", "closedtest|staging|staging|ios",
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
  test("closedtest (18 Dec): photos approved for it, push inert (channel gate), payments refused; the resolved package must be the live one", () => {
    for (const platform of ["android", "ios"]) {
      const env = { EAS_BUILD: "true", EAS_BUILD_PROFILE: "closedtest", EAS_BUILD_PLATFORM: platform, EXPO_PUBLIC_SUPABASE_URL: staging };
      const real = (e: Record<string, string>) => { try { return guard.checkBuildEnv(e) ?? "allowed"; } catch (x) { return (x as Error).message; } };   // this tree's requirements
      expect(real({ ...env, EXPO_PUBLIC_PHOTO_UPLOADS: "1" })).toBe("allowed");
      expect(real({ ...env, EXPO_PUBLIC_PUSH: "1" })).toBe("allowed");   // off in the app on the closedtest channel
      expect(real({ ...env, EXPO_PUBLIC_FEE_PAYMENTS: "1" })).toMatch(/forbids|does not approve/);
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

describe("the closed test resolves to the live package even with the staging environment's APP_VARIANT", () => {
  const base = { EAS_BUILD: "true", EAS_BUILD_PROFILE: "closedtest", EAS_BUILD_PLATFORM: "android", EXPO_PUBLIC_SUPABASE_URL: staging, APP_VARIANT: "staging" };
  const resolveWith = (env: Record<string, string>) => {
    const saved = { ...process.env };
    try {
      Object.assign(process.env, env);
      jest.resetModules();
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require("../app.config");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const appJson = require("../app.json");
      return (mod.default ?? mod)({ config: appJson.expo });
    } finally { process.env = saved; }
  };
  test("app.config: closedtest + APP_VARIANT=staging → app.matchslot.mobile (live name, scheme, icon), and the guard accepts the result", () => {
    const cfg = resolveWith({ ...base, EAS_BUILD: "" });   // configuration only (EAS_BUILD empty: the guard runs separately below)
    expect([cfg.android.package, cfg.ios.bundleIdentifier, cfg.scheme, cfg.name]).toEqual([BUNDLE_ID.production, BUNDLE_ID.production, "matchslot", "MatchSlot"]);
    expect(() => guard.checkResolvedConfig(cfg, base, cfg.version, { backend: { stage: null } })).not.toThrow(/package|bundle/);
  });
  test("the staging profile with the same environment still builds the staging app", () => {
    const cfg = resolveWith({ EAS_BUILD: "", EAS_BUILD_PROFILE: "staging", APP_VARIANT: "staging", EXPO_PUBLIC_SUPABASE_URL: staging });
    expect(cfg.android.package).toBe(BUNDLE_ID.staging);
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

describe("WS11: nothing of one database survives into another (Paul 16 Dec: keyed by database, not by distinct ids)", () => {
  const S = PROJECT_REF.staging, L = PROJECT_REF.production;
  // one in-memory keystore behind both the environment store and the record store
  const phone = (init: Record<string, string> = {}, fail: (op: string, k: string) => boolean = () => false) => {
    const m = new Map(Object.entries(init));
    const op = (o: string, k: string) => { if (fail(o, k)) throw new Error(`fail ${o} ${k}`); };
    const r: RecordStore = {
      getChunked: async (k) => { op("get", k); return m.get(k) ?? null; }, setChunked: async (k, v) => { op("set", k); m.set(k, v); }, removeChunked: async (k) => { op("rm", k); m.delete(k); },
      getPlain: async (k) => { op("get", k); return m.get(k) ?? null; }, setPlain: async (k, v) => { op("set", k); m.set(k, v); }, removePlain: async (k) => { op("rm", k); m.delete(k); },
    };
    const env: Store = { get: r.getPlain, set: r.setPlain, removeChunked: r.removeChunked, forgetDatabase: (ref) => forgetDatabase(ref, r) };
    return { m, r, env };
  };
  const ID = "c9000000-0000-4000-8000-0000000000aa";   // THE SAME account id on both databases

  test("the same account id on staging and live gets two separate records; neither key reads the other", () => {
    expect(accountKeys(ID, S)).not.toEqual(accountKeys(ID, L));
    for (const [a, b] of [[accountKeys(ID, S), accountKeys(ID, L)]]) {
      for (const k of [...a.chunked, ...a.plain]) expect([...b.chunked, ...b.plain]).not.toContain(k);
    }
    expect(closingMarkerKey(ID, S)).not.toBe(closingMarkerKey(ID, L));
    expect(scopedAccount(ID, S)).toBe(`${S}.${ID}`);
  });

  test("closed test → production upgrade: the staging records of an account with the SAME id are removed, the live ones kept, the staging session gone", async () => {
    const { m, r, env } = phone({ [BACKEND_KEY]: S, [authKey(S)]: "staging-session", [authKey(L)]: "live-session" });
    await settleAccountRecords(ID, { s: r, ref: S, ours: false });          // the closed-test app signed in on staging
    for (const k of [...accountKeys(ID, S).chunked, ...accountKeys(ID, S).plain, closingMarkerKey(ID, S)]) m.set(k, "staging record");
    for (const k of [...accountKeys(ID, L).chunked, ...accountKeys(ID, L).plain]) m.set(k, "live record");
    m.set(DESK_INDEX, JSON.stringify([`walkin.${scopedAccount(ID, S)}.club`, `walkin.${scopedAccount(ID, L)}.club`]));
    m.set(`walkin.${scopedAccount(ID, S)}.club`, "staging draft"); m.set(`walkin.${scopedAccount(ID, L)}.club`, "live draft");
    expect(await settleEnvironment(live, env)).toBe("reset");               // the production binary starts on live
    const left = [...m.entries()];
    expect(left.filter(([, v]) => /staging/.test(v))).toEqual([]);          // no staging session, record or draft left
    expect(left.filter(([, v]) => v === "live record")).toHaveLength(4);
    expect(m.get(authKey(L))).toBe("live-session");
    expect(JSON.parse(m.get(DESK_INDEX)!)).toEqual([`walkin.${scopedAccount(ID, L)}.club`]);
    expect(m.has(accountsIndexKey(S))).toBe(false);
    expect(m.get(BACKEND_KEY)).toBe(L);
  });

  test("interrupted cleanup: a failure at any removal keeps the old database remembered, and the next start finishes", async () => {
    const seed = () => { const init: Record<string, string> = { [BACKEND_KEY]: S, [authKey(S)]: "staging-session", [accountsIndexKey(S)]: JSON.stringify([ID]) };
      for (const k of [...accountKeys(ID, S).chunked, ...accountKeys(ID, S).plain]) init[k] = "staging record"; return init; };
    for (const victim of [authKey(S), accountKeys(ID, S).chunked[1], accountKeys(ID, S).plain[0], accountsIndexKey(S), BACKEND_KEY]) {
      const first = phone(seed(), (o, k) => (o === "rm" || o === "set") && k === victim);
      expect(await settleEnvironment(live, first.env)).toBe("failed");
      expect(first.m.get(BACKEND_KEY)).toBe(S);                             // not moved on: retried
      const again = phone(Object.fromEntries(first.m));                    // next start, the failure gone
      expect(await settleEnvironment(live, again.env)).toBe("reset");
      expect([...again.m.values()].filter((v) => /staging/.test(v))).toEqual([]);
    }
  });

  test("records from before the change: the closed test never reads them (they would be live's); a natural app moves them, interrupted or not", async () => {
    const old = legacyAccountKeys(ID);
    const seed = () => Object.fromEntries([...old.chunked, ...old.plain].map((k) => [k, "old record"]));
    const ct = phone(seed());
    expect(await settleAccountRecords(ID, { s: ct.r, ref: S, ours: false })).toBe("ignored");
    expect([...accountKeys(ID, S).chunked, ...accountKeys(ID, S).plain].map((k) => ct.m.get(k))).toEqual([undefined, undefined, undefined, undefined]);
    expect([...old.chunked, ...old.plain].every((k) => ct.m.get(k) === "old record")).toBe(true);   // left alone, never read
    // natural app (the staging app on staging): moved; an interruption after copying is completed without overwriting
    const nat = phone(seed(), (o, k) => o === "rm" && k === old.chunked[1]);
    await expect(settleAccountRecords(ID, { s: nat.r, ref: S, ours: true })).rejects.toThrow();
    nat.m.set(accountKeys(ID, S).chunked[0], "newer record");             // written by the app meanwhile
    const resumed = phone(Object.fromEntries(nat.m));
    expect(await settleAccountRecords(ID, { s: resumed.r, ref: S, ours: true })).toBe("moved");
    expect(resumed.m.get(accountKeys(ID, S).chunked[0])).toBe("newer record");                    // never overwritten
    expect(accountKeys(ID, S).chunked.slice(1).map((k) => resumed.m.get(k))).toEqual(["old record", "old record"]);
    expect([...old.chunked, ...old.plain].some((k) => resumed.m.has(k))).toBe(false);
    expect(JSON.parse(resumed.m.get(accountsIndexKey(S))!)).toEqual([ID]);
  });

  test("whose old records are they: by package and database (the closed test: none)", () => {
    expect(legacyRecordsAreOurs(BUNDLE_ID.staging, S)).toBe(true);
    expect(legacyRecordsAreOurs(BUNDLE_ID.production, L)).toBe(true);
    expect(legacyRecordsAreOurs(BUNDLE_ID.production, S)).toBe(false);    // closed test
    expect(legacyRecordsAreOurs(BUNDLE_ID.staging, L)).toBe(false);
    expect(legacyRecordsAreOurs(null, S)).toBe(false);
  });

  test("supabase-js keeps each database's session under its own key; all three of the other database's keys are removed", async () => {
    const { m, env } = phone({ [BACKEND_KEY]: S, [authKey(S)]: "s", [`${authKey(S)}-user`]: "s", [`${authKey(S)}-code-verifier`]: "s", [authKey(L)]: "l" });
    expect(await settleEnvironment(live, env)).toBe("reset");
    expect([...m.keys()].sort()).toEqual([BACKEND_KEY, authKey(L)].sort());
    expect(await settleEnvironment(live, env)).toBe("same");
  });

  test("a binary from before this check (nothing remembered) still removes the other database's session", async () => {
    const { m, env } = phone({ [authKey(S)]: "s" });
    expect(await settleEnvironment(live, env)).toBe("first");
    expect(m.has(authKey(S))).toBe(false);
  });
});

describe("item 3: Google sign-in in the closed test (callback, PKCE, the other environment's callbacks)", () => {
  const CLOSED = "matchslot://auth-callback", STAGING_APP = "matchslot-staging://auth-callback";
  test("the closed-test build's callback is the live config's matchslot://auth-callback (staging auth must allow it: Main, a configuration GO)", () => {
    const saved = { ...process.env };
    try {
      Object.assign(process.env, { EAS_BUILD_PROFILE: "closedtest", APP_VARIANT: "staging", EAS_BUILD: "" });
      jest.resetModules();
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const cfg = (require("../app.config").default)({ config: require("../app.json").expo });
      expect(`${cfg.scheme}://auth-callback`).toBe(CLOSED);
    } finally { process.env = saved; }
  });
  test("a callback for the other environment's app is refused (wrong_place); only the exact address with a code is accepted", () => {
    expect(readAuthReturn(`${STAGING_APP}?code=abcdefgh12345678`, CLOSED)).toEqual({ kind: "wrong_place" });
    expect(readAuthReturn(`${CLOSED}?code=abcdefgh12345678`, `${STAGING_APP}`)).toEqual({ kind: "wrong_place" });
    expect(readAuthReturn(`${CLOSED}-evil?code=abcdefgh12345678`, CLOSED)).toEqual({ kind: "wrong_place" });
    expect(readAuthReturn("https://staging.matchslot.app/?code=abcdefgh12345678", CLOSED)).toEqual({ kind: "wrong_place" });   // Supabase's Site URL fallback
    expect(readAuthReturn(`${CLOSED}?error=access_denied`, CLOSED)).toEqual({ kind: "refused" });
    expect(readAuthReturn(`${CLOSED}?code=abcdefgh12345678`, CLOSED)).toEqual({ kind: "code", code: "abcdefgh12345678" });
  });
  test("PKCE: the client is configured for PKCE, and its verifier is kept under the database's own key, so a code from the other environment cannot be exchanged here", () => {
    const src = readFileSync(join(__dirname, "../lib/supabase.ts"), "utf8");
    expect(src).toMatch(/flowType: "pkce"/);
    expect(src).not.toMatch(/storageKey:/);                     // the per-database default sb-<ref>-auth-token(-code-verifier)
    expect(`${authKey(PROJECT_REF.staging)}-code-verifier`).not.toBe(`${authKey(PROJECT_REF.production)}-code-verifier`);
  });
});
