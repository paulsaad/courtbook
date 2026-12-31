/**
 * Pilot review item 3 (11 Dec): 0.9.0 cannot reach an installed 0.8.0 app through an update.
 * Expo delivers an update only to binaries with the SAME runtime version; with policy "appVersion" the runtime is the
 * app version. Proved here for the resolved configuration of every distributed profile, against the guard that every
 * update runs (scripts/ota-guard.mjs → config/releaseRuntime.js), including wrong channels, conflicting environment
 * variables and stale release metadata. The installed 0.8.0 builds (Android #21, iOS #23) were built from
 * build/080-c9 b4a7498d, whose app.json says version 0.8.0 with the same policy: runtime 0.8.0.
 */
import { spawnSync, execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { numberedGuard } from "./fixtures/otaTree";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { checkReleaseRuntime } = require("../config/releaseRuntime");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const appJson = require("../app.json");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const req = require("../release/requirements.json");
const INSTALLED_080 = { build: "b4a7498df46df0557fe6e8f8bc06a185ef26690d", runtime: "0.8.0" };

describe("this release's runtime", () => {
  it("is 1.0.0 (Paul, 29 Dec), follows the app version, and 0.8.0 and 0.9.0 are listed as superseded", () => {
    expect(checkReleaseRuntime(appJson, req)).toEqual({ runtime: "1.0.0" });
    expect(req.supersedes).toEqual(expect.arrayContaining(["0.8.0", "0.9.0"]));
    expect("1.0.0").not.toBe(INSTALLED_080.runtime);
    // the installed staging builds 7 and 8 run 0.9.0: no 1.0.0 update can reach them (new staging builds first)
    expect(() => checkReleaseRuntime({ expo: { ...appJson.expo, version: "0.9.0" } }, req)).toThrow(/stale or mismatched/);
    expect(req.supersedes).toContain(INSTALLED_080.runtime);
  });
  it("the installed 0.8.0 builds' commit says runtime 0.8.0 (read from git when the history is present)", () => {
    let old: string | null = null;
    try { old = execFileSync("git", ["show", `${INSTALLED_080.build}:mobile/app.json`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); } catch { /* not fetched */ }
    // CI fetches the commit and sets REQUIRE_HISTORY=1: there, a missing commit FAILS (review item 4: no silent return).
    // Elsewhere (a local clone without that commit) the test says so on the console and asserts the fixed values only.
    if (old === null) {
      expect(process.env.REQUIRE_HISTORY).not.toBe("1");
      console.warn("runtimeSeparation090: b4a7498d is not in this clone; the installed build's config was NOT read");
      return;
    }
    const o = JSON.parse(old).expo;
    expect([o.version, o.runtimeVersion]).toEqual([INSTALLED_080.runtime, { policy: "appVersion" }]);
  });
});

describe("stale or wrong release metadata is refused", () => {
  const A = (version: unknown, runtimeVersion: unknown = { policy: "appVersion" }) => ({ expo: { version, runtimeVersion } });
  it.each([
    ["the app still says 0.8.0 while the release is 0.9.0", A("0.8.0"), { version: "0.9.0", supersedes: ["0.8.0"] }, /stale or mismatched/],
    ["requirements still say 0.8.0 while the app says 0.9.0", A("0.9.0"), { version: "0.8.0" }, /stale or mismatched/],
    ["both say 0.8.0 but 0.8.0 is superseded", A("0.8.0"), { version: "0.8.0", supersedes: ["0.8.0"] }, /superseded/],
    ["a fixed runtime string equal to the old runtime", A("0.9.0", "0.8.0"), { version: "0.9.0" }, /policy "appVersion"/],
    ["a fingerprint runtime (could match an old binary)", A("0.9.0", { policy: "fingerprint" }), { version: "0.9.0" }, /policy "appVersion"/],
    ["no version", A(undefined), { version: "0.9.0" }, /no usable version/],
    ["requirements without a version", A("0.9.0"), {}, /names no version/],
  ])("%s", (_t, a, r, re) => expect(() => checkReleaseRuntime(a, r)).toThrow(re as RegExp));
});

describe("resolved configuration of every distributed profile", () => {
  const saved = { ...process.env };
  const SELECTS = /^(APP_VARIANT$|EAS_BUILD|MATCHSLOT_FIREBASE_)/;
  afterEach(() => { process.env = { ...saved }; jest.resetModules(); });
  const load = (env: Record<string, string>) => {
    process.env = Object.fromEntries(Object.entries(saved).filter(([k]) => !SELECTS.test(k))) as NodeJS.ProcessEnv;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    for (const k of require("../config/buildGuard").forbiddenFromRequirements()) delete process.env[k];
    Object.assign(process.env, env);
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("../app.config");
    return (mod.default ?? mod)({ config: appJson.expo });
  };
  it.each([[{}], [{ APP_VARIANT: "staging" }], [{ APP_VERSION: "0.8.0", EXPO_RUNTIME_VERSION: "0.8.0", RUNTIME_VERSION: "0.8.0" }]])(
    "env %j: version 1.0.0 and runtime policy appVersion (environment variables cannot change them)", (env) => {
      const c = load(env as Record<string, string>);
      expect([c.version, c.runtimeVersion]).toEqual(["1.0.0", { policy: "appVersion" }]);
    });
});

describe("the OTA guard every update runs", () => {
  const S = "https://pwznauyioqykdwodwpvx.supabase.co", L = "https://lgujfbwunokobjxlvpuf.supabase.co";
  const dir = mkdtempSync(join(tmpdir(), "rt-"));
  const run = (app: string, env: string) => {
    const f = join(dir, `e${Math.random()}`); writeFileSync(f, env);
    const r = spawnSync("node", [GUARD, app, f], { encoding: "utf8" });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  const GUARD = numberedGuard();   // a copy whose database changes are numbered (final review item 2): runtime checks only
  it("17 Dec: a staging update with push on (approved for staging) is allowed, runtime 1.0.0", () => {
    const r = run("staging", `APP_VARIANT=staging\nEXPO_PUBLIC_SUPABASE_URL=${S}\nEXPO_PUBLIC_PUSH=1\n`);
    expect(r.code).toBe(0); expect(r.out).toMatch(/runtime 1\.0\.0/);
  });
  it("a correct staging update states runtime 1.0.0", () => {
    const r = run("staging", `APP_VARIANT=staging\nEXPO_PUBLIC_SUPABASE_URL=${S}\n`);
    expect(r.code).toBe(0); expect(r.out).toMatch(/runtime 1\.0\.0/);
  });
  it.each([["pilot"], ["live"]])("29 Dec (Paul: push on at launch): push on in the %s channel is approved for the live app, runtime 1.0.0", (app) => {
    const r = run(app, `EXPO_PUBLIC_SUPABASE_URL=${L}\nEXPO_PUBLIC_PUSH=1\n`);
    expect(r.code).toBe(0); expect(r.out).toMatch(/runtime 1\.0\.0/);
  });
  it.each([
    ["staging code to the pilot channel (staging variant in the pilot environment)", "pilot", `APP_VARIANT=staging\nEXPO_PUBLIC_SUPABASE_URL=${S}\n`],
    ["pilot channel wired to the staging database", "pilot", `EXPO_PUBLIC_SUPABASE_URL=${S}\n`],
    ["live channel wired to the staging database", "live", `EXPO_PUBLIC_SUPABASE_URL=${S}\n`],
    ["staging channel wired to the live database", "staging", `APP_VARIANT=staging\nEXPO_PUBLIC_SUPABASE_URL=${L}\n`],
    ["conflicting switch: in-app payment on in the channel's environment", "staging", `APP_VARIANT=staging\nEXPO_PUBLIC_SUPABASE_URL=${S}\nEXPO_PUBLIC_FEE_PAYMENTS=1\n`],
    ["push spelled other than 1 on staging", "staging", `APP_VARIANT=staging\nEXPO_PUBLIC_SUPABASE_URL=${S}\nEXPO_PUBLIC_PUSH=true\n`],
    ["an unknown channel", "production", `EXPO_PUBLIC_SUPABASE_URL=${L}\n`],
  ])("%s: refused", (_t, app, env) => expect(run(app, env).code).toBe(1));
});
