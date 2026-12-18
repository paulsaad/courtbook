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
  expect(want.size).toBe(13);   // 18 Dec: Photos or Videos back (photos on); WS17 had 12 while uploads were off
  expect(Object.fromEntries(declared)).toEqual(Object.fromEntries(want));
});

it("game chat is Emails or Text Messages; notes and reports stay Other User Content (1 Dec)", () => {
  expect(declared.get("EmailsOrTextMessages")).toBe(true);
  expect(declared.get("OtherUserContent")).toBe(true);
  expect(doc).toMatch(/User Content → Emails or Text Messages \| Yes \| Yes \| App Functionality \| game chat/);
});

it("Device ID: collected and LINKED from the next native build, which carries push (push token stored with the account; 18 Dec, WS17); the push-OFF 0.8.0 answer stays recorded", () => {
  expect(declared.get("DeviceID")).toBe(true);
  expect(doc).toMatch(/Identifiers → Device ID \| \*\*Yes\*\* \| \*\*Yes from the next native build \(push on/);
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

it("18 Dec: profile photos on in the next native build: Photos or Videos declared everywhere (Apple manifest, Apple answers, Google Data safety), linked, optional, App Functionality", () => {
  expect(declared.get("PhotosorVideos")).toBe(true);
  const photos = manifest.NSPrivacyCollectedDataTypes.find((t: { NSPrivacyCollectedDataType: string }) => t.NSPrivacyCollectedDataType === "NSPrivacyCollectedDataTypePhotosorVideos");
  expect(photos.NSPrivacyCollectedDataTypeTracking).toBe(false);
  expect(photos.NSPrivacyCollectedDataTypePurposes).toEqual(["NSPrivacyCollectedDataTypePurposeAppFunctionality"]);
  expect(doc).toMatch(/User Content → Photos or Videos \| Yes \(optional\) \| Yes \| App Functionality/);
  expect(doc).toMatch(/Photos and videos → Photos \| Yes .*\| \*\*Yes\*\* \(only if you add a profile photo\) \| App functionality/);
});
