/**
 * Over-the-air updates reach every installed build with the same runtime version, and the runtime version is the app
 * version (policy "appVersion"). The integrated MatchSlot build (3 Dec) adds native code that the installed 0.5.0
 * staging builds do not have (expo-image-picker, -manipulator and -file-system for photos, #194) and changes the app's
 * identity (#193), so it was 0.6.0; the combined redesign (#237) is 0.7.0; native push (expo-notifications, 0.8.0 plan
 * §4) is 0.8.0, so the 0.7.0 builds keep OTA 2 and never receive 0.8.0 code; club mode (0.9.0) is a new binary the same way
 * (runtimeSeparation090.test.ts). An update made for it can then never reach a 0.5.0 build (the A17's CourtBook
 * Staging, the iPhone's Apple test build), and a 0.5.0 update can never reach it.
 */
import appJson from "../app.json";
import pkg from "../package.json";

describe("runtime version", () => {
  it("follows the app version", () => {
    expect((appJson.expo as { runtimeVersion?: unknown }).runtimeVersion).toEqual({ policy: "appVersion" });
  });
  it("is 1.0.0 (first store version, Paul 29 Dec), separate from the installed 0.9.0 staging builds, and package.json agrees", () => {
    expect(appJson.expo.version).toBe("1.0.0");
    expect(pkg.version).toBe(appJson.expo.version);
  });
});
