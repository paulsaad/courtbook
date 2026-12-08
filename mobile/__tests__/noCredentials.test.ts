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
  for (const name of ["google-services.json", "google-services-live.json", "GoogleService-Info.plist", "matchslot-push-staging-service-account.json", "x-firebase-adminsdk-1.json", "AuthKey_T4VCL5CQXQ.p8"]) {
    let ignored = true;
    try { execFileSync("git", ["check-ignore", "-q", name], { cwd: root }); } catch { ignored = false; }
    expect([name, ignored]).toEqual([name, true]);
  }
});
