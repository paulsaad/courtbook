// Club-mode WEB PREVIEWS (WS3/WS19, pilot campaign): the 0.9.0 desk screens from the web build (build-web.sh) against
// the LOCAL test API serving Main's synthetic club090 database (fictitious Cedars club and people). Web previews are
// NOT device screenshots: web fonts, no safe areas, no Dynamic Type. Nothing here can reach staging or live.
//   node mobile/e2e/screens/shoot-desk.mjs        (after club090 is served by supabase/tests/api/start.sh)
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { createHmac, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(path.join(process.env.TOOLS ?? "/tmp/rnw", "node_modules/playwright-core"));
const env = Object.fromEntries(fs.readFileSync("/tmp/courtbook-api/env", "utf8").trim().split("\n").map((l) => l.split(/=(.*)/s).slice(0, 2)));
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(env.API_URL ?? "") || !env.API_JWT_SECRET) throw new Error("no local test API; refusing");
const WEB = process.env.SHOTS_WEB ?? "/tmp/shots-web", OUT = process.env.SHOTS_OUT ?? path.join(path.dirname(new URL(import.meta.url).pathname), "out-desk");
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
const U = (n) => `c9000000-0000-4000-8000-00000000a00${n}`;
const devices = [{ id: "galaxy-a17", w: 360, h: 780, dpr: 3 }, { id: "iphone-11", w: 414, h: 896, dpr: 2 }, { id: "small-android", w: 320, h: 640, dpr: 2 }, { id: "large-iphone", w: 440, h: 956, dpr: 3 }];
const people = [{ id: "reception", user: U(3) }, { id: "manager", user: U(2) }];
const settle = async (page) => { const t0 = Date.now(); let quiet = 0;
  while (Date.now() - t0 < 15000 && quiet < 3) { const busy = await page.evaluate(() => /Loading|Checking|Opening|Reading|Searching/.test(document.body.innerText)).catch(() => true); quiet = busy ? 0 : quiet + 1; await page.waitForTimeout(400); } };
const click = async (page, text) => { const l = page.getByText(text, { exact: true }).first(); await l.click({ timeout: 8000 }); await settle(page); };
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? undefined });
const manifest = [];
for (const d of devices) for (const who of people) {
  fs.mkdirSync(path.join(OUT, d.id), { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: d.w, height: d.h }, deviceScaleFactor: d.dpr, isMobile: true, hasTouch: true, locale: "en-GB", timezoneId: "Asia/Beirut" });
  await ctx.route(`${env.API_URL}/**`, (r) => { const h = { ...r.request().headers() }; h.apikey = ANON; if (!h.authorization || /preview-anon/.test(h.authorization)) h.authorization = `Bearer ${ANON}`; r.continue({ headers: h }); });
  await ctx.addInitScript(([k, v]) => { localStorage.setItem(k, v); }, ["sb-127-auth-token", JSON.stringify(session(who.user))]);
  const page = await ctx.newPage(); const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  const shot = async (scene, full = false) => {
    const file = path.join(d.id, `${who.id}-${scene}@${d.w * d.dpr}x${d.h * d.dpr}.png`);
    await page.screenshot({ path: path.join(OUT, file), fullPage: full });
    const text = (await page.evaluate(() => document.body.innerText).catch(() => "")).replace(/\s+/g, " ").slice(0, 140);
    manifest.push({ device: d.id, who: who.id, scene, file, errors: [...errors], text }); errors.length = 0;
    console.log(`${d.id} ${who.id} ${scene} | ${text.slice(0, 100)}`);
  };
  const step = async (scene, run, full = false) => { try { await run(); await shot(scene, full); } catch (e) { errors.push(`${scene}: ${String(e.message ?? e).slice(0, 140)}`); await shot(`${scene}-FAILED`); } };
  await page.goto(`${ORIGIN}/desk`, { waitUntil: "networkidle", timeout: 30000 }).catch((e) => errors.push(`goto: ${e.message.slice(0, 100)}`));
  await settle(page);
  await step("00-entry", async () => {});
  await step("01-overview", async () => { if (await page.getByText("Cedars", { exact: false }).count()) await page.getByText("Cedars", { exact: false }).first().click().catch(() => {}); await settle(page); }, true);
  await step("02-calendar-grid", async () => { await click(page, "Today's calendar"); });
  await step("03-calendar-list", async () => { await click(page, "List"); }, true);
  await step("04-booking", async () => { await page.locator('[data-testid="desk-day-list"] [role="button"]').first().click({ timeout: 8000 }); await settle(page); }, true);
  await step("05-find-customer", async () => { await page.goto(`${ORIGIN}/desk`, { waitUntil: "networkidle" }); await settle(page);
    if (await page.getByText("Cedars", { exact: false }).count()) await page.getByText("Cedars", { exact: false }).first().click().catch(() => {}); await settle(page);
    await click(page, "Find a booking"); await page.locator('[data-testid="find-input"]').fill("+961 3 34"); await page.waitForTimeout(800); await settle(page); }, true);
  // payment history of one booking (SHOTS_BOOKING: a booking with a payment and a void prepared on the LOCAL database)
  if (process.env.SHOTS_BOOKING) {
    await step("08-payment-history", async () => { await page.goto(`${ORIGIN}/desk`, { waitUntil: "networkidle" }); await settle(page);
      if (await page.getByText("Cedars", { exact: false }).count()) await page.getByText("Cedars", { exact: false }).first().click().catch(() => {}); await settle(page);
      await click(page, "Today's calendar"); await click(page, "List");
      await page.locator(`[data-testid="day-line-${process.env.SHOTS_BOOKING}"]`).click({ timeout: 8000 }); await settle(page);
      await page.locator('[data-testid="desk-booking-history"]').scrollIntoViewIfNeeded(); await page.waitForTimeout(400); });
    await step("09-payment-history-entries", async () => { await page.locator('[data-testid^="ledger-"]').last().scrollIntoViewIfNeeded(); await page.waitForTimeout(400); });
  }
  if (who.id === "manager") {
    await step("06-reports", async () => { await page.goto(`${ORIGIN}/desk`, { waitUntil: "networkidle" }); await settle(page);
      if (await page.getByText("Cedars", { exact: false }).count()) await page.getByText("Cedars", { exact: false }).first().click().catch(() => {}); await settle(page);
      await page.getByText("More", { exact: true }).last().click(); await settle(page); await page.getByText("Reports", { exact: true }).last().click({ timeout: 8000 }); await settle(page); }, true);
    await step("07-settings-setup", async () => { await page.goBack(); await settle(page); await page.getByText("More", { exact: true }).last().click(); await settle(page); await click(page, "Club settings"); }, true);
  }
  await ctx.close();
}
await browser.close(); server.close();
fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify({ kind: "web preview of club mode (NOT device screenshots), local synthetic data (Main's club090 fixture)", at: new Date().toISOString(), shots: manifest }, null, 2));
fs.writeFileSync(path.join(OUT, "index.html"), `<!doctype html><meta charset=utf-8><title>MatchSlot club mode previews</title><style>body{font:14px system-ui;margin:16px}figure{display:inline-block;margin:8px;vertical-align:top;width:220px}img{width:220px;border:1px solid #ccc}</style><h1>Club mode: web previews, local synthetic data (not device screenshots)</h1>` +
  devices.map((d) => `<h2>${d.id} (${d.w}×${d.h} pt)</h2>` + manifest.filter((m) => m.device === d.id).map((m) => `<figure><img src="${m.file}"><figcaption>${m.who} ${m.scene}${m.errors.length ? " ⚠" : ""}</figcaption></figure>`).join("")).join(""));
console.log(`${manifest.length} previews in ${OUT}`);
