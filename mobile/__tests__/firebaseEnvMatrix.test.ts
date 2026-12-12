/**
 * WS2 (10 Dec, after build runs #19/#20): every combination of build profile, APP_VARIANT, platform and Firebase file
 * state, through the real resolver. Property: a release build either gets exactly its own app's approved file, or it
 * stops. No combination falls through to "no Firebase" on an Android release profile, and none accepts another app's
 * file. Expected outcomes are written from the release rules, not read back from the implementation.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const fb = require("../config/firebase");

const STG = "app.matchslot.mobile.staging";
const LIVE = "app.matchslot.mobile";
const EXPECTED = { staging: "matchslot-stg-test1", live: "matchslot-live-test1" };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fbm-"));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
let n = 0;
const write = (o: unknown) => { const p = path.join(dir, `m${++n}.json`); fs.writeFileSync(p, JSON.stringify(o)); return p; };
const gs = (project: string, pkg: string) => ({ project_info: { project_id: project, project_number: "1" },
  client: [{ client_info: { mobilesdk_app_id: "1:1:android:x", android_client_info: { package_name: pkg } } }] });

const FILES = {
  stagingGood: write(gs(EXPECTED.staging, STG)),
  liveGood: write(gs(EXPECTED.live, LIVE)),
  stagingWrongProject: write(gs("someone-elses-proj", STG)),
  liveWrongProject: write(gs("someone-elses-proj", LIVE)),
};
type FileState = "none" | "own" | "ownWrongProject" | "otherAppsFileInOwnVar" | "otherVarOnly" | "unreadable";
const STATES: FileState[] = ["none", "own", "ownWrongProject", "otherAppsFileInOwnVar", "otherVarOnly", "unreadable"];
const PROFILES = ["staging", "production", "pilot", "development", "preview", "nightly", undefined] as const;
const VARIANT_VALUES = ["staging", undefined, "live", "STAGING"] as const;   // only the exact "staging" selects staging
const PLATFORMS = ["android", "ios"] as const;

const OWNER: Record<string, "staging" | "live"> = { staging: "staging", production: "live", pilot: "live" };
const VAR = { staging: "MATCHSLOT_FIREBASE_ANDROID_STAGING", live: "MATCHSLOT_FIREBASE_ANDROID_LIVE" } as const;

function envFor(profile: string | undefined, variantValue: string | undefined, platform: string, state: FileState) {
  const variant: "staging" | "live" = variantValue === "staging" ? "staging" : "live";
  const other = variant === "staging" ? "live" : "staging";
  const env: Record<string, string> = { EAS_BUILD: "true", EAS_BUILD_PLATFORM: platform };
  if (profile) env.EAS_BUILD_PROFILE = profile;
  if (variantValue !== undefined) env.APP_VARIANT = variantValue;
  const good = variant === "staging" ? FILES.stagingGood : FILES.liveGood;
  const wrong = variant === "staging" ? FILES.stagingWrongProject : FILES.liveWrongProject;
  const othersGood = variant === "staging" ? FILES.liveGood : FILES.stagingGood;
  if (state === "own") env[VAR[variant]] = good;
  if (state === "ownWrongProject") env[VAR[variant]] = wrong;
  if (state === "otherAppsFileInOwnVar") env[VAR[variant]] = othersGood;
  if (state === "otherVarOnly") env[VAR[other]] = othersGood;
  if (state === "unreadable") env[VAR[variant]] = path.join(dir, "absent.json");
  return { env, variant };
}

// The release rules, stated independently of the implementation.
function expected(profile: string | undefined, variant: "staging" | "live", platform: string, state: FileState):
  { ok: true; file: boolean } | { ok: false; code: string } {
  const ownVarSet = ["own", "ownWrongProject", "otherAppsFileInOwnVar", "unreadable"].includes(state);
  if (profile) {
    if (profile === "development" || profile === "preview") return ownVarSet ? { ok: false, code: "profile" } : { ok: true, file: false };
    if (!OWNER[profile]) return { ok: false, code: "profile" };
    if (OWNER[profile] !== variant) return { ok: false, code: "variant" };
  }
  if (platform === "ios") return { ok: true, file: false };
  // Android in EAS (with or without a profile): its own approved file, or stop.
  if (state === "none") return { ok: false, code: "missing" };
  if (state === "otherVarOnly") return { ok: false, code: "cross" };
  if (state === "unreadable") return { ok: false, code: "missing" };
  if (state === "otherAppsFileInOwnVar") return { ok: false, code: "package" };
  if (state === "ownWrongProject") return { ok: false, code: "project" };
  return { ok: true, file: true };
}

const cases: [string, string | undefined, string | undefined, string, FileState][] = [];
for (const profile of PROFILES) for (const v of VARIANT_VALUES) for (const platform of PLATFORMS) for (const state of STATES) {
  cases.push([`${profile ?? "(no profile)"} / APP_VARIANT=${v ?? "(unset)"} / ${platform} / ${state}`, profile, v, platform, state]);
}

test("the matrix is complete", () => expect(cases).toHaveLength(PROFILES.length * VARIANT_VALUES.length * PLATFORMS.length * STATES.length));

test.each(cases)("%s", (_name, profile, v, platform, state) => {
  const { env, variant } = envFor(profile, v, platform, state);
  const want = expected(profile, variant, platform, state);
  let got: { ok: true; file: string | undefined } | { ok: false; code: string };
  try {
    const r = fb.resolveAndroidFirebase(env, { expected: EXPECTED, repoRoot: path.join(dir, "repo") });
    got = { ok: true, file: r.googleServicesFile };
  } catch (e) {
    if (!(e instanceof fb.FirebaseConfigError)) throw e;
    got = { ok: false, code: (e as { code: string }).code };
  }
  if (want.ok) {
    expect(got.ok).toBe(true);
    if (got.ok) expect(got.file).toBe(want.file ? env[VAR[variant]] : undefined);
  } else {
    expect(got).toEqual({ ok: false, code: want.code });
  }
});

test("no Android release build is ever left without its own approved file", () => {
  for (const [, profile, v, platform, state] of cases) {
    if (platform !== "android" || !profile || !OWNER[profile]) continue;
    const { env, variant } = envFor(profile, v, platform, state);
    let file: string | undefined;
    try { file = fb.resolveAndroidFirebase(env, { expected: EXPECTED, repoRoot: path.join(dir, "repo") }).googleServicesFile; }
    catch { continue; }
    expect(OWNER[profile]).toBe(variant);
    expect(file).toBe(variant === "staging" ? FILES.stagingGood : FILES.liveGood);
  }
});
