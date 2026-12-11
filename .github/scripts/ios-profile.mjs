// WS2 (10 Dec, after iOS build #22): read an Apple provisioning profile (.mobileprovision) and check it against what
// the app needs, before a paid cloud build starts.
//
// #22 failed in Xcode after ~15 minutes because the EAS-stored ad hoc profile predated the Push Notifications
// capability. The workflow builds non-interactively, so EAS skips Apple-side validation ("Skipping Provisioning Profile
// validation on Apple Servers because we aren't authenticated"). The profile itself carries everything needed to
// catch that locally: its Entitlements, TeamIdentifier, ExpirationDate, ProvisionedDevices and DeveloperCertificates.
//
// A .mobileprovision is a CMS (PKCS#7) signed message whose content is a plain XML plist. The signature is NOT verified
// here (that needs Apple's chain and proves nothing extra for this purpose: EAS fetched it from Apple, and Xcode
// verifies it at build time); only the embedded plist is read. Nothing is printed except the summary fields below:
// never the profile bytes, the certificates or anything secret. A profile holds no private key.
import { X509Certificate } from "node:crypto";

export class ProfileError extends Error {
  constructor(code, message) { super(message); this.name = "ProfileError"; this.code = code; }
}

// --- minimal XML plist reader (dict, array, key, string, date, data, integer, real, true, false) -------------------
function decodeXml(s) {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}
export function parsePlist(xml) {
  const tokens = [];
  const re = /<(\/?)([a-zA-Z]+)(\s*\/)?>([^<]*)/g;
  const start = xml.indexOf("<plist");
  if (start < 0) throw new ProfileError("malformed", "the profile has no property list");
  const body = xml.slice(xml.indexOf(">", start) + 1, xml.lastIndexOf("</plist>"));
  let m;
  while ((m = re.exec(body))) tokens.push({ close: m[1] === "/", name: m[2], empty: !!m[3], text: m[4] });
  let i = 0;
  function value() {
    const t = tokens[i++];
    if (!t || t.close) throw new ProfileError("malformed", "the profile's property list is malformed");
    switch (t.name) {
      case "dict": {
        const o = {};
        if (t.empty) return o;
        for (;;) {
          const k = tokens[i];
          if (!k) throw new ProfileError("malformed", "unterminated dict in the profile");
          if (k.close && k.name === "dict") { i++; return o; }
          if (k.name !== "key" || k.close) throw new ProfileError("malformed", "a dict entry without a key in the profile");
          i++;
          const keyText = decodeXml(k.text); i++;   // skip </key>
          o[keyText] = value();
        }
      }
      case "array": {
        const a = [];
        if (t.empty) return a;
        for (;;) {
          const k = tokens[i];
          if (!k) throw new ProfileError("malformed", "unterminated array in the profile");
          if (k.close && k.name === "array") { i++; return a; }
          a.push(value());
        }
      }
      case "true": return true;
      case "false": return false;
      case "string": case "date": case "data": case "integer": case "real": {
        if (t.empty) return t.name === "string" ? "" : null;
        const text = decodeXml(t.text); i++;          // skip the closing tag
        if (t.name === "date") return new Date(text.trim());
        if (t.name === "data") return Buffer.from(text.replace(/\s+/g, ""), "base64");
        if (t.name === "integer" || t.name === "real") return Number(text.trim());
        return text;
      }
      default: throw new ProfileError("malformed", `unexpected <${t.name}> in the profile`);
    }
  }
  return value();
}

export function readProfile(bytes) {
  if (!bytes || !bytes.length) throw new ProfileError("missing", "no provisioning profile content");
  const text = Buffer.from(bytes).toString("latin1");
  const a = text.indexOf("<?xml"), b = text.indexOf("</plist>");
  if (a < 0 || b < 0 || b < a) throw new ProfileError("malformed", "the provisioning profile does not contain a property list (not a .mobileprovision)");
  const plist = parsePlist(Buffer.from(text.slice(a, b + 8), "latin1").toString("utf8"));
  if (!plist || typeof plist !== "object" || !plist.Entitlements) throw new ProfileError("malformed", "the provisioning profile has no Entitlements");
  return plist;
}

const certSerials = (plist) => (plist.DeveloperCertificates || []).map((der) => {
  try { return new X509Certificate(der).serialNumber.toUpperCase().replace(/^0+/, ""); } catch { return null; }
}).filter(Boolean);

// expect: { bundleId, teamId, distribution: "AD_HOC"|"APP_STORE", certificateSerial?, devices?: [udid...],
//           requiredEntitlements: { key: valueOrTrue }, otherBundleIds?: [...], now?: Date, warnDays?: number }
export function checkIosProfile(bytes, expect) {
  const problems = [];
  const warnings = [];
  const p = readProfile(bytes);
  const now = expect.now ?? new Date();
  const ent = p.Entitlements;
  const team = Array.isArray(p.TeamIdentifier) ? p.TeamIdentifier[0] : undefined;
  const appId = typeof ent["application-identifier"] === "string" ? ent["application-identifier"] : "";
  const profileBundle = appId.includes(".") ? appId.slice(appId.indexOf(".") + 1) : "";

  if (team !== expect.teamId) problems.push(["team", `the profile belongs to team ${team ?? "(none)"}, not ${expect.teamId}`]);
  if (profileBundle !== expect.bundleId) {
    const other = (expect.otherBundleIds || []).includes(profileBundle);
    problems.push([other ? "wrong-variant" : "bundle",
      other ? `the profile is for the other MatchSlot app (${profileBundle}), not ${expect.bundleId}`
        : `the profile is for ${profileBundle || "(no bundle identifier)"}, not ${expect.bundleId}`]);
  } else if (appId !== `${team}.${expect.bundleId}`) {
    problems.push(["bundle", `the profile's application identifier does not match team ${team}`]);
  }
  const exp = p.ExpirationDate instanceof Date ? p.ExpirationDate : null;
  if (!exp || Number.isNaN(exp.getTime())) problems.push(["expiry", "the profile has no readable expiration date"]);
  else if (exp <= now) problems.push(["expired", `the profile expired on ${exp.toISOString().slice(0, 10)}`]);
  else if (exp - now < (expect.warnDays ?? 14) * 864e5) warnings.push(`the profile expires on ${exp.toISOString().slice(0, 10)}`);

  const devices = Array.isArray(p.ProvisionedDevices) ? p.ProvisionedDevices : null;
  const kind = p.ProvisionsAllDevices ? "ENTERPRISE" : devices ? (ent["get-task-allow"] ? "DEVELOPMENT" : "AD_HOC") : "APP_STORE";
  if (kind !== expect.distribution) problems.push(["distribution", `the profile is ${kind}, the build needs ${expect.distribution}`]);
  if (expect.distribution === "AD_HOC") {
    if (!devices || devices.length === 0) problems.push(["devices", "the ad hoc profile lists no devices"]);
    for (const d of expect.devices || []) if (!devices || !devices.includes(d)) problems.push(["devices", `a device registered for this app in EAS is not in the profile (…${String(d).slice(-4)})`]);
  }

  const serials = certSerials(p);
  if (!serials.length) problems.push(["certificate", "the profile names no readable signing certificate"]);
  else if (expect.certificateSerial && !serials.includes(String(expect.certificateSerial).toUpperCase().replace(/^0+/, ""))) {
    problems.push(["certificate", "the distribution certificate stored in EAS is not one of the profile's certificates"]);
  }

  for (const [key, want] of Object.entries(expect.requiredEntitlements || {})) {
    if (!(key in ent)) {
      const capability = { "aps-environment": "Push Notifications", "com.apple.developer.applesignin": "Sign In with Apple" }[key] ?? key;
      problems.push(["entitlement", `the profile does not include ${key} (${capability} capability)`]);
    } else if (Array.isArray(want) && !(Array.isArray(ent[key]) && want.every((w) => ent[key].includes(w)))) {
      problems.push(["entitlement", `the profile's ${key} does not allow ${want.join(", ")}`]);
    }
  }
  return {
    ok: problems.length === 0,
    problems, warnings,
    summary: { name: typeof p.Name === "string" ? p.Name : "(unnamed)", team, bundle: profileBundle, kind,
      expires: exp && !Number.isNaN(exp.getTime()) ? exp.toISOString().slice(0, 10) : null,
      devices: devices ? devices.length : 0, certificates: serials.length,
      entitlements: Object.keys(ent).filter((k) => !["application-identifier", "com.apple.developer.team-identifier", "keychain-access-groups", "get-task-allow"].includes(k)).sort() },
  };
}

// What to tell Paul when the profile does not fit (the fix that worked for #22).
export const FIX_HINT = "Fix: on developer.apple.com enable the missing capability on the App ID, then regenerate the profile with "
  + "`npx eas-cli credentials --platform ios` (build profile of this app, Apple sign-in, reuse the distribution certificate, "
  + "keep the registered devices). Nothing was built.";
