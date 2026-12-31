// WS5 (0.9.0 overnight): WEB PREVIEWS of the Courts map, from the web build (build-web.sh) against the LOCAL test API
// with e2e/screens/map-seed.sql loaded. On the web the map is the SCHEMATIC preview (components/ClubMap.web.tsx: no
// streets, no tiles); every image says so. These are NOT Android or iOS screenshots.
//   CHROME=/usr/bin/google-chrome node e2e/screens/shoot-map.mjs
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
import { createRequire } from "node:module";
import { createHmac, randomUUID } from "node:crypto";
const require = createRequire(import.meta.url);
const { chromium } = require(path.join(process.env.TOOLS ?? "/tmp/rnw", "node_modules/playwright-core"));
const env = Object.fromEntries(fs.readFileSync("/tmp/courtbook-api/env", "utf8").trim().split("\n").map((l) => l.split(/=(.*)/s).slice(0, 2)));
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(env.API_URL ?? "")) throw new Error("no local test API; refusing");
// signed in as the journeys' player A (e2e/journeys/seed.sql), with tokens made for the LOCAL API only (as shoot.mjs)
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (claims) => { const now = Math.floor(Date.now() / 1000); const h = b64({ alg: "HS256", typ: "JWT" }), p = b64({ iat: now, exp: now + 3600, aud: "authenticated", ...claims });
  return `${h}.${p}.${createHmac("sha256", env.API_JWT_SECRET).update(`${h}.${p}`).digest("base64url")}`; };
const ANON = jwt({ role: "anon" });
const A = "a0000000-0000-4000-8000-00000000000a";
const session = (id) => { const now = Math.floor(Date.now() / 1000);
  return { access_token: jwt({ sub: id, role: "authenticated", amr: [{ method: "otp", timestamp: now }], session_id: randomUUID() }), token_type: "bearer", expires_in: 3600, expires_at: now + 3600,
    refresh_token: "preview-no-refresh", user: { id, aud: "authenticated", role: "authenticated", phone: "", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } }; };
const WEB = "/tmp/shots-web", OUT = path.join(path.dirname(new URL(import.meta.url).pathname), "out-map");
const server = http.createServer((req, res) => {
  let f = path.join(WEB, decodeURIComponent(req.url.split("?")[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { const html = f + ".html"; f = fs.existsSync(html) ? html : path.join(WEB, "index.html"); }
  res.writeHead(200, { "content-type": f.endsWith(".js") ? "text/javascript" : f.endsWith(".html") ? "text/html" : f.endsWith(".ttf") ? "font/ttf" : f.endsWith(".png") ? "image/png" : "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
}).listen(0);
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const BEIRUT = { latitude: 33.8886, longitude: 35.4955 };
const allDevices = [{ id: "galaxy-a17", w: 412, h: 915, dpr: 2.625 }, { id: "iphone-11", w: 414, h: 896, dpr: 2 }, { id: "small-phone", w: 320, h: 568, dpr: 2 }];
const devices = process.env.MAP_DEVICES ? allDevices.filter((d) => process.env.MAP_DEVICES.split(",").includes(d.id)) : allDevices;
const settle = (p) => p.waitForTimeout(1200);
const tap = async (p, sel) => { await p.locator(sel).first().click({ timeout: 8000 }); await settle(p); };
const toMap = (p) => tap(p, '[role="tab"]:has-text("Map")');
const ONLY = process.env.MAP_SCENES ? new RegExp(process.env.MAP_SCENES) : null;
const scenes = [
  { id: "01-list", run: async () => {} },
  { id: "02-map", run: async (p) => toMap(p) },
  { id: "03-preview", run: async (p) => { await toMap(p); await tap(p, '[data-testid^="map-marker-"]:not([aria-label*="clubs here"])'); } },
  { id: "04-sport-tennis", run: async (p) => { await tap(p, 'text="Tennis"'); await toMap(p); } },
  { id: "05-nearby", geo: true, run: async (p) => { await tap(p, '[data-testid="near-me"]'); await toMap(p); } },
  { id: "06-cluster", run: async (p) => { await toMap(p); await tap(p, '[aria-label*="clubs here"]'); } },
  { id: "07-unavailable", run: async (p) => { await p.fill('[data-testid="courts-search-input"]', "Fully"); await p.press('[data-testid="courts-search-input"]', "Enter"); await settle(p); await toMap(p); await tap(p, '[aria-label^="Fully Booked Arena"]'); } },
  { id: "08-location-denied", denyGeo: true, run: async (p) => { await tap(p, '[data-testid="near-me"]'); await toMap(p); } },
  // the app retries a failed read a few times before saying so (React Query): wait past the retries
  { id: "09-locations-failed", failPoints: true, run: async (p) => { await toMap(p); await p.waitForTimeout(12000); } },
  // 12 Dec item 2: Near me turned on with the map ALREADY open recentres the open map
  { id: "11-near-me-on-open-map", geo: true, run: async (p) => { await toMap(p); await tap(p, '[data-testid="near-me"]'); } },
  { id: "12-offline", run: async (p) => { await toMap(p); await p.context().setOffline(true); await p.evaluate(() => window.dispatchEvent(new Event("offline"))); await settle(p); } },
  // 13 Dec: Map mode folds the filters; "Filters" opens the same controls
  { id: "13-filters-open", run: async (p) => { await toMap(p); await tap(p, '[data-testid="map-filters-toggle"]'); } },
  { id: "14-filters-changed-in-map", run: async (p) => { await toMap(p); await tap(p, '[data-testid="map-filters-toggle"]'); await tap(p, 'text="Tennis"'); await tap(p, '[data-testid="map-filters-done"]'); } },
  { id: "10-empty", run: async (p) => { await p.fill('[data-testid="courts-search-input"]', "zzzz"); await p.press('[data-testid="courts-search-input"]', "Enter"); await settle(p); await toMap(p); } },
];
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? undefined });
const out = [];
for (const d of devices) {
  fs.mkdirSync(path.join(OUT, d.id), { recursive: true });
  for (const s of scenes.filter((x) => !ONLY || ONLY.test(x.id))) {
    const ctx = await browser.newContext({ viewport: { width: d.w, height: d.h }, deviceScaleFactor: d.dpr, isMobile: true, hasTouch: true, locale: "en-GB", timezoneId: "Asia/Beirut",
      ...(s.geo ? { geolocation: BEIRUT, permissions: ["geolocation"] } : {}) });
    await ctx.route(`${env.API_URL}/**`, (r) => {
      if (s.failPoints && /\/rest\/v1\/clubs\?select=id%2Clat%2Clng|select=id,lat,lng/.test(r.request().url())) return void r.abort("internetdisconnected");
      const h = { ...r.request().headers() }; h.apikey = ANON; if (!h.authorization || /preview-anon/.test(h.authorization)) h.authorization = `Bearer ${ANON}`;
      r.continue({ headers: h });
    });
    await ctx.addInitScript(([k, v]) => { localStorage.setItem(k, v); }, ["sb-127-auth-token", JSON.stringify(session(A))]);
    const p = await ctx.newPage(); const errors = [];
    p.on("pageerror", (e) => errors.push(String(e).slice(0, 160)));
    await p.goto(ORIGIN + "/courts", { waitUntil: "networkidle", timeout: 30000 }).catch((e) => errors.push(e.message.slice(0, 100)));
    await p.waitForTimeout(2500);
    let ok = true;
    try { await s.run(p); } catch (e) { ok = false; errors.push(`step: ${String(e.message).slice(0, 140)}`); }
    const file = path.join(d.id, `${s.id}.png`);
    await p.screenshot({ path: path.join(OUT, file) });
    const text = (await p.evaluate(() => document.body.innerText).catch(() => "")).replace(/\s+/g, " ");
    if (process.env.MAP_DEBUG) console.log("DEBUG", s.id, JSON.stringify(await p.evaluate(() => { const a = document.querySelector('[data-testid="map-area"]'); const m = document.querySelector('[data-testid="club-map"]'); return { area: a?.getBoundingClientRect().height ?? null, map: m?.getBoundingClientRect().height ?? null, markers: document.querySelectorAll('[data-testid^="map-marker-"]').length }; })));
    out.push({ device: d.id, scene: s.id, ok, errors, excerpt: text.slice(0, 220) });
    console.log(`${ok ? "ok  " : "FAIL"} ${d.id} ${s.id} ${errors.join(" | ").slice(0, 160)}`);
    await ctx.close();
  }
}
fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify({ kind: "WEB PREVIEW (schematic map, no tiles) — not a device screenshot", at: new Date().toISOString(), shots: out }, null, 2));
await browser.close(); server.close();
