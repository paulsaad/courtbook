// D9 (approved 6 Dec): the admin dashboard and pages in Chrome, against the real website build (see run.sh).
//   A1  the dashboard shows eight cards (0150: Club Applications first), each a link to its page
//   A2  no horizontal overflow, and the admin bar is one line, at 360, 768, 1024 and 1280 px, on every admin page
//   A3  a signed-in non-admin gets "Admins only." on the dashboard and on the clubs list
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { jwt, API_URL, API_DB } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL;
const ADM = "e2e00000-0000-4000-8000-000000000030", PLAYER = "e2e00000-0000-4000-8000-000000000002";
const psql = (process.env.PSQL ?? "psql").split(" ");
function q(sql) {
  const r = spawnSync(psql[0], [...psql.slice(1), "-X", "-At", "-v", "ON_ERROR_STOP=1", "-d", API_DB, "-c", sql], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`psql: ${r.stderr}`);
  return r.stdout.trim();
}
let fails = 0, oks = 0;
const ok = (m) => { oks++; console.log(`ok   ${m}`); };
const bad = (m, d) => { fails++; console.log(`FAIL ${m}${d ? `\n     ${d}` : ""}`); };
const check = (cond, m, d) => (cond ? ok(m) : bad(m, d));
async function sessionCookies(sub) {
  const token = jwt({ sub, role: "authenticated", email: `${sub}@e2e.test`, amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: crypto.randomUUID() });
  const jar = [];
  const sb = createServerClient(API_URL, jwt({ role: "anon" }), { cookies: { getAll: () => jar, setAll: (cs) => { for (const c of cs) { const i = jar.findIndex((x) => x.name === c.name); if (i >= 0) jar.splice(i, 1); if (c.value) jar.push({ name: c.name, value: c.value }); } } } });
  const { error } = await sb.auth.setSession({ access_token: token, refresh_token: "e2e-no-refresh" });
  if (error) throw new Error(`setSession: ${error.message}`);
  return jar.map((c) => ({ name: c.name, value: c.value, url: WEB }));
}
const settled = { waitUntil: "networkidle" };
const SHOTS = process.env.ADMIN_SHOTS;   // optional folder for screenshots (Paul's visual check)
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
let current = null;
try {
  q(`insert into auth.users (id, email) values ('${ADM}', 'admin@e2e.test') on conflict do nothing`);
  q(`update profiles set name = 'Ada Admin', roles = array_append(array_remove(roles, 'admin'), 'admin') where id = '${ADM}'`);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addCookies(await sessionCookies(ADM));
  const p = await ctx.newPage(); p.setDefaultTimeout(15000); current = p;
  await p.goto(`${WEB}/admin`, settled);
  const cards = await p.locator('[data-testid="admin-cards"] a').evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  check(JSON.stringify(cards) === JSON.stringify(["/admin/applications", "/admin/clubs", "/admin/payments", "/admin/reports", "/admin/photos", "/admin/sports", "/admin/deletions", "/admin/notices"]),
    "A1 the dashboard shows the eight cards, each linking to its page", JSON.stringify(cards));
  const pages = ["/admin", "/admin/applications", "/admin/clubs", "/admin/payments", "/admin/reports", "/admin/photos", "/admin/sports", "/admin/deletions", "/admin/notices"];
  const problems = [];
  for (const w of [360, 768, 1024, 1280]) {
    await p.setViewportSize({ width: w, height: 900 });
    for (const path of pages) {
      await p.goto(`${WEB}${path}`, settled);
      const m = await p.evaluate(() => {
        const bars = [...document.querySelectorAll("header nav[aria-label='Admin']")].filter((n) => n.getBoundingClientRect().height > 0);
        return { over: document.documentElement.scrollWidth - innerWidth, bar: bars.map((n) => Math.round(n.getBoundingClientRect().height)) };
      });
      if (m.over > 0) problems.push(`${path} at ${w}: ${m.over} px wider than the window`);
      if (m.bar.length !== 1 || m.bar[0] > 64) problems.push(`${path} at ${w}: admin bar ${JSON.stringify(m.bar)}`);
      if (SHOTS && (path === "/admin" || path === "/admin/sports")) await p.screenshot({ path: `${SHOTS}/${path.replace(/\//g, "_")}_${w}.png`, fullPage: true });
    }
  }
  check(problems.length === 0, "A2 no horizontal overflow and a one-line admin bar at 360, 768, 1024 and 1280 px, on all nine admin pages", problems.join("; "));
  const pc = await browser.newContext({ viewport: { width: 390, height: 800 } });
  await pc.addCookies(await sessionCookies(PLAYER));
  const pp = await pc.newPage(); current = pp;
  const refused = [];
  for (const path of ["/admin", "/admin/clubs"]) { await pp.goto(`${WEB}${path}`, settled); if (!(await pp.content()).includes("Admins only.")) refused.push(path); }
  check(refused.length === 0, "A3 a signed-in player gets 'Admins only.' on the dashboard and the clubs list", refused.join(", "));
} catch (e) {
  bad("journey stopped", String(e?.message ?? e).split("\n").slice(0, 4).join(" "));
  try { await current?.screenshot({ path: process.env.E2E_SHOT ?? "/tmp/courtbook-api/e2e-failure.png" }); } catch { /* gone */ }
} finally {
  await browser.close();
}
console.log(`summary: ${oks} ok, ${fails} FAIL`);
process.exit(fails ? 1 : 0);
