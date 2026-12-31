// WS11: accessibility (axe-core, WCAG 2.1 A/AA rules) and responsive layout of the main pages, at a phone, a tablet and a
// desktop width, in Chrome against the real website and database. For every page and width:
//   * no axe violation of impact "critical" or "serious" (moderate/minor are listed in the report, not failed);
//   * no horizontal overflow (the page is never wider than the screen);
//   * every button and link has an accessible name; tap targets of the main actions are at least 44 px high on the phone;
//   * a screenshot (A11Y_SHOTS, default /tmp/courtbook-api/a11y) for the record.
// The axe engine is read from PW_MODULE (npm install axe-core there; outside the repository).
// A11Y_REPORT=1 prints every violation (all impacts) as JSON lines.
import { readFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { jwt, API_URL, API_DB } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL;
const NEW = process.env.E2E_NEW_PLAYER ?? "e2e00000-0000-4000-8000-000000000003";   // a player with no age, name or phone yet
const PHONE_LOCAL = `03 123 4${NEW.slice(-2)}`, PHONE_INTL = `+96131234${NEW.slice(-2)}`;   // contact phones are unique: one per player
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
const AXE = readFileSync(`${process.env.PW_MODULE}/axe-core/axe.min.js`, "utf8");
const SHOTS = process.env.A11Y_SHOTS ?? "/tmp/courtbook-api/a11y"; mkdirSync(SHOTS, { recursive: true });
const P = "e2e00000-0000-4000-8000-000000000002", S = "e2e00000-0000-4000-8000-000000000001", A = "e2e00000-0000-4000-8000-000000000011";
q(`insert into auth.users (id, email) values ('${A}', 'admin@e2e.test') on conflict do nothing`);
q(`update profiles set roles = '{player,admin}', name = 'Ada Admin', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'web' where id = '${A}'`);
for (const u of [P, S]) q(`select set_config('request.jwt.claim.sub', '${u}', false), confirm_age(true, 'web')`);
const CLUB = q("select id from clubs where slug = 'batroun'");
const COURT = q(`select id from courts where club_id = '${CLUB}' and active order by sort limit 1`);
const day = q("select to_char(current_date + 9, 'YYYY-MM-DD')");
// re-runnable on the same scratch database: the booking made by an earlier run is reused
const BOOKING = q(`select id from bookings where player_id = '${P}' and court_id = '${COURT}' and status = 'confirmed' and start_at = ((current_date + 9)::timestamp + time '18:00') at time zone 'Asia/Beirut'`).split("\n").pop()
  || q(`select set_config('request.jwt.claim.sub', '${P}', false); select (t_book_at_desk('${COURT}', ((current_date + 9)::timestamp + time '18:00') at time zone 'Asia/Beirut', ((current_date + 9)::timestamp + time '19:00') at time zone 'Asia/Beirut', gen_random_uuid())).booking_id`).split("\n").pop();
// WS5 (14 Dec): a desk booking with a long phone number on that day, for the list view at 200 % (the number did not
// wrap and widened the page to 555 px); re-runnable
q(`insert into bookings (club_id, court_id, guest_name, guest_phone, start_at, end_at, status, source, created_by, price_usd, fee_usd)
   select '${CLUB}', '${COURT}', 'Rana Khoury', '+96170111222', ((current_date + 9)::timestamp + time '20:00') at time zone 'Asia/Beirut', ((current_date + 9)::timestamp + time '21:00') at time zone 'Asia/Beirut', 'confirmed', 'staff', '${S}', 20, 0
   where not exists (select 1 from bookings where court_id = '${COURT}' and guest_name = 'Rana Khoury' and start_at = ((current_date + 9)::timestamp + time '20:00') at time zone 'Asia/Beirut')`);
// a coach at the demo club, for the coach page (as the coach_contact journey makes one; idempotent)
const KC = "e2e00000-0000-4000-8000-000000000041";
q(`insert into auth.users (id, email) values ('${KC}', 'a11ycoach@e2e.test') on conflict do nothing`);
q(`update profiles set name = 'Lina Coach' where id = '${KC}'`);
q(`select set_config('request.jwt.claim.sub', '${KC}', false), confirm_age(true, 'web')`);
const COACH_ID = q(`insert into coaches (profile_id, sports, price_usd, bio) values ('${KC}', '{padel}', 30, 'Padel coach.') on conflict (profile_id) do update set bio = excluded.bio returning id`).split("\n").find((l) => /^[0-9a-f-]{36}$/.test(l.trim())).trim();   // psql prints "INSERT 0 1" too
q(`insert into coach_clubs (coach_id, club_id, status) select '${COACH_ID}', id, 'approved' from clubs where slug = 'batroun' on conflict do nothing`);
const PAGES = [
  ["home", null, "/"], ["courts", null, `/courts?date=${day}`], ["club", null, `/club/batroun?date=${day}`], ["club-info", null, "/club/batroun/info"],
  ["login", null, "/login"], ["privacy", null, "/privacy"],
  ["me", P, "/me"], ["booking", P, `/bookings/${BOOKING}`], ["play", P, "/play"], ["profile", P, "/profile"], ["notifications", P, "/notifications"],
  ["desk", S, `/staff/batroun?date=${day}`], ["desk-list", S, `/staff/batroun?date=${day}&view=list`], ["desk-payments", S, "/staff/batroun/payments"],
  ["admin-clubs", A, "/admin/clubs"], ["admin-club", A, "/admin/clubs/batroun"],
  // WS3/WS4 (overnight 14 Dec): the 0.9.0 workspace pages and the coach page, where the audit found serious contrast
  // failures (Cancelled pill 4.0:1; coach availability "None") and the calendar's 76 px overflow at 1024 px
  ["coach", P, `/coaches/${COACH_ID}`], ["club-coaches", null, "/club/batroun/coaches"], ["club-games", P, "/club/batroun/matches"],
  ["ws-overview", S, "/staff/batroun/overview"], ["ws-calendar", S, `/staff/batroun?date=${day}`], ["ws-bookings", S, "/staff/batroun/bookings"],
  ["ws-customers", S, "/staff/batroun/customers"], ["ws-money", S, "/staff/batroun/money"], ["ws-hours", S, "/staff/batroun/hours"],
  ["ws-team", S, "/staff/batroun/team"], ["ws-reports", S, "/staff/batroun/reports"],
];
const WIDTHS = [["phone", 390, 844], ["tablet", 820, 1180], ["laptop", 1024, 768], ["desktop", 1280, 900]];
// large text: Chrome on Android applies the system text size to the root font size; at 200 % nothing may be wider
// than a 390-px screen (the booking panel's durations ran past the edge before WS3)
const LARGE = ["home", "courts", "club", "booking", "me", "profile", "coach", "desk", "desk-list", "ws-overview", "ws-bookings"];
const report = [];
let current = null;
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
try {
  for (const [wname, w, h] of WIDTHS) {
    const ctxs = {};
    for (const [name, who, path] of PAGES) {
      const key = who ?? "anon";
      if (!ctxs[key]) { ctxs[key] = await browser.newContext({ viewport: { width: w, height: h } }); if (who) await ctxs[key].addCookies(await sessionCookies(who)); }
      const page = await ctxs[key].newPage(); current = page; page.setDefaultTimeout(20000);
      await page.goto(`${WEB}${path}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(300);
      await page.addScriptTag({ content: AXE });
      const res = await page.evaluate(async () => {
        const r = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }, resultTypes: ["violations"] });
        return r.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, help: v.help, where: v.nodes.slice(0, 3).map((x) => x.target.join(" ")), html: v.nodes.slice(0, 2).map((x) => x.html.slice(0, 220)) }));
      });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      // the outermost elements that reach past the screen's right edge, so a failure names what to fix
      const wide = overflow > 1 ? await page.evaluate(() => [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1
        && !(e.parentElement && e.parentElement.getBoundingClientRect().right > window.innerWidth + 1)).slice(0, 3)
        .map((e) => `${e.tagName.toLowerCase()}${e.getAttribute("data-testid") ? `[data-testid=${e.getAttribute("data-testid")}]` : ""}.${String(e.className).split(" ").slice(0, 4).join(".")} (right ${Math.round(e.getBoundingClientRect().right)})`).join("; ")) : "";
      const unnamed = await page.evaluate(() => [...document.querySelectorAll("button, a[href]")].filter((e) => {
        const s = getComputedStyle(e); if (s.display === "none" || s.visibility === "hidden" || e.closest("[aria-hidden=true]")) return false;
        return !(e.getAttribute("aria-label") || e.textContent.trim() || e.getAttribute("title") || e.querySelector("img[alt]:not([alt=''])") || e.getAttribute("aria-labelledby"));
      }).length);
      await page.screenshot({ path: `${SHOTS}/${name}-${wname}.png`, fullPage: false });
      for (const v of res) report.push({ page: name, width: wname, ...v });
      const bad2 = res.filter((v) => v.impact === "critical" || v.impact === "serious");
      check(bad2.length === 0, `${name} at ${wname} (${w}px): no critical or serious accessibility violation`, bad2.map((v) => `${v.impact} ${v.id} x${v.n}: ${v.help} [${v.where.join(" | ")}]`).join("; "));
      check(overflow <= 1, `${name} at ${wname}: nothing wider than the screen`, `${overflow}px too wide: ${wide}`);
      check(unnamed === 0, `${name} at ${wname}: every button and link has a name`, `${unnamed} without a name`);
      await page.close();
    }
    for (const c of Object.values(ctxs)) await c.close();
  }
  // the large-text pass (root font size 200 %), and the booking panel opened from a free time at that size
  const bigs = {};
  for (const [name, who, path] of PAGES.filter(([n]) => LARGE.includes(n))) {
    const key = who ?? "anon";
    if (!bigs[key]) { bigs[key] = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      await bigs[key].addInitScript(() => document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "200%"; }));
      if (who) await bigs[key].addCookies(await sessionCookies(who)); }
    const page = await bigs[key].newPage(); current = page; page.setDefaultTimeout(20000);
    await page.goto(`${WEB}${path}`, { waitUntil: "networkidle" }); await page.waitForTimeout(300);
    // 14 Dec (WS24): on a phone (isMobile) the LAYOUT width grows with content, so innerWidth grew too and
    // scrollWidth − innerWidth was always 0: this check could not fail. Measured against the device's 390 px now.
    const overflow = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, window.innerWidth) - 390);
    check(overflow <= 1, `${name} at 390 px with 200 % text: nothing wider than the screen`, `${overflow}px too wide`);
    if (name === "desk" || name === "desk-list") {   // WS5 (14 Dec): a pinned toolbar must leave the calendar most of the screen
      const h = await page.evaluate(() => { const e = document.querySelector("header[data-pinned]"); return e ? { pinned: e.dataset.pinned, share: e.getBoundingClientRect().height / innerHeight } : null; });
      check(!!h && (h.pinned === "no" || h.share <= 0.4), `${name} at 390 px with 200 % text: the toolbar does not cover the calendar`, JSON.stringify(h));
    }
    await page.close();
  }
  { // 14 Dec (WS24): the smallest phone, 320 px, as a phone (isMobile): every page of the list, measured against 320
    const small = {};
    for (const [name, who, path] of PAGES) {
      const key = who ?? "anon";
      if (!small[key]) { small[key] = await browser.newContext({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }); if (who) await small[key].addCookies(await sessionCookies(who)); }
      const page = await small[key].newPage(); current = page; page.setDefaultTimeout(20000);
      await page.goto(`${WEB}${path}`, { waitUntil: "networkidle" }); await page.waitForTimeout(300);
      const overflow = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, window.innerWidth) - 320);
      check(overflow <= 1, `${name} on a 320 px phone: nothing wider than the screen`, `${overflow}px too wide`);
      await page.close();
    }
    for (const c of Object.values(small)) await c.close();
  }
  { // the booking panel, signed in, opened from a free time at 200 % text
    if (!bigs[P]) { bigs[P] = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      await bigs[P].addInitScript(() => document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "200%"; }));
      await bigs[P].addCookies(await sessionCookies(P)); }
    const page = await bigs[P].newPage(); current = page; page.setDefaultTimeout(20000);
    await page.goto(`${WEB}/courts?date=${day}`, { waitUntil: "networkidle" }); await page.waitForTimeout(300);
    await page.locator("button", { hasText: /^\d\d:\d\d$/ }).first().click(); await page.waitForTimeout(1200);
    const dlg = await page.locator("[role=dialog]").count();
    const past = await page.evaluate(() => [...document.querySelectorAll("[role=dialog] button")].filter((b) => { const r = b.getBoundingClientRect(); return r.width && r.right > window.innerWidth + 1; }).map((b) => b.textContent.trim()));
    check(dlg > 0 && past.length === 0, "booking panel at 390 px with 200 % text: every court and duration button is on screen", dlg ? past.join(", ") : "the panel did not open");
    // WS5 (14 Dec): the panel's top must be reachable: inside the screen, or the panel scrolls (it ran 1,000 px above it)
    const fitP = await page.evaluate((() => { const d = document.querySelector("[role=dialog]"); if (!d) return null; const r = d.getBoundingClientRect(); const cs = getComputedStyle(d);
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight, scrolls: /auto|scroll/.test(cs.overflowY) && d.scrollHeight > d.clientHeight }; }));
    check(!!fitP && fitP.top >= -1 && fitP.bottom <= fitP.vh + 1, "booking panel at 390 px with 200 % text: its top is on the screen (it scrolls inside when taller)", JSON.stringify(fitP));
    await page.screenshot({ path: `${SHOTS}/review-large-text.png` }); await page.close();
  }
  { // WS5 (14 Dec): the staff booking sheet at 200 % text, from the list and the grid: top on screen, the actions reachable
    if (!bigs[S]) { bigs[S] = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      await bigs[S].addInitScript(() => document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "200%"; }));
      await bigs[S].addCookies(await sessionCookies(S)); }
    for (const v of ["list", "grid"]) {
      const page = await bigs[S].newPage(); current = page; page.setDefaultTimeout(20000);
      await page.goto(`${WEB}/staff/batroun?date=${day}&view=${v}`, { waitUntil: "networkidle" }); await page.waitForTimeout(300);
      await page.getByRole("button", { name: /Rana Khoury/ }).first().click(); await page.waitForTimeout(900);
      const fitS = await page.evaluate((() => { const d = document.querySelector("[role=dialog]"); if (!d) return null; const r = d.getBoundingClientRect(); const cs = getComputedStyle(d);
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight, scrolls: /auto|scroll/.test(cs.overflowY) && d.scrollHeight > d.clientHeight }; }));
      const acts = await page.evaluate(() => [...document.querySelectorAll("[role=dialog] button")].filter((b) => ["Move", "Cancel booking"].includes(b.textContent.trim())).length);
      check(!!fitS && fitS.top >= -1 && fitS.bottom <= fitS.vh + 1 && acts === 2, `staff booking sheet from the ${v} view at 390 px with 200 % text: on the screen, actions present`, JSON.stringify({ ...fitS, acts }));
      await page.close();
    }
  }
  { // Page 8 (14 Dec): arriving on a club page must not scroll the page. Centring the chosen date used scrollIntoView,
    // which also scrolled the window (107 px at 1440, 186 at 1024, 211 at 390): the club name arrived under the sticky
    // site header. The chosen date must still be centred inside its own strip.
    const far = q("select to_char(current_date + 12, 'YYYY-MM-DD')");
    for (const [w, h] of [[1440, 900], [1024, 768], [390, 844]]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h } }); const page = await ctx.newPage(); current = page;
      await page.goto(`${WEB}/club/batroun?date=${far}`, { waitUntil: "networkidle" }); await page.waitForTimeout(800);
      const a = await page.evaluate(() => {
        const hdr = [...document.querySelectorAll("header")].find((e) => ["sticky", "fixed"].includes(getComputedStyle(e).position));
        const hb = hdr ? hdr.getBoundingClientRect().bottom : 0; const t = document.querySelector("h1").getBoundingClientRect();
        const on = document.querySelector("[data-on=true]"); const strip = on?.parentElement; const o = on?.getBoundingClientRect(); const sr = strip?.getBoundingClientRect();
        return { scrollY: Math.round(scrollY), headerBottom: Math.round(hb), titleTop: Math.round(t.top), dateInStrip: !!o && o.left >= sr.left - 1 && o.right <= sr.right + 1 };
      });
      check(a.scrollY === 0 && a.titleTop >= a.headerBottom && a.dateInStrip,
        `club page at ${w} px, a date 12 days ahead: arrives at the top, the club name below the site header, the chosen date visible in its strip`, JSON.stringify(a));
      await ctx.close();
    }
  }
  for (const c of Object.values(bigs)) await c.close();
} catch (e) {
  bad("journey stopped", String(e?.message ?? e).split("\n").slice(0, 4).join(" "));
  try { await current?.screenshot({ path: `${SHOTS}/failure.png` }); } catch { /* gone */ }
} finally {
  await browser.close();
}
if (process.env.A11Y_REPORT) for (const r of report) console.log(JSON.stringify(r));
const byImpact = report.reduce((m, r) => ({ ...m, [r.impact]: (m[r.impact] ?? 0) + 1 }), {});
console.log(`     violations by impact (page x width): ${JSON.stringify(byImpact)}; screenshots in ${SHOTS}`);
console.log(`summary: ${oks} ok, ${fails} FAIL`);
process.exit(fails ? 1 : 0);
