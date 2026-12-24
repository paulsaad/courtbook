// Before spending a build: are the signing credentials for this app in EAS?
// Reads EAS (read only) with EXPO_TOKEN and prints what it finds for both platforms, without any
// secret: Android keystore type, alias and creation date; iOS distribution type, certificate expiry,
// provisioning profile expiry and how many devices it holds. Fails if the platform being built has
// none, so a missing key stops the run here instead of in the build.
// Review 30 Nov: an iOS pilot build is an App Store / TestFlight build, so it needs App Store distribution
// credentials that are valid now: an APP_STORE build credential whose certificate and provisioning profile have not
// expired and whose profile Apple marks ACTIVE. Ad hoc or development credentials (the test-phone
// builds) do not count. Missing, expired or the wrong kind: refused here, before a build is spent.
// Usage: node eas-credentials-check.mjs <bundle-id> <android|ios> [live|pilot|staging|closedtest]
// (closedtest: the live package on the staging database; Android is signed with the live app's upload key, one signing line
// on Play; iOS (18 Dec, TestFlight) with the live app's App Store credentials, like pilot)
const [bundleId, platform, appName = ""] = process.argv.slice(2);
const token = process.env.EXPO_TOKEN;
if (!bundleId || !["android", "ios"].includes(platform) || !["", "live", "pilot", "staging", "closedtest"].includes(appName) || !token) {
  console.error("usage: eas-credentials-check.mjs <bundle-id> <android|ios> [live|pilot|staging|closedtest] (EXPO_TOKEN set)");
  process.exit(2);
}

const query = `query($fullName: String!, $appId: String!) {
  app { byFullName(fullName: $fullName) {
    androidAppCredentials(filter: { applicationIdentifier: $appId }) {
      applicationIdentifier
      androidAppBuildCredentialsList { name isDefault androidKeystore { type keyAlias createdAt sha256CertificateFingerprint } }
    }
    iosAppCredentials {
      appleAppIdentifier { bundleIdentifier }
      iosAppBuildCredentialsList {
        iosDistributionType
        distributionCertificate { validityNotAfter serialNumber }
        provisioningProfile { expiration status developerPortalIdentifier provisioningProfile appleDevices { id identifier } }
      }
    }
  } }
}`;

import { readFileSync } from "node:fs";
import { checkIosProfile, ProfileError, FIX_HINT } from "./ios-profile.mjs";

const res = await fetch("https://api.expo.dev/graphql", {
  method: "POST",
  headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
  body: JSON.stringify({ query, variables: { fullName: "@paulsaad/courtbook", appId: bundleId } }),
});
const body = await res.json();
if (body.errors) {
  console.error("EAS query failed:", JSON.stringify(body.errors).slice(0, 800));
  process.exit(1);
}
const app = body.data.app.byFullName;

// 24 Dec (Aux's review): every set, INCLUDING one with no keystore yet, decides which set EAS would use; a set with no
// keystore is never silently skipped (EAS could then create a new key for it).
const androidAll = (app.androidAppCredentials ?? [])
  .filter((c) => c.applicationIdentifier === bundleId)
  .flatMap((c) => c.androidAppBuildCredentialsList ?? []);
const android = androidAll.filter((b) => b.androidKeystore);
// 11 Dec review: every credential set for the bundle, INCLUDING incomplete ones. eas-cli picks
// iosAppCredentials[0].iosAppBuildCredentialsList[0] for the distribution type (IosAppBuildCredentialsQuery,
// eas-cli 28.2.0); dropping incomplete sets first could hide the very set EAS would take.
const iosApps = (app.iosAppCredentials ?? []).filter((c) => c.appleAppIdentifier?.bundleIdentifier === bundleId);
const iosAll = iosApps.flatMap((c) => c.iosAppBuildCredentialsList ?? []);
const ios = iosAll.filter((b) => b.distributionCertificate && b.provisioningProfile);

console.log(`Signing credentials in EAS for ${bundleId}:`);
for (const b of android)
  console.log(`  android: keystore ${b.androidKeystore.type}, alias set: ${!!b.androidKeystore.keyAlias}, created ${b.androidKeystore.createdAt}${b.isDefault ? " (default)" : ""}`);
if (!android.length) console.log("  android: none");
for (const b of ios)
  console.log(`  ios: ${b.iosDistributionType}, certificate valid until ${b.distributionCertificate.validityNotAfter}, profile ${b.provisioningProfile.status ?? "?"} until ${b.provisioningProfile.expiration}, ${b.provisioningProfile.appleDevices?.length ?? 0} device(s)`);
if (!ios.length) console.log("  ios: none");

if ((platform === "android" ? android : iosAll).length === 0) {
  console.log(`::error::No ${platform} signing credentials in EAS for ${bundleId}. Nothing was built.`);
  process.exit(1);
}

// WS9 (24 Dec): the live package (live, pilot, closedtest) is signed with ONE upload key, the one Play knows: Paul
// confirmed its certificate on 22 Dec (expo.dev "Build Credentials GxONz1HLpq", SHA-256 B6:20:…:DA:ED; c6 review). EAS
// signs with the package's default Android build credentials (with a single set, that one); their certificate
// fingerprint is public, not a secret. Any other key, an ambiguous choice, or no fingerprint: refused before a build is
// spent, because Play would reject the upload (or, worse, a new key would have to be registered). The staging package
// must never be signed with the live key.
const LIVE_UPLOAD_SHA256 = "B6207E4832B5279284C41B7FF410CFA01ADDAF49D048A1DBE0B48A66963BDAED";
const fp = (s) => (typeof s === "string" ? s.replace(/[^0-9a-f]/gi, "").toUpperCase() : "");
if (platform === "android" && appName) {
  const defaults = androidAll.filter((b) => b.isDefault);
  const used = defaults.length === 1 ? defaults[0] : defaults.length === 0 && androidAll.length === 1 ? androidAll[0] : null;
  if (!used) {
    console.log(`::error::${androidAll.length} Android credential sets for ${bundleId} and ${defaults.length} marked default: which key EAS would sign with is ambiguous. Keep one default (expo.dev → the app → Credentials). Nothing was built.`);
    process.exit(1);
  }
  if (!used.androidKeystore) {
    console.log(`::error::The Android credential set EAS would use for ${bundleId}${used.name ? ` ("${used.name}")` : ""} has no keystore. EAS could create a new key, which Play would refuse. Nothing was built.`);
    process.exit(1);
  }
  const got = fp(used.androidKeystore?.sha256CertificateFingerprint);
  if (["live", "pilot", "closedtest"].includes(appName) && got !== LIVE_UPLOAD_SHA256) {
    console.log(`::error::The Android key EAS would sign ${bundleId} with has certificate SHA-256 ${got || "unknown"}, not the Play upload key B6:20:…:DA:ED. Play would refuse this build. Nothing was built.`);
    process.exit(1);
  }
  if (appName === "staging" && got === LIVE_UPLOAD_SHA256) {
    console.log(`::error::The staging package ${bundleId} would be signed with the LIVE upload key. Nothing was built.`);
    process.exit(1);
  }
  console.log(`Android ${appName}: signing certificate ${got.slice(0, 4)}…${got.slice(-4)}${["live", "pilot", "closedtest"].includes(appName) ? " = the Play upload key" : ""}.`);
}

// Expo reports a provisioning profile's status in lower case ("active", seen in run #25, 15 Dec); the check accepts
// that value in either case and nothing else (expired, invalid, empty, padded or missing: refused).
const profileActive = (status) => typeof status === "string" && status.toLowerCase() === "active";

if (platform === "ios" && (appName === "pilot" || appName === "closedtest")) {
  const now = Date.now();
  const valid = (d) => typeof d === "string" && Number.isFinite(Date.parse(d)) && Date.parse(d) > now;
  const appStore = ios.filter((b) => b.iosDistributionType === "APP_STORE");
  const usable = appStore.filter((b) => valid(b.distributionCertificate.validityNotAfter) && valid(b.provisioningProfile.expiration)
    && profileActive(b.provisioningProfile.status));
  if (usable.length === 0) {
    const why = appStore.length === 0
      ? `none of type APP_STORE (found: ${[...new Set(ios.map((b) => b.iosDistributionType))].join(", ")})`
      : "the APP_STORE certificate or provisioning profile has expired or is not active";
    console.log(`::error::The iOS ${appName} (App Store / TestFlight) build needs valid App Store distribution credentials in EAS for ${bundleId}: ${why}. Nothing was built.`);
    process.exit(1);
  }
  console.log(`iOS ${appName}: App Store distribution credentials valid (${usable.length}).`);
}

// WS2 (10 Dec, after #22): the profile EAS will sign with must already carry what the app needs. Applies to the named
// apps on iOS; the required entitlements come from the app's resolved config (mobile/scripts/ios-entitlements.mjs),
// written by the workflow to IOS_REQUIRED_ENTITLEMENTS_FILE. Missing file → refused (never "no requirement").
if (platform === "ios" && appName) {
  const TEAM = "28GH75WDR6";
  const BUNDLES = { live: "app.matchslot.mobile", pilot: "app.matchslot.mobile", closedtest: "app.matchslot.mobile", staging: "app.matchslot.mobile.staging" };
  // The distribution EAS will sign for comes from the profile in eas.json (internal → AD_HOC, store/absent → APP_STORE),
  // not from this script's idea of the app (review 10 Dec: check the profile EAS will actually use).
  const PROFILE_OF = { live: "preview", pilot: "pilot", closedtest: "closedtest", staging: "staging" };
  let distribution;
  try {
    const eas = JSON.parse(readFileSync(new URL("../../mobile/eas.json", import.meta.url), "utf8"));
    const prof = eas.build?.[PROFILE_OF[appName]];
    const d = prof?.ios?.distribution ?? prof?.distribution ?? "store";
    distribution = { internal: "AD_HOC", store: "APP_STORE" }[d];
    if (!prof || !distribution) throw new Error(`profile ${PROFILE_OF[appName]} distribution ${d}`);
  } catch (e) { console.log(`::error::Could not tell which iOS distribution EAS will use for ${appName} (${e.message}). Nothing was built.`); process.exit(1); }
  let required;
  try { required = JSON.parse(readFileSync(process.env.IOS_REQUIRED_ENTITLEMENTS_FILE ?? "", "utf8")); }
  catch { console.log("::error::The app's required iOS entitlements were not computed (IOS_REQUIRED_ENTITLEMENTS_FILE). Nothing was built."); process.exit(1); }
  if (BUNDLES[appName] !== bundleId) { console.log(`::error::App ${appName} is ${BUNDLES[appName]}, not ${bundleId}. Nothing was built.`); process.exit(1); }
  // EAS keeps one set of build credentials per distribution type for an app; the build signs with exactly that set.
  // Zero is missing; more than one is ambiguous (which one EAS picks cannot be told from here): both refused.
  if (iosApps.length > 1) { console.log(`::error::${iosApps.length} iOS app credential records in EAS for ${bundleId}: which one the build would use is ambiguous. Nothing was built.`); process.exit(1); }
  const candidates = iosAll.filter((b) => b.iosDistributionType === distribution);
  if (!candidates.length) { console.log(`::error::No ${distribution} iOS credentials in EAS for ${bundleId}. ${FIX_HINT}`); process.exit(1); }
  if (candidates.length === 1 && !(candidates[0].distributionCertificate && candidates[0].provisioningProfile)) {
    console.log(`::error::The ${distribution} iOS credentials in EAS for ${bundleId} have no ${candidates[0].distributionCertificate ? "provisioning profile" : "distribution certificate"}. ${FIX_HINT}`); process.exit(1);
  }
  if (candidates.length > 1) { console.log(`::error::${candidates.length} sets of ${distribution} iOS credentials in EAS for ${bundleId}: which profile the build would use is ambiguous. Keep one (expo.dev → the app → Credentials). Nothing was built.`); process.exit(1); }
  let fits = 0;
  for (const b of candidates) {
    const pp = b.provisioningProfile;
    // what EAS itself records about the pair, in addition to the profile's own content
    const live = (d) => typeof d === "string" && Number.isFinite(Date.parse(d)) && Date.parse(d) > Date.now();
    if (!live(b.distributionCertificate.validityNotAfter)) { console.log(`::error::The ${distribution} distribution certificate for ${bundleId} has expired or has no validity date (${b.distributionCertificate.validityNotAfter ?? "none"}). ${FIX_HINT}`); continue; }
    if (!profileActive(pp.status)) { console.log(`::error::EAS says the ${distribution} provisioning profile for ${bundleId} is ${pp.status ?? "of unknown status"}, not ACTIVE. ${FIX_HINT}`); continue; }
    if (!live(pp.expiration)) { console.log(`::error::EAS says the ${distribution} provisioning profile for ${bundleId} expired (${pp.expiration ?? "no date"}). ${FIX_HINT}`); continue; }
    if (typeof pp.provisioningProfile !== "string" || !pp.provisioningProfile) {
      console.log(`::error::EAS returned no content for the ${distribution} provisioning profile of ${bundleId}; it cannot be checked. ${FIX_HINT}`);
      continue;
    }
    try {
      const r = checkIosProfile(Buffer.from(pp.provisioningProfile, "base64"), {
        bundleId, teamId: TEAM, distribution, certificateSerial: b.distributionCertificate.serialNumber,
        devices: (pp.appleDevices || []).map((d) => d.identifier).filter(Boolean),
        requiredEntitlements: required, otherBundleIds: Object.values(BUNDLES).filter((x) => x !== bundleId),
      });
      const s = r.summary;
      console.log(`  ios profile: ${s.kind}, team ${s.team}, ${s.bundle}, until ${s.expires}, ${s.devices} device(s), ${s.certificates} certificate(s), entitlements: ${s.entitlements.join(", ") || "(none)"}`);
      for (const w of r.warnings) console.log(`::warning::${w}`);
      if (r.ok) { fits++; continue; }
      for (const [, m] of r.problems) console.log(`::error::${bundleId} ${distribution} profile: ${m}.`);
    } catch (e) {
      if (!(e instanceof ProfileError)) throw e;
      console.log(`::error::${bundleId} ${distribution} profile could not be read: ${e.message}.`);
    }
  }
  if (!fits) { console.log(`::error::The ${distribution} provisioning profile EAS will use for ${bundleId} does not fit. ${FIX_HINT}`); process.exit(1); }
  console.log(`iOS profile check: ${distribution} profile fits ${bundleId} (entitlements: ${Object.keys(required).join(", ")}).`);
}
