import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const { STAGING_SUPABASE_HOST, testErrorsAllowed } = await import("./monitoringTest");

const STAGING = `https://${STAGING_SUPABASE_HOST}`;

describe("testErrorsAllowed: explicit allowlist (review correction 3)", () => {
  it("allows a Vercel Preview deployment connected to the staging database", () => {
    expect(testErrorsAllowed("preview", STAGING)).toBe(true);
    expect(testErrorsAllowed("preview", `${STAGING}/`)).toBe(true);
  });
  it("refuses production, local, unknown and missing environments", () => {
    for (const env of ["production", "development", "test", "Preview", "", undefined]) expect(testErrorsAllowed(env, STAGING, "main")).toBe(false);
    expect(testErrorsAllowed("production", STAGING, undefined)).toBe(false);
  });
  it("allows staging-web as the staging project's PRODUCTION branch, only with the staging database", () => {
    expect(testErrorsAllowed("production", STAGING, "staging-web")).toBe(true);
    expect(testErrorsAllowed("production", "https://lgujfbwunokobjxlvpuf.supabase.co", "staging-web")).toBe(false);
    expect(testErrorsAllowed("production", STAGING, "staging-web-2")).toBe(false);
  });
  it("refuses a preview connected to any other database, or to none", () => {
    for (const url of ["https://lgujfbwunokobjxlvpuf.supabase.co", `http://${STAGING_SUPABASE_HOST}`,
      `https://${STAGING_SUPABASE_HOST}.evil.example`, "not a url", "", undefined])
      expect(testErrorsAllowed("preview", url)).toBe(false);
  });
});
