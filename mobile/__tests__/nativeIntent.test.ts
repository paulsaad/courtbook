/** D5 (20 Dec): the Google sign-in return is never an Expo Router navigation; other links are unchanged. */
import { isAuthReturn, redirectSystemPath } from "../app/+native-intent";

describe("redirectSystemPath", () => {
  it("drops the auth return while the app runs (the sign-in screen's browser session reads it)", () => {
    for (const p of ["matchslot://auth-callback?code=abc123", "matchslot-staging://auth-callback#error=access_denied", "/auth-callback?code=x", "auth-callback", "MATCHSLOT://AUTH-CALLBACK/?code=y"]) {
      expect(redirectSystemPath({ path: p, initial: false })).toBeNull();
    }
  });
  it("cold start on an auth return: open Home, never an unmatched route", () => {
    expect(redirectSystemPath({ path: "matchslot://auth-callback?code=abc", initial: true })).toBe("/");
  });
  it("every other link passes unchanged", () => {
    for (const p of ["matchslot://club/abc", "/games/123", "matchslot://auth-callbackX", "matchslot://desk/join?token=t", "https://staging.matchslot.app/club-invite#t", "/"]) {
      expect(redirectSystemPath({ path: p, initial: false })).toBe(p);
      expect(redirectSystemPath({ path: p, initial: true })).toBe(p);
    }
    expect(isAuthReturn("matchslot://games/auth-callback")).toBe(false);
  });
});
