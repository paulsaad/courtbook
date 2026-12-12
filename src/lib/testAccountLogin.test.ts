import { describe, expect, it } from "vitest";
import { isTestAccountEmail, testAccountLoginAllowed } from "./testAccountLogin";

const STAGING = "https://pwznauyioqykdwodwpvx.supabase.co", LIVE = "https://lgujfbwunokobjxlvpuf.supabase.co";
describe("staging test-account sign-in: where it exists (WS3)", () => {
  it("only with the flag exactly 'on', the staging database and a non-production address", () => {
    expect(testAccountLoginAllowed({ supabaseUrl: STAGING, siteUrl: "https://staging.matchslot.app", flag: "on" })).toBe(true);
    expect(testAccountLoginAllowed({ supabaseUrl: STAGING, siteUrl: "https://staging.matchslot.app", flag: undefined })).toBe(false);
    expect(testAccountLoginAllowed({ supabaseUrl: STAGING, siteUrl: "https://staging.matchslot.app", flag: "true" })).toBe(false);
    expect(testAccountLoginAllowed({ supabaseUrl: LIVE, siteUrl: "https://staging.matchslot.app", flag: "on" })).toBe(false);
    expect(testAccountLoginAllowed({ supabaseUrl: STAGING, siteUrl: "https://matchslot.app/", flag: "on" })).toBe(false);
    expect(testAccountLoginAllowed({ supabaseUrl: "http://pwznauyioqykdwodwpvx.supabase.co", siteUrl: "", flag: "on" })).toBe(false);
    expect(testAccountLoginAllowed({ supabaseUrl: "https://pwznauyioqykdwodwpvx.supabase.co.evil.example", siteUrl: "", flag: "on" })).toBe(false);
    expect(testAccountLoginAllowed({ supabaseUrl: "not a url", siteUrl: "", flag: "on" })).toBe(false);
  });
  it("only synthetic @courtbook.test addresses", () => {
    expect(isTestAccountEmail("device.staff@courtbook.test")).toBe(true);
    expect(isTestAccountEmail(" Device.Alpha@CourtBook.test ")).toBe(true);
    for (const e of ["paul@gmail.com", "device.staff@courtbook.test.evil.com", "x@sub.courtbook.test", "@courtbook.test", "a b@courtbook.test"]) expect(isTestAccountEmail(e)).toBe(false);
  });
});
