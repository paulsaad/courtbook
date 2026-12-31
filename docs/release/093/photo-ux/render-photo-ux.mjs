// Before/after screenshots of the profile-photo flow, rendered from the app's own screens in Chrome (react-native-web),
// with faked server answers. Not a device: layout and wording only.
import { chromium } from "playwright-core";
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const ROOT = process.env.WEBOUT, SHOTS = process.env.SHOTS, TAG = process.env.TAG;
fs.mkdirSync(SHOTS, { recursive: true });
const server = http.createServer((req, res) => {
  let f = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(ROOT, "index.html");
  res.writeHead(200, { "content-type": f.endsWith(".js") ? "text/javascript" : f.endsWith(".ttf") ? "font/ttf" : "text/html" });
  fs.createReadStream(f).pipe(res);
}).listen(8102);
const user = { id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", role: "authenticated", email: "lea@courtbook.test", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const session = { access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user };
const AV = JSON.parse(fs.readFileSync("/tmp/avatars.json", "utf8"))["u-me"];
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const report = [];
for (const sc of [{ name: "first", photo: null, rules: false }, { name: "has-photo", photo: 5, rules: true }]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addInitScript((s) => { localStorage.setItem("sb-fakeproj-auth-token", JSON.stringify(s)); }, session);
  const page = await ctx.newPage();
  await page.route("https://fakeproj.supabase.co/**", (route) => {
    const u = route.request().url();
    if (u.includes("/auth/v1/user")) return route.fulfill({ json: user });
    const rpc = /\/rpc\/([a-z_]+)/.exec(u)?.[1];
    if (rpc === "my_photo") return route.fulfill({ json: [{ state: sc.photo ? "approved" : "none", approved_version: sc.photo, pending_version: null, declined_version: null }] });
    if (rpc === "my_photo_version") return route.fulfill({ json: sc.photo });
    if (rpc === "player_photo") return route.fulfill({ json: sc.photo ? [{ image: AV, version: 5 }] : [] });
    if (rpc === "photo_rules_accepted") return route.fulfill({ json: sc.rules });
    if (rpc === "accept_photo_rules") return route.fulfill({ json: null });
    if (rpc === "unread_notice_counts") return route.fulfill({ json: [{ notices: 0, messages: 0 }] });
    if (u.includes("/rest/v1/profiles")) return route.fulfill({ json: { id: user.id, name: "Lea Nassar", phone: null, sports: ["padel"], age_confirmed_at: "2026-01-01T00:00:00Z", rules_accepted_at: "2026-01-01T00:00:00Z" } });
    return route.fulfill({ json: [] });
  });
  page.on("dialog", (d) => { report.push(`${TAG} ${sc.name}: browser dialog "${d.message().slice(0, 60)}"`); d.dismiss(); });
  await page.goto("http://localhost:8102/profile");
  await page.getByTestId("profile-photo-open").waitFor({ timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.getByTestId("profile-photo-open").click();
  await page.getByTestId("photo-sheet").waitFor({ timeout: 10000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${SHOTS}/${TAG}-1-sheet-${sc.name}.png` });
  const chooser = page.waitForEvent("filechooser", { timeout: 8000 }).catch(() => null);
  await page.getByTestId("photo-choose").click();
  const fc = await chooser;
  if (fc) { await fc.setFiles("/tmp/test-photo.jpg"); }
  else report.push(`${TAG} ${sc.name}: no picker opened after the first tap`);
  const cropped = await page.getByTestId("photo-cropper").waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${SHOTS}/${TAG}-2-after-tap-${sc.name}.png` });
  report.push(`${TAG} ${sc.name}: picker ${fc ? "opened" : "NOT opened"}, crop screen ${cropped ? "shown" : "not shown"}`);
  await ctx.close();
}
console.log(report.join("\n"));
await browser.close(); server.close();
