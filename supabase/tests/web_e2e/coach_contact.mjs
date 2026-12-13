// W-1 (journey audit 13 Dec, #460): the coach page's "Message on WhatsApp" button sits above the tab bar, visible and
// tappable, at phone widths (320 to 430), with larger text (root text at 100 %, 130 %, 160 %, as a phone's text-size
// setting does) and with a bottom safe area (0, 34 px as on an iPhone with a home indicator, 48 px), in Chrome against
// the real website and database. For every case:
//   C1 the button is inside the screen;  C2 its bottom edge is above the tab bar's top edge;
//   C3 the element under its centre is the button itself (nothing covers it);  C4 a tap there lands on the button and
//      opens WhatsApp (wa.me with the coach's number; the new tab is intercepted, never loaded);
//   C6 scrolled to the end, the page's last line clears the button; C7 the coach's name and price never touch;
//   C5 at desktop width there is no tab bar and the button is at the foot of the screen.
// The safe area is set through Chrome's own emulation (Emulation.setSafeAreaInsetsOverride, which env() reads); if this
// Chrome lacks it, the journey FAILS rather than claim a safe-area result it did not measure.
// COACH_CONTROL=1: the old layout (button at the very bottom, as before #460) is forced with a style: C2/C3 must FAIL.
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { jwt, API_URL, API_DB } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL;
const psql = (process.env.PSQL ?? "psql").split(" ");
function q(sql) {
  const r = spawnSync(psql[0], [...psql.slice(1), "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-d", API_DB, "-c", sql], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`psql: ${r.stderr}`);
  return r.stdout.trim().split("\n").pop();
}
let fails = 0, oks = 0;
const check = (cond, m, d) => { if (cond) { oks++; console.log(`ok   ${m}`); } else { fails++; console.log(`FAIL ${m}${d ? `\n     ${d}` : ""}`); } };
async function sessionCookies(sub) {
  const token = jwt({ sub, role: "authenticated", email: `${sub}@e2e.test`, amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: crypto.randomUUID() });
  const jar = [];
  const sb = createServerClient(API_URL, jwt({ role: "anon" }), { cookies: { getAll: () => jar, setAll: (cs) => { for (const c of cs) { const i = jar.findIndex((x) => x.name === c.name); if (i >= 0) jar.splice(i, 1); if (c.value) jar.push({ name: c.name, value: c.value }); } } } });
  const { error } = await sb.auth.setSession({ access_token: token, refresh_token: "e2e-no-refresh" });
  if (error) throw new Error(`setSession: ${error.message}`);
  return jar.map((c) => ({ name: c.name, value: c.value, url: WEB }));
}
const SHOTS = process.env.COACH_SHOTS ?? "/tmp/courtbook-api/coach"; mkdirSync(SHOTS, { recursive: true });
const P = "e2e00000-0000-4000-8000-000000000002", K = "e2e00000-0000-4000-8000-000000000012";
q(`insert into auth.users (id, email) values ('${K}', 'coach@e2e.test') on conflict do nothing`);
q(`update profiles set name = 'Karim Coach' where id = '${K}'`);
q(`select set_config('request.jwt.claim.sub', '${K}', false), confirm_age(true, 'web')`);
q(`select set_config('request.jwt.claim.sub', '${P}', false), confirm_age(true, 'web')`);
const COACH = q(`insert into coaches (profile_id, sports, price_usd, bio, whatsapp) values ('${K}', '{padel}', 35, 'Padel coach for all levels. Lessons in Arabic, English and French; beginners and juniors welcome. Bring your own racket or borrow one at the club.', '+96170123456')
  on conflict (profile_id) do update set whatsapp = excluded.whatsapp returning id`);
q(`insert into coach_clubs (coach_id, club_id, status) select '${COACH}', id, 'approved' from clubs where slug = 'batroun' on conflict do nothing`);
q(`insert into availability_rules (coach_id, club_id, weekday, start_time, end_time) select '${COACH}', id, d, '17:00', '21:00' from clubs, generate_series(0, 6) d where slug = 'batroun'
   and not exists (select 1 from availability_rules where coach_id = '${COACH}')`);

const WIDTHS = [320, 360, 390, 430], TEXT = [100, 130, 160], SAFE = [0, 34, 48];
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.addCookies(await sessionCookies(P));
  // never leave the test site: a tap on the button opens wa.me in a new tab, which is answered here and recorded
  const opened = [];
  await ctx.route(/^https:\/\/(wa\.me|api\.whatsapp\.com)\//, (r) => { opened.push(r.request().url()); return r.fulfill({ status: 200, body: "intercepted" }); });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  let safeOk = true;
  for (const w of WIDTHS) for (const t of TEXT) for (const s of SAFE) {
    const label = `${w}px, text ${t} %, safe area ${s}px`;
    await page.setViewportSize({ width: w, height: w <= 360 ? 640 : 844 });
    try { await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 0, left: 0, right: 0, bottom: s } }); }
    catch (e) { if (s > 0) { safeOk = false; check(false, `${label}: safe area emulated`, String(e.message ?? e).slice(0, 160)); continue; } }
    await page.goto(`${WEB}/coaches/${COACH}`, { waitUntil: "networkidle" });
    await page.addStyleTag({ content: `html { font-size: ${t}% !important; }` + (process.env.COACH_CONTROL === "1" ? " .fixed.inset-x-0.z-10 { bottom: 0 !important; }" : "") });
    await page.waitForTimeout(150);
    const btn = page.getByRole("link", { name: "Message on WhatsApp" });
    const m = await page.evaluate(() => {
      const a = [...document.querySelectorAll("a")].find((x) => x.textContent?.trim() === "Message on WhatsApp");
      const nav = [...document.querySelectorAll('nav[aria-label="Main"]')].find((x) => getComputedStyle(x).position === "fixed") ?? null;   // the bottom tab bar (the desktop header is another "Main" nav)
      if (!a) return null;
      const r = a.getBoundingClientRect(), n = nav && getComputedStyle(nav).display !== "none" ? nav.getBoundingClientRect() : null;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2, hit = document.elementFromPoint(cx, cy);
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, h: r.height, vw: innerWidth, vh: innerHeight, nav: n ? n.top : null,
               navPad: nav ? getComputedStyle(nav).paddingBottom : null, hitSelf: !!hit && (hit === a || a.contains(hit)), cx, cy, href: a.href };
    });
    if (!m) { check(false, `${label}: the button exists`); continue; }
    check(m.top >= 0 && m.bottom <= m.vh && m.left >= 0 && m.right <= m.vw, `C1 ${label}: inside the screen`, JSON.stringify(m));
    check(m.nav !== null && m.bottom <= m.nav + 0.5, `C2 ${label}: above the tab bar (button ${Math.round(m.bottom)} ≤ tab bar ${m.nav === null ? "none" : Math.round(m.nav)}; tab bar padding ${m.navPad})`, JSON.stringify(m));
    check(m.hitSelf, `C3 ${label}: nothing covers it`, JSON.stringify(m));
    // C6 scrolled to the end, the page's last line clears the button (nothing is left hidden under it); C7 the name and the price never touch
    const e = await page.evaluate(() => { scrollTo(0, document.documentElement.scrollHeight); const a = [...document.querySelectorAll("a")].find((x) => x.textContent?.trim() === "Message on WhatsApp");
      const last = [...document.querySelectorAll("main p, main li, main h2")].filter((x) => x.getBoundingClientRect().height > 0).pop();
      const h1 = document.querySelector("main h1"), price = h1?.nextElementSibling;
      const hr = h1?.getBoundingClientRect(), pr = price?.getBoundingClientRect();
      return { lastBottom: last?.getBoundingClientRect().bottom, btnTop: a?.getBoundingClientRect().top,
               touch: !!hr && !!pr && !(pr.left >= hr.right + 4 || pr.top >= hr.bottom - 1) };
    });
    check(e.lastBottom <= e.btnTop - 4, `C6 ${label}: scrolled to the end, the last line clears the button`, JSON.stringify(e));
    check(!e.touch, `C7 ${label}: name and price do not touch`, JSON.stringify(e));
    await page.evaluate(() => scrollTo(0, 0));
    if (s > 0 && t === 100 && w === 390) check(m.navPad === `${s}px`, `${label}: env(safe-area-inset-bottom) really is ${s}px on this page`, m.navPad);
    if (t === 160 && s === 34) await page.screenshot({ path: `${SHOTS}/coach-${w}-text${t}-safe${s}.png` });
    if (w === 390 && t === 100) {
      const before = opened.length;
      const pop = page.waitForEvent("popup", { timeout: 5000 }).catch(() => null);
      await page.mouse.click(m.cx, m.cy);
      const tab = await pop; if (tab) await tab.close();
      const url = opened[before] ?? "";
      check(url.startsWith("https://wa.me/96170123456"), `C4 ${label}: a tap at its centre opens WhatsApp with the coach's number`, url || "nothing opened");
    }
  }
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 0, left: 0, right: 0, bottom: 0 } }).catch(() => {});
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${WEB}/coaches/${COACH}`, { waitUntil: "networkidle" });
  const d = await page.evaluate(() => { const a = [...document.querySelectorAll("a")].find((x) => x.textContent?.trim() === "Message on WhatsApp"); const nav = [...document.querySelectorAll('nav[aria-label="Main"]')].find((x) => getComputedStyle(x).position === "fixed") ?? null;   // the bottom tab bar (the desktop header is another "Main" nav)
    const r = a?.getBoundingClientRect(); return r ? { bottom: r.bottom, vh: innerHeight, navShown: !!nav && getComputedStyle(nav).display !== "none" } : null; });
  check(!!d && !d.navShown && d.bottom <= d.vh && d.vh - d.bottom < 40, "C5 desktop: no tab bar, the button at the foot of the screen", JSON.stringify(d));
  check(safeOk, "the safe-area emulation was available for every case");
} finally { await browser.close(); }
console.log(`coach_contact: ${oks} ok, ${fails} failed`);
process.exit(fails ? 1 : 0);
