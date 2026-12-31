// Synthetic .mobileprovision files for tests (WS2, 10 Dec). Self-signed test certificates made with openssl; the keys
// live only in a temp dir removed at exit. No Apple data.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "prof-"));
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
function cert(serialHex) {
  const out = path.join(dir, `${serialHex}.der`);
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(dir, `${serialHex}.key`), "-subj", "/CN=MatchSlot test",
    "-set_serial", `0x${serialHex}`, "-days", "2", "-outform", "DER", "-out", out], { stdio: "ignore" });
  return readFileSync(out);
}
export const CERT_A = cert("1A2B3C4D"), CERT_B = cert("5E6F7081");

export const TEAM = "28GH75WDR6", STG = "app.matchslot.mobile.staging", LIVE = "app.matchslot.mobile";
export const IPHONE = "00008030-0018188A2E90402E";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
function xml(v) {
  if (v === true) return "<true/>";
  if (v === false) return "<false/>";
  if (v instanceof Date) return `<date>${v.toISOString().replace(/\.\d+Z$/, "Z")}</date>`;
  if (Buffer.isBuffer(v)) return `<data>${v.toString("base64").replace(/(.{60})/g, "$1\n")}</data>`;
  if (Array.isArray(v)) return `<array>${v.map(xml).join("")}</array>`;
  if (typeof v === "number") return `<integer>${v}</integer>`;
  if (v && typeof v === "object") return `<dict>${Object.entries(v).map(([k, x]) => `<key>${esc(k)}</key>${xml(x)}`).join("")}</dict>`;
  return `<string>${esc(v)}</string>`;
}
export const DAY = 864e5, NOW = new Date("2026-12-10T12:00:00Z");
export function profile(over = {}) {
  const { entitlements, ...rest } = over;
  const p = {
    AppIDName: "MatchSlot Staging", Name: "*[expo] app.matchslot.mobile.staging AdHoc 1", TeamIdentifier: [TEAM], TeamName: "Paul Saad",
    CreationDate: new Date(NOW - DAY), ExpirationDate: new Date(+NOW + 300 * DAY), Platform: ["iOS"],
    DeveloperCertificates: [CERT_A], ProvisionedDevices: [IPHONE],
    Entitlements: { "application-identifier": `${TEAM}.${STG}`, "com.apple.developer.team-identifier": TEAM, "get-task-allow": false,
      "keychain-access-groups": [`${TEAM}.*`], "aps-environment": "production", "com.apple.developer.applesignin": ["Default"], ...entitlements },
    ...rest,
  };
  for (const k of Object.keys(p)) if (p[k] == null) delete p[k];
  for (const k of Object.keys(p.Entitlements)) if (p.Entitlements[k] == null) delete p.Entitlements[k];
  const plist = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">${xml(p)}</plist>`;
  // CMS envelope stand-in: binary bytes around the plist, as in a real .mobileprovision.
  return Buffer.concat([Buffer.from([0x30, 0x82, 0x2a, 0x10, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02, 0xa0]), Buffer.from(plist, "utf8"), Buffer.from([0xa0, 0x82, 0x0b, 0x00, 0x30, 0x82])]);
}

// CLI: node profile-fixture.mjs '<json overrides>' → base64 of the profile; second arg "serial" prints CERT_A's serial.
if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  if (process.argv[2] === "serial") process.stdout.write("1A2B3C4D");
  else {
    const over = JSON.parse(process.argv[2] || "{}", (k, v) => (k === "ExpirationDate" ? new Date(v) : v));
    process.stdout.write(profile(over).toString("base64"));
  }
}
