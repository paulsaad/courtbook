// One row of web-results.md: the Courts list for CLUBS clubs on the new (club_day_summary) or old (club_day_slots) path.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL, API = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.API_ANON, path = process.env.PATHNAME, n = Number(process.env.CLUBS);
const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Beirut", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + 86400e3));
// what the server reads from the database for the page (the same call the page makes)
const call = async (fn, args) => { const r = await fetch(`${API}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: ANON, authorization: `Bearer ${ANON}`, "content-type": "application/json" }, body: JSON.stringify(args) }); return (await r.text()).length; };
const server = path === "new"
  ? await call("club_day_summary", { p_date: day, p_sport: null, p_governorate: null, p_district: null, p_query: null, p_limit: 50, p_after: null })
  : await call("club_day_slots", { p_date: day, p_query: null });
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const api = []; let html = 0;
page.on("response", async (r) => {
  const u = r.url();
  try {
    if (u.startsWith(`${WEB}/courts`) && r.request().resourceType() === "document") html = (await r.body()).length;
    else if (u.startsWith(API)) api.push({ u, bytes: (await r.body()).length });
  } catch { /* gone */ }
});
await page.goto(`${WEB}/courts?date=${day}`, { waitUntil: "networkidle" });
await page.getByRole("article").first().waitFor({ timeout: 30000 });
// list every club (the new path pages; the old path has them all already)
for (let i = 0; i < 20; i++) {
  const more = page.getByRole("button", { name: /^Show more clubs/ });
  if (!(await more.count())) break;
  const had = await page.getByRole("article").count();
  await more.click();
  await page.waitForFunction((h) => document.querySelectorAll("article").length > h, had, { timeout: 30000 });
}
const listed = await page.getByRole("article").count();
const listReq = api.length, listBytes = api.reduce((s, x) => s + x.bytes, 0);
// tap the first time of the first club
const before = api.length;
await page.getByRole("article").first().getByRole("button", { name: /^\d\d:\d\d$/ }).first().click();
await page.getByRole("dialog").waitFor({ timeout: 15000 });
await page.waitForLoadState("networkidle");
const tap = api.slice(before).filter((x) => /rpc\/club_slots|rest\/v1\/courts/.test(x.u));
await browser.close();
const kb = (b) => (b / 1024).toFixed(b < 10240 ? 1 : 0) + " KB";
if (listed !== n) { console.error(`listed ${listed} of ${n} clubs on the ${path} path; API calls: ${api.map((x) => x.u.replace(API, "") + " " + x.bytes).join(" | ")}`); process.exit(1); }
console.log(`| ${n} | ${path === "new" ? "new (0129)" : "old"} | ${kb(server)} | ${kb(html)} | ${listReq} / ${kb(listBytes)} | ${tap.length} / ${kb(tap.reduce((s, x) => s + x.bytes, 0))} |`);
