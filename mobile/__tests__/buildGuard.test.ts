import { checkBuildEnv, forbiddenFromRequirements } from "../config/buildGuard";

const S = "https://pwznauyioqykdwodwpvx.supabase.co";
const L = "https://lgujfbwunokobjxlvpuf.supabase.co";
const staging = { EAS_BUILD: "true", EAS_BUILD_PROFILE: "staging", APP_VARIANT: "staging", EXPO_PUBLIC_SUPABASE_URL: S };
const pilot = { EAS_BUILD: "true", EAS_BUILD_PROFILE: "pilot", EXPO_PUBLIC_SUPABASE_URL: L };

describe("build guard (G4 in code)", () => {
  it("0.8.0 forbids push, in-app payment, payment page hosts, the emulator-test and local payment switches", () => {
    expect(forbiddenFromRequirements()).toEqual([
      "EXPO_PUBLIC_PUSH", "EXPO_PUBLIC_FEE_PAYMENTS", "EXPO_PUBLIC_PAYMENT_PAGE_HOSTS", "EXPO_PUBLIC_E2E", "EXPO_PUBLIC_PAYMENT_DEV_SERVER",
    ]);
  });
  it("allows a correct staging build and a correct live build", () => {
    expect(checkBuildEnv(staging)).toBeNull();
    expect(checkBuildEnv(pilot)).toBeNull();
    expect(checkBuildEnv({ ...pilot, EAS_BUILD_PROFILE: "production" })).toBeNull();
  });
  it.each(["EXPO_PUBLIC_PUSH", "EXPO_PUBLIC_FEE_PAYMENTS", "EXPO_PUBLIC_PAYMENT_PAGE_HOSTS", "EXPO_PUBLIC_E2E", "EXPO_PUBLIC_PAYMENT_DEV_SERVER"])(
    "refuses a staging build with %s set, naming it but never its value", (k) => {
      expect(() => checkBuildEnv({ ...staging, [k]: "1-secret-value" })).toThrow(new RegExp(`${k} set`));
      expect(() => checkBuildEnv({ ...staging, [k]: "1-secret-value" })).not.toThrow(/secret-value/);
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
  it("does nothing outside EAS builds and for development/preview profiles", () => {
    expect(checkBuildEnv({ ...staging, EAS_BUILD: undefined, EXPO_PUBLIC_PUSH: "1" })).toBeNull();
    expect(checkBuildEnv({ ...staging, EAS_BUILD_PROFILE: "development", EXPO_PUBLIC_E2E: "1" })).toBeNull();
    expect(checkBuildEnv({ ...staging, EAS_BUILD_PROFILE: "preview", EXPO_PUBLIC_PUSH: "1" })).toBeNull();
  });
  it("refuses a requirements file without a valid list", () => {
    const fs = require("node:fs"); const os = require("node:os"); const path = require("node:path");
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bg-")), "r.json");
    fs.writeFileSync(f, JSON.stringify({ forbiddenBuildEnv: ["lower-case"] }));
    expect(() => forbiddenFromRequirements(f)).toThrow(/no valid/);
  });
});

// WS3 (10 Dec): the rest of the distributed-build list, each with a build that must be refused.
import { checkResolvedConfig, approvedFromRequirements, paymentHostsProblem, IDS } from "../config/buildGuard";
describe("build guard WS3: E2E bundle, unapproved features, payment hosts, identifiers, version, runtime", () => {
  const none = {};
  it("the emulator-test bundle (E2E_BUILD) is never a distributed build", () => {
    expect(() => checkBuildEnv({ ...staging, E2E_BUILD: "1" }, [], none)).toThrow(/E2E_BUILD set/);
    expect(checkBuildEnv({ ...staging, EAS_BUILD_PROFILE: "development", E2E_BUILD: "1" }, [], none)).toBeNull();   // local test builds unaffected
  });
  it("push or payments switched on without approval are refused even if removed from the forbidden list", () => {
    expect(() => checkBuildEnv({ ...staging, EXPO_PUBLIC_PUSH: "1" }, [], none)).toThrow(/does not approve push/);
    expect(() => checkBuildEnv({ ...staging, EXPO_PUBLIC_FEE_PAYMENTS: "1", EXPO_PUBLIC_PAYMENT_PAGE_HOSTS: "pay.example.com" }, [], none)).toThrow(/does not approve payments/);
    expect(checkBuildEnv({ ...staging, EXPO_PUBLIC_PUSH: "1" }, [], { push: true })).toBeNull();
  });
  it("0.8.0 approves nothing (approvedFeatures absent)", () => { expect(approvedFromRequirements()).toEqual({}); });
  it("approved payments need valid public https payment hosts", () => {
    const pay = { ...staging, EXPO_PUBLIC_FEE_PAYMENTS: "1" };
    const ok = { payments: true };
    expect(() => checkBuildEnv(pay, [], ok)).toThrow(/PAYMENT_PAGE_HOSTS is missing/);
    for (const bad of ["localhost", "http://pay.example.com", "10.0.0.1", "*.example.com", "pay", "pay.example.com:8443", "pay.local"]) {
      expect(() => checkBuildEnv({ ...pay, EXPO_PUBLIC_PAYMENT_PAGE_HOSTS: bad }, [], ok)).toThrow(/PAYMENT_PAGE_HOSTS/);
    }
    expect(checkBuildEnv({ ...pay, EXPO_PUBLIC_PAYMENT_PAGE_HOSTS: "pay.example.com, https://checkout.example.org/" }, [], ok)).toBeNull();
    expect(paymentHostsProblem("pay.example.com")).toBeNull();
  });
  it("a malformed approvedFeatures is refused", () => {
    const fs = require("node:fs"); const os = require("node:os"); const path = require("node:path");
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bg-")), "r.json");
    fs.writeFileSync(f, JSON.stringify({ forbiddenBuildEnv: [], approvedFeatures: { push: "yes" } }));
    expect(() => approvedFromRequirements(f)).toThrow(/approvedFeatures/);
  });
  const good = (app: "staging" | "live") => ({ version: "0.8.0", runtimeVersion: { policy: "appVersion" }, ios: { bundleIdentifier: IDS[app] }, android: { package: IDS[app] } });
  it("resolved configuration: identifiers, version and runtime of the right app", () => {
    expect(checkResolvedConfig(good("staging"), staging, "0.8.0")).toBeNull();
    expect(checkResolvedConfig(good("live"), pilot, "0.8.0")).toBeNull();
    expect(() => checkResolvedConfig(good("live"), staging, "0.8.0")).toThrow(/iOS bundle app\.matchslot\.mobile\.staging/);
    expect(() => checkResolvedConfig({ ...good("staging"), android: { package: "app.courtbook.mobile.staging" } }, staging, "0.8.0")).toThrow(/Android package/);
    expect(() => checkResolvedConfig({ ...good("staging"), version: "0.7.0" }, staging, "0.8.0")).toThrow(/this release is 0\.8\.0/);
    expect(() => checkResolvedConfig({ ...good("staging"), runtimeVersion: "0.8.0" }, staging, "0.8.0")).toThrow(/runtimeVersion policy/);
    expect(() => checkResolvedConfig({ ...good("staging"), runtimeVersion: { policy: "fingerprint" } }, staging, "0.8.0")).toThrow(/runtimeVersion policy/);
    expect(checkResolvedConfig({}, { ...staging, EAS_BUILD: undefined }, "0.8.0")).toBeNull();   // local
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
  it("a correct iOS staging build resolves to the staging app", () => {
    Object.assign(process.env, ios);
    const c = load();
    expect([c.ios.bundleIdentifier, c.android.package, c.version, c.runtimeVersion]).toEqual([IDS.staging, IDS.staging, "0.8.0", { policy: "appVersion" }]);
  });
  it.each([
    ["push on", { EXPO_PUBLIC_PUSH: "1" }, /EXPO_PUBLIC_PUSH/],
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
