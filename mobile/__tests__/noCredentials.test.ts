/**
 * WS3/WS10 (7 Dec): no private credential can be committed or shipped. Every file under mobile/ that Git tracks or would
 * upload (untracked but not ignored: 8 Dec, an integration overlay adds files untracked, and an EAS upload includes
 * them) is scanned for:
 * a PEM private key, a Google service-account key (FCM sending credential), an Apple .p8 key, and a Firebase client
 * file. The .gitignore patterns that keep them out are checked too.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "..");
const tracked = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
const PEM = new RegExp(["-----BEGIN", "(?:RSA |EC |ENCRYPTED )?PRIVATE KEY-----"].join(" "));
const SA = /"type"\s*:\s*"service_account"/;

test("no tracked file holds a private key or a service-account key", () => {
  const hits: string[] = [];
  for (const f of tracked) {
    const p = path.join(root, f);
    if (!fs.existsSync(p) || fs.statSync(p).size > 2_000_000) continue;
    const t = fs.readFileSync(p, "utf8");
    if (PEM.test(t) || SA.test(t)) hits.push(f);
  }
  // test fixtures build their fake key strings at run time, so even they never contain one
  expect(hits).toEqual([]);
});

test("no tracked Firebase client file, service-account file or Apple key file", () => {
  const bad = tracked.filter((f) => /(^|\/)(google-services[^/]*\.json|GoogleService-Info[^/]*\.plist|[^/]*service-account[^/]*\.json|[^/]*firebase-adminsdk[^/]*\.json|AuthKey_[^/]*\.p8|[^/]*\.p8)$/.test(f));
  expect(bad).toEqual([]);
});

test("the ignore rules cover them (a stray file in the folder cannot be added by accident)", () => {
  for (const name of ["google-services.json", "google-services-live.json", "GoogleService-Info.plist", "matchslot-push-staging-service-account.json", "x-firebase-adminsdk-1.json", "AuthKey_T4VCL5CQXQ.p8",
    // WS14: EAS local credentials, signing material and env files
    "credentials.json", "credentials/android/keystore.jks", "release.keystore", "upload.jks", "dist.p12", "ios.cer", "a.mobileprovision", ".env", ".env.production", ".env.local", "secret.pem"]) {
    let ignored = true;
    try { execFileSync("git", ["check-ignore", "-q", name], { cwd: root }); } catch { ignored = false; }
    expect([name, ignored]).toEqual([name, true]);
  }
});


// WS14 (8 Dec). EAS uploads the project folder minus what .gitignore (or, if present, .easignore INSTEAD of it) excludes.
const SA_ROLE = /eyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}/g;
function privilegedJwt(text: string): boolean {
  for (const m of text.matchAll(SA_ROLE)) {
    try { const role = JSON.parse(Buffer.from(m[1], "base64url").toString("utf8")).role; if (role && role !== "anon" && role !== "authenticated") return true; } catch { /* not a JWT */ }
  }
  return false;
}

test("no uploadable file holds a Supabase service-role (or any privileged) JWT", () => {
  const hits: string[] = [];
  for (const f of tracked) {
    const p = path.join(root, f);
    if (!fs.existsSync(p) || fs.statSync(p).size > 2_000_000) continue;
    if (privilegedJwt(fs.readFileSync(p, "utf8"))) hits.push(f);
  }
  expect(hits).toEqual([]);
});

test("deliberate-fault controls: each detector catches a planted credential built at run time (never written to disk)", () => {
  const b = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const fakeJwt = (role: string) => [b({ alg: "HS256", typ: "JWT" }), b({ role, iss: "supabase" }), "x".repeat(43)].join(".");
  expect(privilegedJwt(`const k = "${fakeJwt("service_role")}";`)).toBe(true);
  expect(privilegedJwt(`const k = "${fakeJwt("anon")}";`)).toBe(false);
  expect(PEM.test(["-----BEGIN", "PRIVATE KEY-----"].join(" "))).toBe(true);
  expect(SA.test(JSON.stringify({ type: ["service", "account"].join("_") }))).toBe(true);
});

test("if a .easignore is ever added, it repeats every sensitive rule (EAS would otherwise stop reading .gitignore)", () => {
  const easignore = path.join(root, ".easignore");
  if (!fs.existsSync(easignore)) return;   // today: none; .gitignore governs the upload
  const rules = fs.readFileSync(easignore, "utf8");
  for (const r of [".env*", "*.p8", "*.p12", "*.jks", "*.keystore", "credentials.json", "google-services*.json", "GoogleService-Info*.plist", "*service-account*.json", "*.pem"]) expect([r, rules.includes(r)]).toEqual([r, true]);
});
