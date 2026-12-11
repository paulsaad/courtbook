// Android push configuration (config/firebase.js, app.config.ts, scripts/check-firebase.mjs).
// Fixture files are written to a temp folder (outside the repo, as EAS file variables are); their project IDs are test
// IDs that never match an approved project, so none of them can pass a release build.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const fb = require("../config/firebase");

/** A fake key header, built at run time so no tracked file contains one (noCredentials.test.ts). */
const FAKE_PEM = ["-----BEGIN", "PRIVATE KEY-----"].join(" ");
const STG = "app.matchslot.mobile.staging";
const LIVE = "app.matchslot.mobile";
const EXPECTED = { staging: "matchslot-stg-test1", live: "matchslot-live-test1" };

let dir: string;
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "fbcfg-")); });
afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); });

let n = 0;
function file(content: unknown): string {
  const p = path.join(dir, `f${++n}.json`);
  fs.writeFileSync(p, typeof content === "string" ? content : JSON.stringify(content));
  return p;
}
const client = (pkg: string) => ({ client_info: { mobilesdk_app_id: "1:1:android:abc", android_client_info: { package_name: pkg } }, api_key: [{ current_key: "AIza-not-a-real-key" }] });
const gs = (projectId: string, ...pkgs: string[]) => ({ project_info: { project_id: projectId, project_number: "1" }, client: pkgs.map(client), configuration_version: "1" });

const easAndroid = (profile: string, extra: Record<string, string> = {}) => ({
  EAS_BUILD: "true", EAS_BUILD_PLATFORM: "android", EAS_BUILD_PROFILE: profile,
  ...(profile === "staging" ? { APP_VARIANT: "staging" } : {}),
  // every distributed EAS build carries its own database address (config/buildGuard.js refuses one without it)
  EXPO_PUBLIC_SUPABASE_URL: profile === "staging" ? "https://pwznauyioqykdwodwpvx.supabase.co" : "https://lgujfbwunokobjxlvpuf.supabase.co", ...extra,
});
const resolve = (env: Record<string, string | undefined>) => fb.resolveAndroidFirebase(env, { expected: EXPECTED, repoRoot: path.resolve(__dirname, "..", "..") });
const code = (f: () => unknown) => { try { f(); return null; } catch (e) { return (e as { code?: string }).code ?? String(e); } };

describe("1–2. the right file for each app", () => {
  test("1. staging build: its own file, its package, its project", () => {
    const f = file(gs(EXPECTED.staging, STG));
    expect(resolve(easAndroid("staging", { MATCHSLOT_FIREBASE_ANDROID_STAGING: f }))).toEqual({ googleServicesFile: f, variant: "staging", reason: "eas-android" });
  });
  test("2. production and pilot builds: the live file", () => {
    const f = file(gs(EXPECTED.live, LIVE));
    for (const p of ["production", "pilot"]) expect(resolve(easAndroid(p, { MATCHSLOT_FIREBASE_ANDROID_LIVE: f })).googleServicesFile).toBe(f);
  });
});

describe("3–7. a bad file stops an Android release build", () => {
  test("3. missing file: variable unset, or pointing nowhere", () => {
    // Each case names its own guard (WS2, 10 Dec): an unset variable and an unreadable path are separate checks, so
    // disabling either one alone is caught (the other would otherwise answer with the same code).
    expect(() => resolve(easAndroid("staging"))).toThrow(/^MATCHSLOT_FIREBASE_ANDROID_STAGING is not set: /);
    expect(code(() => resolve(easAndroid("staging")))).toBe("missing");
    expect(() => resolve(easAndroid("staging", { MATCHSLOT_FIREBASE_ANDROID_STAGING: path.join(dir, "nope.json") })))
      .toThrow(/^MATCHSLOT_FIREBASE_ANDROID_STAGING points to a file that cannot be read\.$/);
  });
  test("4. invalid JSON, and a JSON that is not an object", () => {
    expect(code(() => resolve(easAndroid("staging", { MATCHSLOT_FIREBASE_ANDROID_STAGING: file("{ not json") })))).toBe("json");
    expect(code(() => resolve(easAndroid("staging", { MATCHSLOT_FIREBASE_ANDROID_STAGING: file([1, 2]) })))).toBe("json");
  });
  test("5. wrong package identifier", () => {
    expect(code(() => resolve(easAndroid("staging", { MATCHSLOT_FIREBASE_ANDROID_STAGING: file(gs(EXPECTED.staging, "com.example.other")) })))).toBe("package");
  });
  test("6. wrong Firebase project", () => {
    expect(code(() => resolve(easAndroid("staging", { MATCHSLOT_FIREBASE_ANDROID_STAGING: file(gs("someone-elses-proj", STG)) })))).toBe("project");
  });
  test("7. several Android clients (e.g. both MatchSlot apps in one file), and a client without a package", () => {
    expect(code(() => resolve(easAndroid("staging", { MATCHSLOT_FIREBASE_ANDROID_STAGING: file(gs(EXPECTED.staging, STG, LIVE)) })))).toBe("clients");
    const broken = gs(EXPECTED.staging, STG); (broken.client as unknown[]).push({ client_info: {} });
    expect(code(() => resolve(easAndroid("staging", { MATCHSLOT_FIREBASE_ANDROID_STAGING: file(broken) })))).toBe("shape");
  });
  test("the privileged FCM service-account key is refused, without echoing it", () => {
    const sa = { type: "service_account", project_id: EXPECTED.staging, private_key: FAKE_PEM + "SECRETVALUE", client_email: "x@y" };
    let msg = "";
    try { resolve(easAndroid("staging", { MATCHSLOT_FIREBASE_ANDROID_STAGING: file(sa) })); } catch (e) { msg = (e as Error).message; expect((e as { code: string }).code).toBe("service-account"); }
    expect(msg).toMatch(/eas credentials/);
    expect(msg).not.toMatch(/SECRETVALUE|BEGIN PRIVATE KEY|x@y/);
  });
  test("no message ever contains file contents", () => {
    const msgs: string[] = [];
    for (const content of ["{ not json", gs("leaky-project-zz", "com.leaky.pkg"), gs(EXPECTED.staging, STG, LIVE)]) {
      try { resolve(easAndroid("staging", { MATCHSLOT_FIREBASE_ANDROID_STAGING: file(content) })); } catch (e) { msgs.push((e as Error).message); }
    }
    expect(msgs.join(" ")).not.toMatch(/AIza|abc|project_number/);
  });
});

describe("8–9. no fallback between environments", () => {
  test("8. a staging file given to a production build is refused", () => {
    // the staging file under the LIVE variable: wrong package
    expect(code(() => resolve(easAndroid("production", { MATCHSLOT_FIREBASE_ANDROID_LIVE: file(gs(EXPECTED.staging, STG)) })))).toBe("package");
    // only the staging variable present in a production build: refused, not borrowed
    expect(code(() => resolve(easAndroid("production", { MATCHSLOT_FIREBASE_ANDROID_STAGING: file(gs(EXPECTED.staging, STG)) })))).toBe("cross");
  });
  test("9. a production file given to a staging build is refused", () => {
    expect(code(() => resolve(easAndroid("staging", { MATCHSLOT_FIREBASE_ANDROID_STAGING: file(gs(EXPECTED.live, LIVE)) })))).toBe("package");
    expect(code(() => resolve(easAndroid("staging", { MATCHSLOT_FIREBASE_ANDROID_LIVE: file(gs(EXPECTED.live, LIVE)) })))).toBe("cross");
    // right package, but the live project: the project check catches a file made in the wrong Firebase project
    expect(code(() => resolve(easAndroid("staging", { MATCHSLOT_FIREBASE_ANDROID_STAGING: file(gs(EXPECTED.live, STG)) })))).toBe("project");
  });
  test("a staging profile with the live variant (or the reverse) is refused", () => {
    expect(code(() => resolve({ ...easAndroid("production"), APP_VARIANT: "staging" }))).toBe("variant");
    expect(code(() => resolve({ ...easAndroid("staging"), APP_VARIANT: undefined }))).toBe("variant");
  });
  test("no approved project ID recorded: release build refused", () => {
    const f = file(gs("anything-at-all", STG));
    expect(code(() => fb.resolveAndroidFirebase(easAndroid("staging", { MATCHSLOT_FIREBASE_ANDROID_STAGING: f }), { expected: { staging: null, live: null } }))).toBe("expected");
  });
});

describe("WS3 (7 Dec): the approved projects Paul created, as committed", () => {
  const real = () => fb.expectedProjects();
  test("the committed mapping is exactly matchslot-staging / matchslot-production", () => {
    expect(real()).toEqual({ staging: "matchslot-staging", live: "matchslot-production" });
  });
  const withCommitted = (env: Record<string, string | undefined>) => fb.resolveAndroidFirebase(env, { repoRoot: path.resolve(__dirname, "..", "..") });
  test("each app builds only with its own project's file and its own package", () => {
    expect(withCommitted(easAndroid("staging", { MATCHSLOT_FIREBASE_ANDROID_STAGING: file(gs("matchslot-staging", STG)) })).variant).toBe("staging");
    for (const p of ["production", "pilot"]) expect(withCommitted(easAndroid(p, { MATCHSLOT_FIREBASE_ANDROID_LIVE: file(gs("matchslot-production", LIVE)) })).variant).toBe("live");
  });
  test("staging cannot build with the production file (put in the staging variable), nor production with the staging file", () => {
    expect(code(() => withCommitted(easAndroid("staging", { MATCHSLOT_FIREBASE_ANDROID_STAGING: file(gs("matchslot-production", LIVE)) })))).toBe("package");
    expect(code(() => withCommitted(easAndroid("staging", { MATCHSLOT_FIREBASE_ANDROID_STAGING: file(gs("matchslot-production", STG)) })))).toBe("project");
    expect(code(() => withCommitted(easAndroid("production", { MATCHSLOT_FIREBASE_ANDROID_LIVE: file(gs("matchslot-staging", STG)) })))).toBe("package");
    expect(code(() => withCommitted(easAndroid("production", { MATCHSLOT_FIREBASE_ANDROID_LIVE: file(gs("matchslot-staging", LIVE)) })))).toBe("project");
  });
  test("the legacy CourtBook identifier is never accepted, under any project", () => {
    for (const proj of ["matchslot-production", "matchslot-staging"]) {
      expect(code(() => withCommitted(easAndroid("production", { MATCHSLOT_FIREBASE_ANDROID_LIVE: file(gs(proj, "app.courtbook.mobile")) })))).toBe("package");
    }
  });
  test("a renamed file proves nothing: the name 'google-services.json' with the wrong content is refused by its content", () => {
    const named = path.join(fs.mkdtempSync(path.join(dir, "named-")), "google-services.json");
    fs.writeFileSync(named, JSON.stringify(gs("someone-elses-project", LIVE)));
    expect(code(() => withCommitted(easAndroid("production", { MATCHSLOT_FIREBASE_ANDROID_LIVE: named })))).toBe("project");
    const key = path.join(path.dirname(named), "matchslot-staging-google-services.json");
    fs.writeFileSync(key, JSON.stringify({ type: "service_account", project_id: "matchslot-staging", private_key: FAKE_PEM + "not-real", client_email: "matchslot-push-staging@matchslot-staging.iam.gserviceaccount.com" }));
    expect(code(() => withCommitted(easAndroid("staging", { MATCHSLOT_FIREBASE_ANDROID_STAGING: key })))).toBe("service-account");
  });
  test("a file inside the repository is refused for a release build", () => {
    const repo = fs.mkdtempSync(path.join(dir, "repo-"));
    const inRepo = path.join(repo, "mobile", "google-services.json");
    fs.mkdirSync(path.dirname(inRepo)); fs.writeFileSync(inRepo, JSON.stringify(gs(EXPECTED.staging, STG)));
    expect(code(() => fb.resolveAndroidFirebase(easAndroid("staging", { MATCHSLOT_FIREBASE_ANDROID_STAGING: inRepo }), { expected: EXPECTED, repoRoot: repo }))).toBe("in-repo");
  });
});

describe("10–12. local runs, iOS, unauthorized profiles", () => {
  test("10. local (tests, prebuild, Expo Go): no variable → no Firebase, no error", () => {
    expect(resolve({})).toEqual({ googleServicesFile: undefined, variant: "live", reason: "local-none" });
    expect(resolve({ APP_VARIANT: "staging" })).toEqual({ googleServicesFile: undefined, variant: "staging", reason: "local-none" });
  });
  test("11. iOS build: never uses the file, even if the environment holds it", () => {
    const env = { EAS_BUILD: "true", EAS_BUILD_PLATFORM: "ios", EAS_BUILD_PROFILE: "staging", APP_VARIANT: "staging" };
    expect(resolve(env).googleServicesFile).toBeUndefined();
    expect(resolve({ ...env, MATCHSLOT_FIREBASE_ANDROID_STAGING: file("{ broken") }).googleServicesFile).toBeUndefined();
  });
  test("12. unauthorized profiles: unknown profile refused; development/preview must not carry push config", () => {
    expect(code(() => resolve(easAndroid("adhoc-release")))).toBe("profile");
    expect(resolve(easAndroid("development"))).toMatchObject({ googleServicesFile: undefined, reason: "no-push-profile" });
    expect(code(() => resolve(easAndroid("preview", { MATCHSLOT_FIREBASE_ANDROID_LIVE: file(gs(EXPECTED.live, LIVE)) })))).toBe("profile");
  });
});

describe("app.config.ts wiring", () => {
  const saved = { ...process.env };
  // #406 (10 Dec), ported: each test starts without the caller's build selection (the build workflow exports
  // APP_VARIANT=staging before the unit tests); afterEach restores the caller's environment.
  const SELECTS_BUILD = /^(APP_VARIANT$|EAS_BUILD|MATCHSLOT_FIREBASE_)/;
  const neutral = Object.fromEntries(Object.entries(saved).filter(([k]) => !SELECTS_BUILD.test(k))) as NodeJS.ProcessEnv;
  beforeEach(() => { process.env = { ...neutral }; jest.resetModules(); });
  afterEach(() => { process.env = { ...saved }; jest.resetModules(); });
  const load = () => {
    // a distributed build has none of this release's forbidden switches (jest.setup-env.js sets one for the unit tests)
    for (const k of require("../config/buildGuard").forbiddenFromRequirements()) delete process.env[k];
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("../app.config");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const base = require("../app.json").expo;
    return (mod.default ?? mod)({ config: base });
  };
  test("no variable: android.googleServicesFile is absent (both apps), iOS untouched", () => {
    for (const k of Object.keys(process.env)) if (k.startsWith("MATCHSLOT_FIREBASE") || k.startsWith("EAS_BUILD")) delete process.env[k];
    delete process.env.APP_VARIANT;
    const live = load();
    expect(live.android.googleServicesFile).toBeUndefined();
    process.env.APP_VARIANT = "staging";
    const stg = load();
    expect(stg.android.googleServicesFile).toBeUndefined();
    expect(stg.android.package).toBe(STG);
    expect(stg.ios.googleServicesFile).toBeUndefined();
  });
  test("staging with its file (local): the generated config points at it", () => {
    const f = file(gs("matchslot-staging", STG));   // local runs check the committed project too
    process.env.APP_VARIANT = "staging"; process.env.MATCHSLOT_FIREBASE_ANDROID_STAGING = f;
    expect(load().android.googleServicesFile).toBe(f);
  });
  test("an EAS Android release build without its file fails the configuration (the build cannot start)", () => {
    Object.assign(process.env, easAndroid("pilot"));
    delete process.env.MATCHSLOT_FIREBASE_ANDROID_LIVE;
    // The missing-file guard itself (WS2, 10 Dec): the committed live project is approved, so the only correct refusal
    // is "not set". The earlier alternation also accepted the approved-project guard and the unreadable-path guard.
    expect(() => load()).toThrow(/MATCHSLOT_FIREBASE_ANDROID_LIVE is not set: no Android push configuration for app\.matchslot\.mobile\./);
  });
  test("the live app's release profile with APP_VARIANT=staging fails the configuration (variant guard)", () => {
    Object.assign(process.env, easAndroid("pilot"), { APP_VARIANT: "staging" });
    // since the build guard (config/buildGuard.js) it is the first to stop this, before Firebase is consulted; the
    // Firebase resolver's own variant guard is proven directly (firebaseEnvMatrix.test.ts)
    expect(() => load()).toThrow(/MatchSlot build refused: profile pilot must build the live app, but APP_VARIANT makes the staging app\./);
  });
});
