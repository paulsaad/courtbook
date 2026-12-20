/**
 * F1 (Aux 19 Dec; Paul's GO 20 Dec): the website API an installed app calls follows the environment of the database it
 * is connected to (checkConnection), not the bundle ID. The closed-test binary is the live bundle on the closedtest
 * channel using the STAGING database, so its photos, Apple deletion, Apple token capture, Activity links and staff
 * invitation links must go to https://staging.matchslot.app; https://matchslot.app serves only the legal pages during the
 * closed test. Staging and production are unchanged. Public legal URLs stay https://matchslot.app.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { serverVariantFor } from "../lib/appIdentity";
import { API_ORIGIN } from "../lib/apiOrigins";
import { BUNDLE_ID, PROJECT_REF } from "../lib/variant";

jest.mock("expo-application", () => ({ applicationId: null }));
jest.mock("expo-updates", () => ({ channel: null }));

const root = join(__dirname, "..");
const STAGING_URL = `https://${PROJECT_REF.staging}.supabase.co`;
const LIVE_URL = `https://${PROJECT_REF.production}.supabase.co`;

describe("serverVariantFor: the connected database's environment decides", () => {
  it("closed test (live bundle, closedtest channel, staging database) → staging", () => {
    expect(serverVariantFor(BUNDLE_ID.production, STAGING_URL, "closedtest")).toBe("staging");
    expect(serverVariantFor(BUNDLE_ID.production, `${STAGING_URL}/`, "closedtest")).toBe("staging");
  });
  it("staging and production are unchanged", () => {
    expect(serverVariantFor(BUNDLE_ID.staging, STAGING_URL, "staging")).toBe("staging");
    expect(serverVariantFor(BUNDLE_ID.production, LIVE_URL, "production")).toBe("production");
    expect(serverVariantFor(BUNDLE_ID.production, LIVE_URL, "pilot")).toBe("production");
  });
  it("any blocked combination → null (no API client, so no token leaves the phone)", () => {
    expect(serverVariantFor(BUNDLE_ID.production, LIVE_URL, "closedtest")).toBeNull();      // closed test never on live
    expect(serverVariantFor(BUNDLE_ID.production, STAGING_URL, "production")).toBeNull();   // live app on staging
    expect(serverVariantFor(BUNDLE_ID.staging, LIVE_URL, "staging")).toBeNull();            // staging app on live
    expect(serverVariantFor("com.example.other", STAGING_URL, "closedtest")).toBeNull();
    expect(serverVariantFor(BUNDLE_ID.production, "not a url", "closedtest")).toBeNull();
    expect(serverVariantFor(null, STAGING_URL, "closedtest")).toBeNull();
  });
});

/**
 * The real build configuration: for each distributed profile, the bundle ID comes from app.config.ts as EAS resolves it
 * (with the EAS environment's APP_VARIANT), the channel from eas.json, and the database from the build workflow's own
 * mapping (.github/scripts/eas-app-env.sh, which refuses any other database). Then the real API modules are loaded.
 */
const eas = JSON.parse(readFileSync(join(root, "eas.json"), "utf8"));
const envScript = readFileSync(join(root, "..", ".github/scripts/eas-app-env.sh"), "utf8");
const ref = (name: string) => new RegExp(`^${name}=([a-z0-9]{20})$`, "m").exec(envScript)![1];
const wantRef = (app: string) => ref(new RegExp(`^\\s*${app}\\)[^\\n]*WANT=\\$(\\w+)`, "m").exec(envScript)![1]);
const BUILDS = [
  // [app in the build workflow, eas.json profile, EAS environment's APP_VARIANT, expected website origin,
  //  expected crash-report environment (F4: closed-test reports never filed as production)]
  ["staging", "staging", "staging", "https://staging.matchslot.app", "staging"],
  ["closedtest", "closedtest", "staging", "https://staging.matchslot.app", "closedtest"],
  ["pilot", "production", "", "https://matchslot.app", "production"],
  ["live", "preview", "", "https://matchslot.app", "production"],
] as const;

const resolveConfig = (profile: string, appVariant: string) => {
  const saved = { ...process.env };
  try {
    Object.assign(process.env, { EAS_BUILD: "", EAS_BUILD_PROFILE: profile, APP_VARIANT: appVariant });
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require("../app.config").default)({ config: require("../app.json").expo });
  } finally { process.env = saved; }
};

describe.each(BUILDS)("the %s build (profile %s) as configured in the repository", (app, profile, appVariant, origin, crashEnv) => {
  const cfg = resolveConfig(profile, appVariant);
  const appId: string = cfg.android.package;
  const channel: string = eas.build[profile].channel;
  const db = `https://${wantRef(app)}.supabase.co`;
  const saved = { ...process.env };
  const loadAs = () => {
    jest.resetModules();
    jest.doMock("expo-application", () => ({ applicationId: appId }));
    jest.doMock("expo-updates", () => ({ channel }));
    jest.doMock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), auth: { getSession: jest.fn() } } }));
    process.env.EXPO_PUBLIC_SUPABASE_URL = db;
  };
  afterEach(() => { process.env = { ...saved }; });

  it(`config: bundle, channel and database resolve to ${origin}`, () => {
    expect(cfg.ios.bundleIdentifier).toBe(appId);
    expect(API_ORIGIN[serverVariantFor(appId, db, channel)!]).toBe(origin);
  });
  it("profile photos (upload, removal), Apple token capture, Apple deletion and staff invitation links use that origin", () => {
    loadAs();
    /* eslint-disable @typescript-eslint/no-require-imports */
    const id = require("../lib/appIdentity") as typeof import("../lib/appIdentity");
    const photo = require("../lib/playerPhoto") as typeof import("../lib/playerPhoto");
    const capture = require("../lib/appleTokenCapture") as typeof import("../lib/appleTokenCapture");
    const team = require("../lib/desk/team") as typeof import("../lib/desk/team");
    const deletion = require("../lib/appleDeletionNative") as typeof import("../lib/appleDeletionNative");
    const legal = require("../lib/legal") as typeof import("../lib/legal");
    /* eslint-enable @typescript-eslint/no-require-imports */
    expect(API_ORIGIN[id.serverVariant!]).toBe(origin);
    expect(photo.liveUploadDeps().server).toBe(origin);
    expect(photo.liveRemoveDeps().server).toBe(origin);
    expect(capture.liveCaptureDeps().server).toBe(origin);
    expect(team.inviteLink("a".repeat(64))).toBe(`${origin}/club-invite#${"a".repeat(64)}`);
    expect(deletion.DELETION_SERVER[id.serverVariant!]).toBe(origin);
    expect(legal.WEBSITE_URL).toBe("https://matchslot.app");   // public legal pages: never the API origin
  });
  it(`crash reports (when a DSN is present) are filed under environment "${crashEnv}"`, () => {
    loadAs();
    const init = jest.fn();
    jest.doMock("@sentry/react-native", () => ({ init, wrap: (c: unknown) => c }));
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const crash = require("../lib/crash") as typeof import("../lib/crash");
    expect(crash.startCrashReporting("https://key@o1.ingest.sentry.io/2")).toBe(true);
    expect(init.mock.calls[0][0].environment).toBe(crashEnv);
  });
});

describe("every API client takes its origin from serverVariant, none from the bundle ID", () => {
  it.each([
    ["lib/playerPhoto.ts", /PHOTO_SERVER\[serverVariant\]/],
    ["lib/appleDeletionNative.ts", /DELETION_SERVER\[serverVariant\]/],
    ["lib/appleTokenCapture.ts", /DELETION_SERVER\[serverVariant\]/],
    ["app/activity.tsx", /API_ORIGIN\[serverVariant\]/],
    ["lib/desk/team.ts", /variant = serverVariant/],
  ])("%s", (file, uses) => {
    const src = readFileSync(join(root, file), "utf8");
    expect(src).toMatch(uses);
    expect(src).not.toMatch(/(PHOTO_SERVER|DELETION_SERVER|API_ORIGIN)\[installedVariant\]/);
  });
});

describe("a blocked connection sends nothing", () => {
  it("closed-test bundle with the live database: no photo server, the upload stops before any request", async () => {
    jest.resetModules();
    jest.doMock("expo-application", () => ({ applicationId: BUNDLE_ID.production }));
    jest.doMock("expo-updates", () => ({ channel: "closedtest" }));
    jest.doMock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), auth: { getSession: jest.fn() } } }));
    const saved = process.env.EXPO_PUBLIC_SUPABASE_URL;
    process.env.EXPO_PUBLIC_SUPABASE_URL = LIVE_URL;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const photo = require("../lib/playerPhoto") as typeof import("../lib/playerPhoto");
      expect(photo.liveUploadDeps().server).toBeNull();
      const send = jest.fn();
      const r = await photo.uploadPhoto({ uri: "file:///x.jpg", type: "image/jpeg", size: 10, temp: [] } as never,
        { online: () => true, session: async () => ({ userId: "A", token: "t" }), server: photo.liveUploadDeps().server, send }, "A");
      expect(r.ok).toBe(false);
      expect(send).not.toHaveBeenCalled();
    } finally { process.env.EXPO_PUBLIC_SUPABASE_URL = saved; }
  });
});
