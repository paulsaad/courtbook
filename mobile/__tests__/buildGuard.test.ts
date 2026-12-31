import { realStage } from "./fixtures/releaseStage";
import { checkBuildEnv, forbiddenFromRequirements } from "../config/buildGuard";

const S = "https://pwznauyioqykdwodwpvx.supabase.co";
const L = "https://lgujfbwunokobjxlvpuf.supabase.co";
const staging = { EAS_BUILD: "true", EAS_BUILD_PROFILE: "staging", APP_VARIANT: "staging", EXPO_PUBLIC_SUPABASE_URL: S };
const pilot = { EAS_BUILD: "true", EAS_BUILD_PROFILE: "pilot", EXPO_PUBLIC_SUPABASE_URL: L };

describe("build guard (G4 in code)", () => {
  it("0.9.0 forbids in-app payment, payment page hosts, the emulator-test and local payment switches; push (17 Dec) and photos (18 Dec) are approved instead", () => {
    expect(forbiddenFromRequirements()).toEqual([
      "EXPO_PUBLIC_FEE_PAYMENTS", "EXPO_PUBLIC_PAYMENT_PAGE_HOSTS", "EXPO_PUBLIC_E2E", "EXPO_PUBLIC_PAYMENT_DEV_SERVER",
    ]);
  });
  it("allows a correct staging build and a correct live build", () => {
    expect(checkBuildEnv(staging)).toBeNull();
    expect(checkBuildEnv(pilot)).toBeNull();
    expect(checkBuildEnv({ ...pilot, EAS_BUILD_PROFILE: "production" })).toBeNull();
  });
  it.each(["EXPO_PUBLIC_FEE_PAYMENTS", "EXPO_PUBLIC_PAYMENT_PAGE_HOSTS", "EXPO_PUBLIC_E2E", "EXPO_PUBLIC_PAYMENT_DEV_SERVER"])(
    "refuses a staging build with %s set, naming it but never its value", (k) => {
      expect(() => checkBuildEnv({ ...staging, [k]: "1-secret-value" })).toThrow(new RegExp(`${k} set`));
      expect(() => checkBuildEnv({ ...staging, [k]: "1-secret-value" })).not.toThrow(/secret-value/);
    });
  it("17 Dec: push (approved for staging) never reveals a wrong value either", () => {
    expect(() => checkBuildEnv({ ...staging, EXPO_PUBLIC_PUSH: "1-secret-value" })).toThrow(/EXPO_PUBLIC_PUSH/);
  });
  it("an empty value is not set", () => { expect(checkBuildEnv({ ...staging, EXPO_PUBLIC_PUSH: "" })).toBeNull(); });
  it("refuses the staging profile building the live app, and pilot building the staging app", () => {
    expect(() => checkBuildEnv({ ...staging, APP_VARIANT: undefined })).toThrow(/must build the staging app/);
    expect(() => checkBuildEnv({ ...pilot, APP_VARIANT: "staging" })).toThrow(/must build the live app/);
  });
  it("refuses the other app's database, a missing address and a non-Supabase address", () => {
    expect(() => checkBuildEnv({ ...staging, EXPO_PUBLIC_SUPABASE_URL: L })).toThrow(/another project's/);
    expect(() => checkBuildEnv({ ...pilot, EXPO_PUBLIC_SUPABASE_URL: S })).toThrow(/another project's/);
    expect(() => checkBuildEnv({ ...staging, EXPO_PUBLIC_SUPABASE_URL: undefined })).toThrow(/missing/);
    expect(() => checkBuildEnv({ ...staging, EXPO_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" })).toThrow(/missing or not/);
  });
  it("does nothing outside EAS builds and for the development-only profile", () => {
    expect(checkBuildEnv({ ...staging, EAS_BUILD: undefined, EXPO_PUBLIC_PUSH: "1" })).toBeNull();
    expect(checkBuildEnv({ ...staging, EAS_BUILD_PROFILE: "development", EXPO_PUBLIC_E2E: "1" })).toBeNull();
  });
  it("review 10 Dec: preview (the live app's test-phone profile) is distributed, so guarded", () => {
    const preview = { ...pilot, EAS_BUILD_PROFILE: "preview" };
    expect(checkBuildEnv(preview)).toBeNull();
    // 29 Dec (Paul: push on at launch): push is approved for staging and the live app, so a preview (live app) build may
    // carry the switch; the scope itself is still enforced (closedtest scope tests below, fixture scopes in WS3)
    expect(checkBuildEnv({ ...preview, EXPO_PUBLIC_PUSH: "1" })).toBeNull();
    expect(() => checkBuildEnv({ ...preview, EXPO_PUBLIC_SUPABASE_URL: S })).toThrow(/another project's/);
  });
  it("refuses a requirements file without a valid list", () => {
    const fs = require("node:fs"); const os = require("node:os"); const path = require("node:path");
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bg-")), "r.json");
    fs.writeFileSync(f, JSON.stringify({ forbiddenBuildEnv: ["lower-case"] }));
    expect(() => forbiddenFromRequirements(f)).toThrow(/no valid/);
  });
});

// WS3 (10 Dec): the rest of the distributed-build list, each with a build that must be refused.
import { checkResolvedConfig, closedTestPushGateOk, approvedFromRequirements, approvedAppsFromRequirements, paymentHostsProblem, profileProblem, IDS, DISTRIBUTED, DEVELOPMENT_ONLY } from "../config/buildGuard";
// a release whose database changes are numbered (final review item 2); the real requirements are tested below
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { withReview, writeStage, tmpRoot, hardeningSql, INTERNAL } = require("./fixtures/numberedStage.cjs");
const NUM = { backend: { minMigration: "0135", stage: withReview({ name: "s8", numbered: true, finalHardening: "club_roles", drafts: ["supabase/migrations/0136_club_roles.sql"] }) } };
import { normaliseHosts, isAllowedPaymentPage } from "../lib/paymentPage";
// WS2 (17 Dec): tests that give an approval name every app, so they check only what they are about
const ALL = { approvedApps: { push: ["staging", "live"], payments: ["staging", "live"], photos: ["staging", "live"] } };
describe("build guard WS3: E2E bundle, unapproved features, payment hosts, identifiers, version, runtime", () => {
  const none = {};
  it("the emulator-test bundle (E2E_BUILD) is never a distributed build", () => {
    expect(() => checkBuildEnv({ ...staging, E2E_BUILD: "1" }, [], none)).toThrow(/E2E_BUILD set/);
    expect(checkBuildEnv({ ...staging, EAS_BUILD_PROFILE: "development", E2E_BUILD: "1" }, [], none)).toBeNull();   // local test builds unaffected
  });
  it("push or payments switched on without approval are refused even if removed from the forbidden list", () => {
    expect(() => checkBuildEnv({ ...staging, EXPO_PUBLIC_PUSH: "1" }, [], none)).toThrow(/does not approve push/);
    expect(() => checkBuildEnv({ ...staging, EXPO_PUBLIC_FEE_PAYMENTS: "1", EXPO_PUBLIC_PAYMENT_PAGE_HOSTS: "pay.example.com" }, [], none)).toThrow(/does not approve payments/);
    expect(checkBuildEnv({ ...staging, EXPO_PUBLIC_PUSH: "1" }, [], { push: true }, ALL)).toBeNull();
  });
  it("0.9.0 approves push (17 Dec) and photos (18 Dec)", () => {
    expect(approvedFromRequirements()).toEqual({ push: true, photos: true });
    expect(checkBuildEnv({ ...staging, EXPO_PUBLIC_PUSH: "1" })).toBeNull();
    expect(() => checkBuildEnv({ ...staging, EXPO_PUBLIC_PUSH: "true" })).toThrow(/reads only "1"/);
    expect(() => checkBuildEnv({ ...staging, EXPO_PUBLIC_FEE_PAYMENTS: "1" })).toThrow(/forbids/);
  });
  it("approved payments: hosts checked by the app's own rule (lib/paymentPage normaliseHosts), not a second validator", () => {
    const pay = { ...staging, EXPO_PUBLIC_FEE_PAYMENTS: "1" };
    const ok = { payments: true };
    const rule = { normaliseHosts };
    expect(() => checkBuildEnv(pay, [], ok, { ...rule, ...ALL })).toThrow(/PAYMENT_PAGE_HOSTS is missing/);
    const bads = ["localhost", "http://pay.example.com", "https://pay.example.com/", "10.0.0.1", "*.example.com", "pay", "pay.example.com:8443",
      "pay.example.com.", "pay.exämple.com", "pay%2eexample.com", "pay.example.com/path", "user@pay.example.com"];
    for (const bad of bads) {
      expect(() => checkBuildEnv({ ...pay, EXPO_PUBLIC_PAYMENT_PAGE_HOSTS: bad }, [], ok, { ...rule, ...ALL })).toThrow(/PAYMENT_PAGE_HOSTS/);
      // agreement with the runtime: an entry the guard refuses never opens a page in the app either
      expect(isAllowedPaymentPage(`https://pay.example.com/x`, normaliseHosts(bad))).toBe(false);
    }
    expect(() => checkBuildEnv({ ...pay, EXPO_PUBLIC_PAYMENT_PAGE_HOSTS: "pay.example.com, localhost" }, [], ok, { ...rule, ...ALL })).toThrow(/does not accept \(localhost\)/);
    expect(checkBuildEnv({ ...pay, EXPO_PUBLIC_PAYMENT_PAGE_HOSTS: "pay.example.com, checkout.example.org" }, [], ok, { ...rule, ...ALL })).toBeNull();
    // every entry the guard accepts is one the runtime opens
    for (const h of ["pay.example.com", "checkout.example.org"]) expect(isAllowedPaymentPage(`https://${h}/start`, normaliseHosts("pay.example.com, checkout.example.org"))).toBe(true);
    // the guard loads the app's own rule itself (as in a real EAS build); without it, it refuses (never a fallback validator)
    expect(checkBuildEnv({ ...pay, EXPO_PUBLIC_PAYMENT_PAGE_HOSTS: "pay.example.com" }, [], ok, ALL)).toBeNull();
    expect(() => checkBuildEnv({ ...pay, EXPO_PUBLIC_PAYMENT_PAGE_HOSTS: "https://pay.example.com" }, [], ok, ALL)).toThrow(/does not accept/);
    expect(() => checkBuildEnv({ ...pay, EXPO_PUBLIC_PAYMENT_PAGE_HOSTS: "pay.example.com" }, [], ok, { normaliseHosts: null, ...ALL })).toThrow(/cannot be checked/);
    expect(paymentHostsProblem("pay.example.com", normaliseHosts)).toBeNull();
  });
  it("the guard has no host regex of its own", () => {
    const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "config", "buildGuard.js"), "utf8");
    expect(src).not.toMatch(/const HOST\b/);
  });
  it("a malformed approvedFeatures is refused", () => {
    const fs = require("node:fs"); const os = require("node:os"); const path = require("node:path");
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bg-")), "r.json");
    fs.writeFileSync(f, JSON.stringify({ forbiddenBuildEnv: [], approvedFeatures: { push: "yes" } }));
    expect(() => approvedFromRequirements(f)).toThrow(/approvedFeatures/);
  });
  const good = (app: "staging" | "live") => ({ version: "0.8.0", runtimeVersion: { policy: "appVersion" }, ios: { bundleIdentifier: IDS[app] }, android: { package: IDS[app] } });
  it("resolved configuration: identifiers, version and runtime of the right app", () => {
    expect(checkResolvedConfig(good("staging"), staging, "0.8.0", NUM)).toBeNull();
    expect(checkResolvedConfig(good("live"), pilot, "0.8.0", NUM)).toBeNull();
    expect(() => checkResolvedConfig(good("live"), staging, "0.8.0", NUM)).toThrow(/iOS bundle app\.matchslot\.mobile\.staging/);
    expect(() => checkResolvedConfig({ ...good("staging"), android: { package: "app.courtbook.mobile.staging" } }, staging, "0.8.0", NUM)).toThrow(/Android package/);
    expect(() => checkResolvedConfig({ ...good("staging"), version: "0.7.0" }, staging, "0.8.0", NUM)).toThrow(/this release is 0\.8\.0/);
    expect(() => checkResolvedConfig({ ...good("staging"), runtimeVersion: "0.8.0" }, staging, "0.8.0", NUM)).toThrow(/runtimeVersion policy/);
    expect(() => checkResolvedConfig({ ...good("staging"), runtimeVersion: { policy: "fingerprint" } }, staging, "0.8.0", NUM)).toThrow(/runtimeVersion policy/);
    expect(checkResolvedConfig({}, { ...staging, EAS_BUILD: undefined }, "0.8.0", NUM)).toBeNull();   // local
  });
});

// Review 10 Dec: unknown profiles fail closed; a profile's eas.json entry must agree with what it is.
describe("build guard: profiles", () => {
  const eas = require("../eas.json");
  const clone = () => JSON.parse(JSON.stringify(eas));
  it("the real eas.json agrees with every known profile, and has no profile the guard does not know", () => {
    for (const p of [...Object.keys(DISTRIBUTED), ...Object.keys(DEVELOPMENT_ONLY)]) expect(profileProblem(p, eas)).toBeNull();
    expect(Object.keys(eas.build).sort()).toEqual([...Object.keys(DISTRIBUTED), ...Object.keys(DEVELOPMENT_ONLY)].sort());
    expect(Object.keys(DEVELOPMENT_ONLY)).toEqual(["development"]);
  });
  it("an unknown profile is refused (negative control), as is a build with no profile", () => {
    const e = clone(); e.build.beta = { ...e.build.staging };
    expect(() => checkBuildEnv({ ...staging, EAS_BUILD_PROFILE: "beta" }, [], {}, { eas: e })).toThrow(/"beta" is not a known profile/);
    expect(() => checkBuildEnv({ ...staging, EAS_BUILD_PROFILE: "" })).toThrow(/without EAS_BUILD_PROFILE/);
    expect(() => checkBuildEnv({ ...staging, EAS_BUILD_PROFILE: "Staging" })).toThrow(/not a known profile/);
  });
  it("conflicting distribution, channel, environment or client in eas.json are refused (negative controls)", () => {
    const cases: [string, (e: any) => void, RegExp, object][] = [
      ["staging", (e) => { e.build.staging.distribution = "store"; }, /distribution store\/store, must be internal/, staging],
      ["staging", (e) => { e.build.staging.ios = { distribution: "store" }; }, /distribution store\/internal/, staging],
      ["pilot", (e) => { e.build.pilot.distribution = "internal"; }, /must be store/, pilot],
      ["pilot", (e) => { delete e.build.pilot.distribution; e.build.pilot.android = { distribution: "internal" }; }, /store\/internal/, pilot],
      ["staging", (e) => { e.build.staging.channel = "production"; }, /channel production, must be staging/, staging],
      ["pilot", (e) => { e.build.pilot.channel = "staging"; }, /must be pilot/, pilot],
      ["staging", (e) => { e.build.staging.environment = "production"; }, /EAS environment production/, staging],
      ["staging", (e) => { e.build.staging.developmentClient = true; }, /development client/, staging],
      ["development", (e) => { e.build.development.developmentClient = false; }, /must be a development client/, { ...staging, EAS_BUILD_PROFILE: "development" }],
      ["staging", (e) => { e.build.staging.extends = "preview"; }, /extends/, staging],
      ["staging", (e) => { delete e.build.staging; }, /not in eas\.json/, staging],
    ];
    for (const [, mutate, re, env] of cases) { const e = clone(); mutate(e); expect(() => checkBuildEnv(env, [], {}, { eas: e })).toThrow(re); }
  });
  it("profile, app and identifiers cannot contradict: a store profile only ever builds the live app", () => {
    for (const [p, v] of Object.entries(DISTRIBUTED)) if (v.distribution === "store") expect(v.app).toBe("live");
    expect(() => checkBuildEnv({ ...pilot, APP_VARIANT: "staging", EXPO_PUBLIC_SUPABASE_URL: S })).toThrow(/must build the live app/);
    expect(() => checkResolvedConfig({ version: "0.8.0", runtimeVersion: { policy: "appVersion" }, ios: { bundleIdentifier: IDS.staging }, android: { package: IDS.staging } }, pilot, "0.8.0", NUM)).toThrow(/iOS bundle/);
  });
});

// The real app.config.ts, as EAS evaluates it: a correct staging build resolves; each wrong one stops.
describe("app.config.ts with the guard (distributed EAS builds)", () => {
  const saved = { ...process.env };
  const neutral = Object.fromEntries(Object.entries(saved).filter(([k]) => !/^(APP_VARIANT$|EAS_BUILD|MATCHSLOT_FIREBASE_|EXPO_PUBLIC_|E2E_BUILD$)/.test(k))) as NodeJS.ProcessEnv;
  beforeEach(() => { process.env = { ...neutral }; jest.resetModules(); });
  afterAll(() => { process.env = saved; });
  const load = () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("../app.config");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const base = require("../app.json").expo;
    return (mod.default ?? mod)({ config: base });
  };
  const ios = { EAS_BUILD: "true", EAS_BUILD_PLATFORM: "ios", EAS_BUILD_PROFILE: "staging", APP_VARIANT: "staging", EXPO_PUBLIC_SUPABASE_URL: S };
  it("final review item 2: through app.config itself, by the tree's stage: drafts refuse the build, the reviewed numbering resolves to the staging app", () => {
    // 15 Dec (#487): the real tree is judged by its own release stage (a mixed tree throws in realStage)
    Object.assign(process.env, ios);
    if (realStage().state === "drafts") { expect(() => load()).toThrow(/not numbered yet/); return; }
    const c = load();   // no mock: the real backend-stage check, against the real migrations folder
    expect([c.ios.bundleIdentifier, c.android.package, c.version]).toEqual([IDS.staging, IDS.staging, require("../release/requirements.json").version]);
  });
  it("a correct iOS staging build resolves to the staging app (database changes taken as numbered)", () => {
    Object.assign(process.env, ios);
    jest.doMock("../config/backendStage", () => ({ checkBackendStage: () => ({}), BackendStageError: class extends Error {}, repoMigrations: () => null }));
    const c = load();
    jest.dontMock("../config/backendStage");
    expect([c.ios.bundleIdentifier, c.android.package, c.version, c.runtimeVersion]).toEqual([IDS.staging, IDS.staging, require("../release/requirements.json").version, { policy: "appVersion" }]);
  });
  it.each([
    ["push spelled other than 1", { EXPO_PUBLIC_PUSH: "yes" }, /EXPO_PUBLIC_PUSH/],
    ["payments on", { EXPO_PUBLIC_FEE_PAYMENTS: "1" }, /EXPO_PUBLIC_FEE_PAYMENTS/],
    ["emulator bundle", { E2E_BUILD: "1" }, /E2E_BUILD/],
    ["E2E switch", { EXPO_PUBLIC_E2E: "1" }, /EXPO_PUBLIC_E2E/],
    ["live database", { EXPO_PUBLIC_SUPABASE_URL: L }, /another project's/],
    ["live app variant", { APP_VARIANT: "" }, /must build the staging app/],
  ])("refused: %s", (_n, extra, msg) => {
    Object.assign(process.env, ios, extra);
    expect(() => load()).toThrow(msg);
  });
});

// 11 Dec campaign WS5: every source a feature approval could come from, and every bad requirements file
describe("build guard: feature approvals and the requirements file", () => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const { approvedFromRequirements, forbiddenFromRequirements: forb } = require("../config/buildGuard");
  const tmp = (o: unknown) => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "req-")), "r.json"); fs.writeFileSync(f, typeof o === "string" ? o : JSON.stringify(o)); return f; };
  it("an unknown or misspelled feature name is refused, not silently ignored", () => {
    expect(() => approvedFromRequirements(tmp({ forbiddenBuildEnv: [], approvedFeatures: { pushh: true } }))).toThrow(/unknown feature\(s\): pushh/);
  });
  it("approving a feature the same file forbids is a contradiction, refused", () => {
    expect(() => approvedFromRequirements(tmp({ forbiddenBuildEnv: ["EXPO_PUBLIC_PUSH"], approvedFeatures: { push: true } }))).toThrow(/approves push but also forbids EXPO_PUBLIC_PUSH/);
  });
  it("a malformed, unreadable, non-object or fieldless file refuses with its own words", () => {
    expect(() => approvedFromRequirements(tmp("{ not json"))).toThrow(/not valid JSON/);
    expect(() => approvedFromRequirements("/nonexistent/requirements.json")).toThrow(/cannot be read/);
    expect(() => forb(tmp([]))).toThrow(/not an object/);
    expect(() => forb(tmp({}))).toThrow(/no valid "forbiddenBuildEnv"/);
    expect(() => approvedFromRequirements(tmp({ forbiddenBuildEnv: [], approvedFeatures: { push: "true" } }))).toThrow(/true\/false/);
  });
  it("boolean spellings: an approved switch must be exactly \"1\" (what the app reads); anything else refused; unapproved refused whatever the spelling", () => {
    const pay = { payments: true };
    for (const v of ["true", "yes", " 1", "1 ", "on", "TRUE", "0"]) {
      expect(() => checkBuildEnv({ ...staging, EXPO_PUBLIC_PUSH: v }, [], { push: true }, ALL)).toThrow(/reads only "1"/);
      expect(() => checkBuildEnv({ ...staging, EXPO_PUBLIC_PUSH: v }, [], {})).toThrow(/does not approve push/);
    }
    expect(checkBuildEnv({ ...staging, EXPO_PUBLIC_PUSH: "1" }, [], { push: true }, ALL)).toBeNull();
    expect(() => checkBuildEnv({ ...staging, EXPO_PUBLIC_FEE_PAYMENTS: "true", EXPO_PUBLIC_PAYMENT_PAGE_HOSTS: "pay.example.com" }, [], pay, ALL)).toThrow(/reads only "1"/);
  });
  it("a switch written into eas.json's profile env is refused (a source the dashboard does not show)", () => {
    const eas = JSON.parse(JSON.stringify(require("../eas.json")));
    eas.build.staging.env = { EXPO_PUBLIC_PUSH: "1" };
    expect(() => checkBuildEnv(staging, [], { push: true }, { eas })).toThrow(/eas\.json profile staging sets EXPO_PUBLIC_PUSH/);
    eas.build.staging.env = { SOMETHING_ELSE: "x" };
    expect(checkBuildEnv(staging, [], {}, { eas })).toBeNull();
  });
  it("the EAS builder's final environment is what is checked, whatever its source (account, project, profile, local): one test per source shape", () => {
    // EAS merges account → project → eas.json profile env → the build's own environment before app.config runs; the
    // guard reads the merged process environment, so a switch from any of them is the same input here.
    for (const src of ["account", "project", "profile", "local"]) expect(() => checkBuildEnv({ ...staging, EXPO_PUBLIC_FEE_PAYMENTS: "1", _SOURCE: src } as never)).toThrow(/EXPO_PUBLIC_FEE_PAYMENTS set/);
  });
  it("staging can't silently target production, nor production staging: profile, variant, database and identifiers must all agree", () => {
    expect(() => checkBuildEnv({ ...staging, EXPO_PUBLIC_SUPABASE_URL: L })).toThrow(/another project's/);
    expect(() => checkBuildEnv({ ...staging, APP_VARIANT: "live" })).toThrow(/must build the staging app/);
    expect(() => checkBuildEnv({ ...pilot, EAS_BUILD_PROFILE: "production", EXPO_PUBLIC_SUPABASE_URL: S })).toThrow(/another project's/);
    expect(() => checkBuildEnv({ ...pilot, EAS_BUILD_PROFILE: "production", APP_VARIANT: "staging" })).toThrow(/must build the live app/);
    const { checkResolvedConfig, IDS } = require("../config/buildGuard");
    const cfg = (id: string) => ({ version: "0.8.0", runtimeVersion: { policy: "appVersion" }, ios: { bundleIdentifier: id }, android: { package: id } });
    expect(() => checkResolvedConfig(cfg(IDS.live), staging, "0.8.0", NUM)).toThrow(/must build iOS bundle app\.matchslot\.mobile\.staging/);
    expect(() => checkResolvedConfig(cfg(IDS.staging), { ...pilot, EAS_BUILD_PROFILE: "production" }, "0.8.0", NUM)).toThrow(/must build iOS bundle app\.matchslot\.mobile,/);
  });
});

describe("final review item 2: distributed builds need numbered database changes (config/backendStage.js)", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { checkResolvedConfig: crc, IDS: ids } = require("../config/buildGuard");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { checkBackendStage } = require("../config/backendStage");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const real = require("../release/requirements.json");
  const cfg = { version: real.version, runtimeVersion: { policy: "appVersion" }, ios: { bundleIdentifier: ids.staging }, android: { package: ids.staging } };
  const env = { EAS_BUILD: "true", EAS_BUILD_PROFILE: "staging" };
  it("today's requirements, by the tree's stage: drafts (numbered false) refuse an EAS staging build; the reviewed numbering allows it", () => {
    // 15 Dec (#487): the planted wrong numberings below stay refused in either state
    if (realStage().state === "drafts") expect(() => crc(cfg, env)).toThrow(/not numbered yet \(14 drafts/);
    else { expect(real.backend.stage.numbered).toBe(true); expect(() => crc(cfg, env)).not.toThrow(); }
  });
  it("the same with numbered drafts: allowed", () => {
    expect(crc(cfg, env, real.version, { backend: { minMigration: "0135", stage: withReview({ name: "s8", numbered: true, finalHardening: "internal_helper_grants", drafts: ["supabase/migrations/0136_a.sql", "supabase/migrations/0137_internal_helper_grants.sql"] }) } })).toBeNull();
  });
  it.each([
    ["numbered missing", { minMigration: "0135", stage: { name: "s8", drafts: ["supabase/migrations/0136_a.sql"] } }, /not numbered yet/],
    ["numbered as a string", { minMigration: "0135", stage: { name: "s8", numbered: "true", drafts: ["supabase/migrations/0136_a.sql"] } }, /not numbered yet/],
    ["flag flipped, files still drafts", { minMigration: "0135", stage: { name: "s8", numbered: true, drafts: ["supabase/drafts/0140_club_roles.sql"] } }, /not a numbered migration file/],
    ["a migration at or below the base", { minMigration: "0135", stage: { name: "s8", numbered: true, drafts: ["supabase/migrations/0135_x.sql"] } }, /not above the numbered base/],
    ["no migrations listed", { minMigration: "0135", stage: { name: "s8", numbered: true, drafts: [] } }, /lists no migrations/],
    ["no numbered base", { stage: { name: "s8", numbered: true, drafts: ["supabase/migrations/0136_a.sql"] } }, /no numbered minimum migration/],
  ])("%s: refused", (_n, backend, why) => { expect(() => checkBackendStage({ backend })).toThrow(why); });
  it("a local run (no EAS_BUILD) is not a distributed build: not judged", () => {
    expect(crc(cfg, {})).toBeNull();
  });
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { checkBackendStage: cbs13, repoMigrations } = require("../config/backendStage");
const pathWs13 = require("node:path");
describe("WS13 (12 Dec): harder numbered-database guard — inventory, names, duplicates, order, final hardening", () => {
  const m = (n: number, name = `step_${n}`) => `supabase/migrations/${String(n).padStart(4, "0")}_${name}.sql`;
  const H = "internal_helper_grants";
  const stage = (drafts: string[], extra: object = {}) => ({ version: "0.9.0", backend: { minMigration: "0135", stage: { ...withReview({ name: "s8", numbered: true, finalHardening: H, drafts }), ...extra } } });
  const good = [m(136), m(137), m(138, H)];
  const repo = [m(134), m(135), ...good];
  it("control: complete, ordered, ending with the hardening, every file present: allowed", () => {
    expect(cbs13(stage(good), { migrations: repo })).toMatchObject({ stage: "s8", top: "0138" });
  });
  it.each([
    ["0.9.0 without stage metadata", { version: "0.9.0", backend: { minMigration: "0135" } }, undefined, /no backend stage metadata/],
    ["the same number twice", stage([m(136), m(136, "again"), m(137, H)]), undefined, /same migration number twice/],
    ["wrong order", stage([m(137), m(136), m(138, H)]), undefined, /not in order/],
    ["a gap in the sequence (0137 missing)", stage([m(136), m(138, H)]), undefined, /0137 is missing/],
    ["not starting right after the base", stage([m(137), m(138, H)]), undefined, /0136 is missing/],
    ["missing final hardening (0144 left out)", stage([m(136), m(137)]), undefined, /does not end with the final permission hardening/],
    ["hardening not last", stage([m(136, H), m(137)]), undefined, /does not end with the final permission hardening/],
    ["no finalHardening named", stage(good, { finalHardening: undefined }), undefined, /names no final permission hardening/],
    ["an invented name", stage([m(136), m(137, "invented"), m(138, H)]), repo, /does not exist in supabase\/migrations/],
    ["a renamed file", stage([m(136), m(137), m(138, H)]), [m(135), m(136), m(137, "renamed"), m(138, H)], /does not exist/],
    ["a repository migration left out of the stage", stage([m(136), m(137), m(138, H)]), [...repo.slice(0, 4), m(137, "other"), m(138, H)], /in the repository but not in the stage/],
    ["numbered false with numbered files", stage(good, { numbered: false }), repo, /not numbered yet/],
    ["uppercase file name", stage([m(136), "supabase/migrations/0137_Bad.sql", m(138, H)]), undefined, /not a numbered migration file/],
  ])("%s: refused", (_n, req, migrations, why) => { expect(() => cbs13(req, { migrations })).toThrow(why); });
  it("guards require the repository: a numbered stage with no migrations folder is refused", () => {
    expect(() => cbs13(stage(good), { migrations: null, requireRepo: true })).toThrow(/folder is not available/);
  });
  it("a 0.8.0 release without stage metadata stays allowed (0.8.0 does not need 0140+)", () => {
    expect(cbs13({ version: "0.8.0", backend: { minMigration: "0135" } })).toMatchObject({ stage: null });
  });
  it("today's real requirements: refused (drafts), and they name the final hardening", () => {
    const real = require("../release/requirements.json");
    expect(real.backend.stage.finalHardening).toBe(H);
    expect(real.backend.stage.drafts[real.backend.stage.drafts.length - 1]).toContain(H);   // s9: 0152, the s9 hardening
    // 15 Dec (#487): by the tree's stage; numbered must pass the full guard with the repository REQUIRED (inventory,
    // names, order, bytes, final hardening last)
    if (realStage().state === "drafts") expect(() => cbs13(real, { migrations: repoMigrations(pathWs13.join(__dirname, "..", "..")) })).toThrow(/not numbered yet/);
    else { const root = pathWs13.join(__dirname, "..", ".."); expect(cbs13(real, { migrations: repoMigrations(root), repoRoot: root, requireRepo: true })).toMatchObject({ top: "0178" }); }
  });
  it("the repository's real migrations are read (sanity: 0135 is the numbered base and present)", () => {
    const list = repoMigrations(pathWs13.join(__dirname, "..", ".."))!;
    expect(list.some((f: string) => f.startsWith("supabase/migrations/0135_"))).toBe(true);
  });
});

describe("12 Dec item 7: the exact reviewed migration inventory and the final-hardening contract", () => {
  const fs = require("node:fs");
  const m = (n: number, name = `step_${n}`) => `supabase/migrations/${String(n).padStart(4, "0")}_${name}.sql`;
  const H = "internal_helper_grants";
  const files = [m(136), m(137), m(138, H)];
  const APP = ["booking_quote", "reserve_quoted"];
  const build = (o: { internal?: string[]; kept?: string[] } = {}) => {
    const root = tmpRoot();
    const st = writeStage(root, { name: "s8", numbered: true, finalHardening: H, drafts: files }, { kept: (o.kept ?? APP).map((f) => `${f}(uuid)`), internal: o.internal, extra: [m(135, "base")] });
    return { root, req: { version: "0.9.0", backend: { minMigration: "0135", functions: APP, stage: st } } };
  };
  const run = (req: unknown, root: string | null) => cbs13(req, { migrations: root ? repoMigrations(root) : null, repoRoot: root, requireRepo: true });
  it("control: the reviewed files, byte for byte, ending with the hardening whose contract holds: allowed", () => {
    const { root, req } = build();
    expect(run(req, root)).toMatchObject({ top: "0138" });
  });
  it("a file edited after review (one byte): refused", () => {
    const { root, req } = build();
    fs.appendFileSync(`${root}/${m(137)}`, " ");
    expect(() => run(req, root)).toThrow(/0137_step_137\.sql is not the reviewed file/);
  });
  it("the hardening file edited after review: refused", () => {
    const { root, req } = build();
    fs.appendFileSync(`${root}/${m(138, H)}`, "grant execute on function helper_one(uuid) to authenticated;\n");
    expect(() => run(req, root)).toThrow(/not the reviewed file/);
  });
  it.each([
    ["no reviewed inventory", (r: any) => { delete r.backend.stage.reviewed; }, /no reviewed migration inventory/],
    ["no hardening contract", (r: any) => { delete r.backend.stage.hardening; }, /no final-hardening contract/],
    ["a file the review does not list", (r: any) => { r.backend.stage.reviewed.files.splice(1, 1); }, /not the reviewed inventory/],
    ["the review's order differs", (r: any) => { const f = r.backend.stage.reviewed.files; [f[0], f[1]] = [f[1], f[0]]; }, /not the reviewed inventory: position 1/],
    ["a reviewed sha256 missing", (r: any) => { r.backend.stage.reviewed.files[0].sha256 = "TBD"; }, /no valid sha256/],
    ["the hardening is not the last file", (r: any) => { r.backend.stage.hardening.migration = m(137); }, /is not the last migration/],
    ["the app calls a helper the hardening makes internal", (r: any) => { r.backend.functions = [...APP, "helper_two"]; }, /makes internal/],
    ["the repository is not available", (r: any) => r, /folder is not available|repository is not available/],
  ])("%s: refused", (name, edit, why) => {
    const { root, req } = build();
    edit(req);
    expect(() => run(req, name === "the repository is not available" ? null : root)).toThrow(why);
  });
  it("hardening text controls: one helper short, one extra, revoked from authenticated only, granted to a client, no closing check, an app function left out of the client list", () => {
    const { checkHardeningText } = require("../config/backendStage");
    const ok = hardeningSql(INTERNAL, ["booking_quote(uuid)", "lock_courts(uuid[])", "reserve_quoted(uuid)"]);
    expect(() => checkHardeningText(ok, INTERNAL, APP)).not.toThrow();       // a "[]" in a signature does not cut the list
    expect(() => checkHardeningText(ok, [...INTERNAL, "helper_three()"], APP)).toThrow(/revokes not helper_three\(\)/);
    expect(() => checkHardeningText(ok, INTERNAL.slice(0, 1), APP)).toThrow(/also helper_two\(\)/);
    expect(() => checkHardeningText(ok.replace("helper_two() from public, anon, authenticated", "helper_two() from authenticated"), INTERNAL, APP)).toThrow(/does not revoke helper_two\(\) from all of public, anon and authenticated/);
    expect(() => checkHardeningText(ok + "grant execute on function helper_one(uuid) to service_role, anon;\n", INTERNAL, APP)).toThrow(/only service_role/);
    expect(() => checkHardeningText(ok.replace(/kept text\[\]/, "kept_x text[]"), INTERNAL, APP)).toThrow(/no strict closing check/);
    expect(() => checkHardeningText(ok, INTERNAL, [...APP, "club_overview"])).toThrow(/could no longer call club_overview/);
    // #439 WS23: its own BEGIN/COMMIT breaks the applier's one transaction (the $$ body's "begin" is not a transaction)
    expect(() => checkHardeningText(`begin;\n${ok}commit;\n`, INTERNAL, APP)).toThrow(/opens or commits its own transaction/);
    expect(() => checkHardeningText(`${ok}COMMIT;\n`, INTERNAL, APP)).toThrow(/own transaction/);
  });
});

describe("12 Dec item 7 on the real tree: Main's backend inventory (#439 e0382a1f, Aux's own attestation) and the real final hardening", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const { sha256 } = require("../config/backendStage");
  const real = JSON.parse(fs.readFileSync(path.join(__dirname, "../release/requirements.json"), "utf8"));
  const repo = path.join(__dirname, "..", "..");
  it("the reviewed files in this tree are the reviewed bytes, listed in the reviewed order (drafts: stage.drafts = the drafts; numbered: = the migrations, no draft left)", () => {
    // 15 Dec (#487): by the tree's stage (fixtures/releaseStage.ts), each file read where that stage keeps it
    const st = real.backend.stage, rs = realStage();
    const key = rs.state === "drafts" ? "draft" : "migration";
    expect(st.reviewed.files.map((f: Record<string, string>) => f[key])).toEqual(st.drafts);
    for (const f of st.reviewed.files) expect(sha256(fs.readFileSync(path.join(repo, f[key as "draft"])))).toBe(f.sha256);
    if (rs.state === "numbered") for (const f of st.reviewed.files) expect(fs.existsSync(path.join(repo, f.draft))).toBe(false);
    expect(st.reviewed.files.map((f: { migration: string }) => f.migration.slice(20, 24))).toEqual(Array.from({ length: 43 }, (_, i) => String(136 + i).padStart(4, "0")));   // 29 Dec: s19 = s18 + 0177 (sport capabilities) + 0178 (its hardening); 28 Dec: s18 = s17 + 0175 (closed-account reads) + 0176 (its hardening);   // 26 Dec: s15 = s14 + 0166–0168 (deleted-message privacy) + 0169 (its hardening); 21 Dec: s14 = s13 + 0163 (lesson requests, CR-3) + 0164 (its hardening); 19 Dec: s13 = s12 + 0162 (coach independence guard); 18 Dec: s12 = s11 + 0159 + 0160 + 0161
    // s9 (16 Dec): the final hardening is 0152 (the 15 helpers 0150 and 0151 add); 0149's 18 stay reviewed in the middle
    // 17 Dec (s10, Main's fix/090-acceptance-1): the final hardening is 0155, exactly the 2 helpers 0154 adds; 0153's 18 stay
    // reviewed in the middle (and revoked by 0153 itself)
    // 18 Dec (s11, Main's #515): the final hardening is 0158, exactly the 2 helpers 0157 adds; 0155's 2 stay reviewed in the middle
    // s12 (coaching candidate, Main's #516 1fb29326): the final hardening is 0161, exactly the 15 helpers 0159 and 0160 add
    // s13 (19 Dec, Main's next/094-coach-guard 9da21cea): the final hardening is 0162, exactly coaches_block_guard(); 0161's 15 stay reviewed
    // s14 (22 Dec, Main's manifest 0163): 0164 admin phone access (no helper); the final hardening is 0165, exactly the 9 helpers 0163 adds; 0162's one stays reviewed
    // s15 (26 Dec, Main's manifest 0166): 0166–0168 deleted-message privacy; the final hardening is 0169, exactly the trigger function 0168 adds; 0165's 9 stay reviewed
    // s16 (26 Dec, Main): the final hardening is 0171_s16_internal_helper_grants.sql
    // s19 (29 Dec, Main): the final hardening is 0178_s19_internal_helper_grants.sql
    expect(st.hardening.migration).toBe("supabase/migrations/0178_s19_internal_helper_grants.sql");
    expect(st.hardening.internal).toEqual(["sport_capable(text, text)", "sport_capability_guard()"]);
    expect(st.hardening._s18_migration).toBe("supabase/migrations/0176_s18_internal_helper_grants.sql");
    expect(st.hardening._s18_internal).toEqual(["blocked_status(uuid)"]);
    expect(st.hardening._s17_migration).toBe("supabase/migrations/0174_s17_internal_helper_grants.sql");
    expect(st.hardening._s17_internal).toEqual(["lesson_place_must_be_open()", "lesson_place_coach_approved()", "lesson_participant_coach_approved()"]);
    expect(st.hardening._s16_migration).toBe("supabase/migrations/0171_s16_internal_helper_grants.sql");
    expect(st.hardening._s16_internal).toEqual(["refuse_writes_by_closed_account()", "coaching_on_closing()", "lesson_requests_on_account_event()"]);
    expect(st.hardening._s15_migration).toBe("supabase/migrations/0169_s15_internal_helper_grants.sql");
    expect(st.hardening._s15_internal).toEqual(["match_message_deleted_notices()"]);
    expect(st.hardening._s14_migration).toBe("supabase/migrations/0165_s14_internal_helper_grants.sql");
    expect(st.hardening._s14_internal).toEqual(["coach_offered_windows(uuid,uuid,date,integer)", "expire_lesson_requests(integer)", "lesson_lock_players(uuid[])",
      "lesson_participants_occupancy()", "lesson_request_status(lesson_requests)", "lesson_requests_close(uuid)", "lesson_requests_on_account_event()",
      "lessons_occupancy_refresh()", "push_category(text)"]);
    expect(st.hardening._s13_migration).toBe("supabase/migrations/0162_s13_internal_helper_grants.sql");
    expect(st.hardening._s13_internal).toEqual(["coaches_block_guard()"]);
    expect(st.hardening._s12_migration).toBe("supabase/migrations/0161_s12_internal_helper_grants.sql");
    expect(st.hardening._s12_internal).toHaveLength(15);
    expect(st.hardening._s11_internal).toEqual(["club_app_notify_admins()", "push_send_tick()"]);
    expect(st.hardening._s10_internal).toEqual(["club_app_notify_decision(uuid)", "claim_decision_emails(integer)"]);
    expect(st.hardening._s9_internal).toHaveLength(18);
    expect(st.hardening._s9_internal).toContain("account_suspensions_hide_clubs()");
  });
  it("promotion rehearsal: the drafts copied under their reviewed names, numbered: allowed by the real guard (repository required)", () => {
    const root = tmpRoot();
    fs.mkdirSync(path.join(root, "supabase", "migrations"), { recursive: true });
    for (const f of fs.readdirSync(path.join(repo, "supabase", "migrations"))) fs.copyFileSync(path.join(repo, "supabase", "migrations", f), path.join(root, "supabase", "migrations", f));
    // 15 Dec (#487): the reviewed bytes are read where the tree's stage keeps them (drafts or already numbered)
    const rs = realStage();
    for (const f of real.backend.stage.reviewed.files) fs.copyFileSync(path.join(repo, rs.path(f.draft)), path.join(root, f.migration));
    const req = JSON.parse(JSON.stringify(real));
    req.backend.stage.numbered = true;
    req.backend.stage.drafts = req.backend.stage.reviewed.files.map((f: { migration: string }) => f.migration);
    expect(cbs13(req, { migrations: repoMigrations(root), repoRoot: root, requireRepo: true })).toMatchObject({ top: "0178" });
    // s9 (16 Dec): the stage rule itself (config/backendStage.js) is frozen with the installed builds' fingerprint; a
    // stage that does not END with its hardening is still refused by it
    const noHard = JSON.parse(JSON.stringify(req)); noHard.backend.stage.drafts = noHard.backend.stage.drafts.slice(0, -1);
    noHard.backend.stage.reviewed.files = noHard.backend.stage.reviewed.files.slice(0, -1);
    expect(() => cbs13(noHard, { migrations: repoMigrations(root), repoRoot: root, requireRepo: true })).toThrow(/final permission hardening|final hardening|incomplete|not in the stage/);
    // the same with one byte changed in a middle file, or the drafts' own (unreviewed) numbering: refused
    fs.appendFileSync(path.join(root, req.backend.stage.drafts[6]), "\n");
    expect(() => cbs13(req, { migrations: repoMigrations(root), repoRoot: root, requireRepo: true })).toThrow(/is not the reviewed file/);
    const own = JSON.parse(JSON.stringify(real)); own.backend.stage.numbered = true;
    own.backend.stage.drafts = own.backend.stage.reviewed.files.map((f: { draft: string }) => f.draft.replace("supabase/drafts/", "supabase/migrations/"));
    expect(() => cbs13(own, { migrations: null })).toThrow(/not in order|is missing|not the reviewed inventory|same migration number twice/);
  });
});

// WS2 (Paul, 17 Dec): approved features reach only the apps release/requirements.json names, inside the build too
describe("build guard: approvedFeatureApps (next native build)", () => {
  const scoped = { approvedApps: { push: ["staging"] } };
  it("push approved for staging: a staging build may carry it", () => {
    expect(checkBuildEnv({ ...staging, EXPO_PUBLIC_PUSH: "1" }, [], { push: true }, scoped)).toBeNull();
  });
  it("FAIL: the same approval in a pilot, production or preview (live app) build", () => {
    for (const prof of ["pilot", "production", "preview"]) {
      expect(() => checkBuildEnv({ ...pilot, EAS_BUILD_PROFILE: prof, EXPO_PUBLIC_PUSH: "1" }, [], { push: true }, scoped)).toThrow(/only for: staging/);
    }
  });
  it("FAIL: approved without naming the apps reaches no app", () => {
    expect(() => checkBuildEnv({ ...staging, EXPO_PUBLIC_PUSH: "1" }, [], { push: true }, { approvedApps: {} })).toThrow(/does not say which apps/);
    expect(() => checkBuildEnv({ ...pilot, EXPO_PUBLIC_PUSH: "1" }, [], { push: true }, { approvedApps: {} })).toThrow(/does not say which apps/);
  });
  it("FAIL: an unapproved feature stays refused whatever the scope says", () => {
    expect(() => checkBuildEnv({ ...staging, EXPO_PUBLIC_PHOTO_UPLOADS: "1" }, [], { push: true }, { approvedApps: { push: ["staging"], photos: ["staging"] } })).toThrow(/does not approve photos/);
  });
  it("no switch set: every app builds, whatever is approved", () => {
    expect(checkBuildEnv(staging, [], { push: true }, scoped)).toBeNull();
    expect(checkBuildEnv(pilot, [], { push: true }, scoped)).toBeNull();
  });
  it("FAIL: malformed scopes in the requirements file", () => {
    const fs = require("node:fs"); const os = require("node:os"); const path = require("node:path");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bgs-"));
    for (const bad of [{ push: [] }, { push: ["prod"] }, { pushh: ["staging"] }, { push: "staging" }, { push: ["staging", "staging"] }, []]) {
      const f = path.join(dir, "r.json"); fs.writeFileSync(f, JSON.stringify({ forbiddenBuildEnv: [], approvedFeatureApps: bad }));
      expect(() => approvedAppsFromRequirements(f)).toThrow(/approvedFeatureApps/);
    }
  });
  it("this tree's requirements (Paul, 29 Dec): push for staging and live; photos for staging, the closed test and live", () => {
    expect(approvedAppsFromRequirements()).toEqual({ push: ["staging", "live"], photos: ["staging", "closedtest", "live"] });
  });
});

// 18 Dec: "closedtest" approves the closed-test profile only (live package, staging database), never another live build
describe("build guard: the closedtest scope", () => {
  const closed = { EAS_BUILD: "true", EAS_BUILD_PROFILE: "closedtest", EAS_BUILD_PLATFORM: "android", APP_VARIANT: "staging", EXPO_PUBLIC_SUPABASE_URL: S };
  const scope = { approvedApps: { push: ["staging"], photos: ["staging", "closedtest"] } };
  it("photos approved for closedtest: the closed-test build may carry the photo switch", () => {
    expect(checkBuildEnv({ ...closed, EXPO_PUBLIC_PHOTO_UPLOADS: "1" }, [], { push: true, photos: true }, scope)).toBeNull();
  });
  it("FAIL: the closedtest approval never reaches pilot, production or preview", () => {
    for (const prof of ["pilot", "production", "preview"]) {
      expect(() => checkBuildEnv({ ...pilot, EAS_BUILD_PROFILE: prof, EXPO_PUBLIC_PHOTO_UPLOADS: "1" }, [], { push: true, photos: true }, scope)).toThrow(/only for: staging, closedtest/);
    }
  });
  it("push in the shared environment: inert in the closed-test build while the channel gate holds (this tree)", () => {
    expect(checkBuildEnv({ ...closed, EXPO_PUBLIC_PUSH: "1" }, [], { push: true, photos: true }, scope)).toBeNull();
  });
  it("FAIL: the same build once lib/push/switch.ts loses the closed-test push gate", () => {
    expect(() => checkBuildEnv({ ...closed, EXPO_PUBLIC_PUSH: "1" }, [], { push: true, photos: true }, { ...scope, closedTestPushGateOk: () => false })).toThrow(/closed-test push gate/);
  });
  it("the gate covers push only: photos still need their closedtest approval, and pilot/production never get push", () => {
    expect(() => checkBuildEnv({ ...closed, EXPO_PUBLIC_PHOTO_UPLOADS: "1" }, [], { push: true, photos: true }, { approvedApps: { push: ["staging"], photos: ["staging"] } })).toThrow(/only for: staging/);
    expect(() => checkBuildEnv({ ...pilot, EXPO_PUBLIC_PUSH: "1" }, [], { push: true, photos: true }, scope)).toThrow(/only for: staging/);
  });
  it("the gate check reads the real files", () => {
    expect(closedTestPushGateOk()).toBe(true);
    expect(closedTestPushGateOk(() => "")).toBe(false);
  });
  it("FAIL: a staging-only approval does not reach the closed test", () => {
    expect(() => checkBuildEnv({ ...closed, EXPO_PUBLIC_PHOTO_UPLOADS: "1" }, [], { photos: true }, { approvedApps: { photos: ["staging"] } })).toThrow(/only for: staging/);
  });
});
