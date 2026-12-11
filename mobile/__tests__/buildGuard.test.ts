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
