/**
 * The iOS privacy manifest's collected data (app.json → ios.privacyManifests) mirrors the App Store privacy answers in
 * docs/m5/store-package.md §2 (1 Dec). Apple asks apps to record in their manifest "the types of data collected by your
 * app"; App Store Connect's answers are typed in by hand from §2. This test keeps the two from drifting apart.
 *
 * Decisions (1 Dec): game chat → Emails or Text Messages; game notes and reports → Other User Content; Coarse Location
 * stays until the Sentry change (§9 E2b) is applied and verified.
 */
import * as fs from "fs";
import * as path from "path";

const app = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "app.json"), "utf8"));
const manifest = app.expo.ios.privacyManifests;
const doc = fs.readFileSync(path.join(__dirname, "..", "..", "docs", "m5", "store-package.md"), "utf8");

/** Apple's App Privacy names (as in §2) → the manifest's NSPrivacyCollectedDataType value. */
const KEY: Record<string, string> = {
  "Contact Info → Name": "Name",
  "Contact Info → Email Address": "EmailAddress",
  "Contact Info → Phone Number": "PhoneNumber",
  "User Content → Emails or Text Messages": "EmailsOrTextMessages",
  "User Content → Other User Content": "OtherUserContent",
  "User Content → Photos or Videos": "PhotosorVideos",
  "User Content → Customer Support": "CustomerSupport",
  "Identifiers → User ID": "UserID",
  "Identifiers → Device ID": "DeviceID",
  "Purchases → Purchase History": "PurchaseHistory",
  "Diagnostics → Crash Data": "CrashData",
  "Other Data → Other Data Types": "OtherDataTypes",
  "Location → Coarse Location": "CoarseLocation",
};

/** §2's rows that are collected: { type, linked }. */
function section2(): Map<string, boolean> {
  const start = doc.indexOf("## 2. Apple");
  const end = doc.indexOf("\n## 3.", start);
  expect(start).toBeGreaterThan(-1);
  const rows = doc.slice(start, end).split("\n").filter((l) => l.startsWith("| ") && l.includes("→"));
  const out = new Map<string, boolean>();
  for (const r of rows) {
    const [name, collected, linked] = r.split("|").slice(1, 4).map((c) => c.trim());
    if (!/^\**yes/i.test(collected)) continue;                       // "Yes", "Yes (optional)", "**Yes, for now**"
    const key = KEY[name];
    if (!key) throw new Error(`§2 row without a manifest key in this test: ${name}`);
    out.set(key, /^\**yes/i.test(linked));
  }
  return out;
}
const declared = new Map<string, boolean>(
  manifest.NSPrivacyCollectedDataTypes.map((t: Record<string, unknown>) =>
    [String(t.NSPrivacyCollectedDataType).replace("NSPrivacyCollectedDataType", ""), t.NSPrivacyCollectedDataTypeLinked === true]));

it("declares exactly the data types §2 says are collected, with the same 'linked to the user'", () => {
  const want = section2();
  expect(want.size).toBe(13);   // 13 since B3 (2 Dec): Photos or Videos, for the optional profile picture
  expect(Object.fromEntries(declared)).toEqual(Object.fromEntries(want));
});

it("game chat is Emails or Text Messages; notes and reports stay Other User Content (1 Dec)", () => {
  expect(declared.get("EmailsOrTextMessages")).toBe(true);
  expect(declared.get("OtherUserContent")).toBe(true);
  expect(doc).toMatch(/User Content → Emails or Text Messages \| Yes \| Yes \| App Functionality \| game chat/);
});

it("Device ID: collected, NOT linked for the push-OFF 0.8.0 binary (expo-updates client ID, Sentry installation ID; decision P-PRIV, Main #374 §2a); linked from the build that turns push on", () => {
  expect(declared.get("DeviceID")).toBe(false);
  expect(doc).toMatch(/Identifiers → Device ID \| \*\*Yes\*\* \| \*\*Proposed: No for the push-OFF 0\.8\.0 binary/);
  expect(doc).toMatch(/push_devices\.profile_id/);   // the push-ON build's linkage stays documented
  const device = manifest.NSPrivacyCollectedDataTypes.find((t: { NSPrivacyCollectedDataType: string }) => t.NSPrivacyCollectedDataType === "NSPrivacyCollectedDataTypeDeviceID");
  expect(device.NSPrivacyCollectedDataTypePurposes).toEqual(["NSPrivacyCollectedDataTypePurposeAppFunctionality", "NSPrivacyCollectedDataTypePurposeAnalytics"]);
});

it("nothing is used for tracking; every purpose is App Functionality (Device ID adds Analytics: Expo's update client ID); no tracking domains", () => {
  expect(manifest.NSPrivacyTracking).toBe(false);
  expect(manifest.NSPrivacyTrackingDomains).toEqual([]);
  for (const t of manifest.NSPrivacyCollectedDataTypes) {
    expect(t.NSPrivacyCollectedDataTypeTracking).toBe(false);
    if (t.NSPrivacyCollectedDataType === "NSPrivacyCollectedDataTypeDeviceID") continue;   // checked above
    expect(t.NSPrivacyCollectedDataTypePurposes).toEqual(["NSPrivacyCollectedDataTypePurposeAppFunctionality"]);
  }
});

it("the required-reason API declarations are unchanged", () => {
  const got = manifest.NSPrivacyAccessedAPITypes
    .map((t: { NSPrivacyAccessedAPIType: string; NSPrivacyAccessedAPITypeReasons: string[] }) =>
      `${t.NSPrivacyAccessedAPIType.replace("NSPrivacyAccessedAPICategory", "")}:${t.NSPrivacyAccessedAPITypeReasons.join(",")}`)
    .sort();
  expect(got).toEqual(["DiskSpace:E174.1", "FileTimestamp:C617.1", "SystemBootTime:35F9.1", "UserDefaults:CA92.1"]);
});

it("B3: the optional profile picture is declared as Photos or Videos, linked to the user, not tracking", () => {
  expect(declared.get("PhotosorVideos")).toBe(true);
  expect(doc).toMatch(/User Content → Photos or Videos \| Yes \(optional\) \| Yes \| App Functionality \| optional profile picture/);
  expect(doc).toMatch(/Photos and videos → Photos \| Yes \| \*\*Yes\*\* \(only if you add a profile picture\)/);
});
