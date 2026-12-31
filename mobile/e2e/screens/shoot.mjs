// Screen previews: every scene (scenes.mjs) at every device size, from the web build (build-web.sh) against the LOCAL
// test API, signed in with this run's local test tokens. Writes out/<device>/<scene>@<w>x<h>.png, a manifest and a
// contact sheet. Web previews are NOT device screenshots: store images must be captured on a simulator or phone
// (maestro/ flows) and reviewed before upload. Nothing here can reach staging or live (the API is checked below).
//   node mobile/e2e/screens/shoot.mjs [scene-id-filter]     (TOOLS=/tmp/rnw for playwright-core)
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { createHmac, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { scenes, devices } from "./scenes.mjs";
const require = createRequire(import.meta.url);
const { chromium } = require(path.join(process.env.TOOLS ?? "/tmp/rnw", "node_modules/playwright-core"));
const env = Object.fromEntries(fs.readFileSync("/tmp/courtbook-api/env", "utf8").trim().split("\n").map((l) => l.split(/=(.*)/s).slice(0, 2)));
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(env.API_URL ?? "") || !env.API_JWT_SECRET) throw new Error("no local test API; refusing");
const WEB = process.env.SHOTS_WEB ?? "/tmp/shots-web", OUT = process.env.SHOTS_OUT ?? path.join(path.dirname(new URL(import.meta.url).pathname), "out");
const only = process.argv[2] ? new RegExp(process.argv[2]) : null;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (claims) => { const now = Math.floor(Date.now() / 1000); const h = b64({ alg: "HS256", typ: "JWT" }), p = b64({ iat: now, exp: now + 3600, aud: "authenticated", ...claims });
  return `${h}.${p}.${createHmac("sha256", env.API_JWT_SECRET).update(`${h}.${p}`).digest("base64url")}`; };
const ANON = jwt({ role: "anon" });
const session = (id) => { const now = Math.floor(Date.now() / 1000);
  return { access_token: jwt({ sub: id, role: "authenticated", amr: [{ method: "otp", timestamp: now }], session_id: randomUUID() }), token_type: "bearer", expires_in: 3600, expires_at: now + 3600,
    refresh_token: "preview-no-refresh", user: { id, aud: "authenticated", role: "authenticated", phone: "", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } }; };
const server = http.createServer((req, res) => {
  let f = path.join(WEB, decodeURIComponent(req.url.split("?")[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { const html = f + ".html"; f = fs.existsSync(html) ? html : path.join(WEB, "index.html"); }
  res.writeHead(200, { "content-type": f.endsWith(".js") ? "text/javascript" : f.endsWith(".html") ? "text/html" : f.endsWith(".ttf") ? "font/ttf" : f.endsWith(".png") ? "image/png" : "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
}).listen(0);
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? undefined });
const manifest = [];
// SHOTS_DEVICES="android-phone,small-phone": only those sizes (default every size)
const onlyDevices = process.env.SHOTS_DEVICES ? new Set(process.env.SHOTS_DEVICES.split(",")) : null;
for (const d of devices.filter((x) => !onlyDevices || onlyDevices.has(x.id))) {
  fs.mkdirSync(path.join(OUT, d.id), { recursive: true });
  for (const s of scenes.filter((x) => !only || only.test(x.id))) {
    const ctx = await browser.newContext({ viewport: { width: d.w, height: d.h }, deviceScaleFactor: d.dpr, isMobile: true, hasTouch: true, locale: "en-GB", timezoneId: "Asia/Beirut" });
    // every request to the local API carries this run's tokens (the build has only a placeholder anon key)
    // deadNetwork (WS9/WS12, 8 Dec): the browser still says online, every request to the API fails (a dead Wi-Fi)
    await ctx.route(`${env.API_URL}/**`, (r) => { if (s.deadNetwork) { void r.abort("internetdisconnected"); return; } const h = { ...r.request().headers() };
      h.apikey = ANON; if (!h.authorization || /preview-anon/.test(h.authorization)) h.authorization = `Bearer ${ANON}`; r.continue({ headers: h }); });
    if (s.account) await ctx.addInitScript(([k, v]) => { localStorage.setItem(k, v); }, ["sb-127-auth-token", JSON.stringify(session(s.account))]);
    const page = await ctx.newPage(); const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    await page.goto(ORIGIN + s.route, { waitUntil: "networkidle", timeout: 30000 }).catch((e) => errors.push(`goto: ${e.message.slice(0, 120)}`));
    // settled: no loading line for 1 s (or 15 s at most)
    const t0 = Date.now(); let quiet = 0;
    while (Date.now() - t0 < 15000 && quiet < (s.deadNetwork ? 12 : 2)) { const busy = await page.evaluate(() => /Loading|Checking|Opening/.test(document.body.innerText)).catch(() => true); quiet = busy ? 0 : quiet + 1; await page.waitForTimeout(500); }
    const file = path.join(d.id, `${s.id}@${d.w * d.dpr}x${d.h * d.dpr}.png`);
    await page.screenshot({ path: path.join(OUT, file) });
    const text = (await page.evaluate(() => document.body.innerText).catch(() => "")).replace(/\s+/g, " ").slice(0, 160);
    manifest.push({ device: d.id, store: d.store, scene: s.id, title: s.title, storeCandidate: !!s.store, file, settledMs: Date.now() - t0, errors, text });
    console.log(`${d.id} ${s.id} ${errors.length ? "ERR " + errors[0] : "ok"} | ${text.slice(0, 90)}`);
    await ctx.close();
  }
}
await browser.close(); server.close();
fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify({ kind: "web preview (not device screenshots)", at: new Date().toISOString(), shots: manifest }, null, 2));
fs.writeFileSync(path.join(OUT, "index.html"), `<!doctype html><meta charset=utf-8><title>MatchSlot screen previews</title><style>body{font:14px system-ui;margin:16px}figure{display:inline-block;margin:8px;vertical-align:top;width:220px}img{width:220px;border:1px solid #ccc}</style><h1>Web previews, local data (not device screenshots)</h1>` +
  devices.map((d) => `<h2>${d.id}</h2>` + manifest.filter((m) => m.device === d.id).map((m) => `<figure><img src="${m.file}"><figcaption>${m.scene}${m.storeCandidate ? " ★" : ""}${m.errors.length ? " ⚠" : ""}</figcaption></figure>`).join("")).join(""));
console.log(`${manifest.length} previews in ${OUT}`);
