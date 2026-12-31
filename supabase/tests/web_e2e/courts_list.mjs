// WS2: the Courts list on 0129 in Chrome against the real website and database (club_day_summary pages, club_slots on
// a tap, booking unchanged). Each step checks the database or the requests the page made.
//   C1 the list comes from one page of club_day_summary; the old call club_day_slots is never made
//   C2 tapping a time reads that club's slots (club_slots) and opens the booking panel for that time
//   C3 a time taken after the list was read: the page says so and opens nothing; the database still has one booking
//   C4 signed in: Reserve books the tapped court and time once (book_at_desk), and the booking page opens
//   C5 a club with nothing free that day is listed as such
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
const TZ = q("select timezone from clubs where slug = 'batroun'");
const day = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + 6 * 86400e3));
const PLAYER = "e2e00000-0000-4000-8000-000000000002";
const CLUB = q("select id from clubs where slug = 'batroun'");
const list = `${WEB}/courts?date=${day}`;
let current = null;
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const calls = [];
  ctx.on("request", (r) => { const m = /\/rest\/v1\/rpc\/([a-z_]+)/.exec(r.url()); if (m) calls.push(m[1]); });
  let page = await ctx.newPage(); current = page; page.setDefaultTimeout(15000);
  // C5 fixture: a second club, every court closed all that day
  q(`insert into blocks (club_id, court_id, start_at, end_at, reason, created_by)
     select k.club_id, k.id, (date '${day}' + time '00:00') at time zone c.timezone, (date '${day}' + time '23:59') at time zone c.timezone, 'closed', '${PLAYER}'
     from courts k join clubs c on c.id = k.club_id where c.slug = 'other-club-e2e'`);
  await page.goto(list, { waitUntil: "networkidle" });
  const card = page.getByRole("article").filter({ hasText: "Batroun" });
  await card.first().waitFor();
  check(!calls.includes("club_day_slots") && !calls.includes("club_slots") && (await page.getByRole("article").count()) >= 2,
    "C1 the list renders from the server's page (club_day_summary): no slot read, and never the old club_day_slots", calls.join(","));
  const other = page.locator("article", { has: page.locator('a[href^="/club/other-club-e2e"]') });
  check((await other.count()) === 1 && (await other.innerText()).includes("No free times this day."), "C5 a club with nothing free that day is listed as such", await other.innerText().catch(() => "missing"));
  const times = await card.first().getByRole("button", { name: /^\d\d:\d\d$/ }).allInnerTexts();
  // C3 first: the second time is taken in the database after the list was read
  const taken = times[1];
  const takenCourt = q(`select k.id from club_slots('${CLUB}', '${day}') s join courts k on k.id = s.court_id where to_char(s.start_at at time zone '${TZ}', 'HH24:MI') = '${taken}' order by k.sort limit 1`);
  const takenAll = q(`select count(*) from club_slots('${CLUB}', '${day}') where to_char(start_at at time zone '${TZ}', 'HH24:MI') = '${taken}'`);
  q(`insert into blocks (club_id, court_id, start_at, end_at, reason, created_by)
     select '${CLUB}', s.court_id, s.start_at, s.start_at + interval '30 minutes', 'taken meanwhile', '${PLAYER}' from club_slots('${CLUB}', '${day}') s where to_char(s.start_at at time zone '${TZ}', 'HH24:MI') = '${taken}'`);
  const before = calls.length;
  await card.first().getByRole("button", { name: taken }).click();
  await page.getByText(/was just taken/).waitFor().catch(() => {});
  check(calls.slice(before).includes("club_slots") && (await page.getByText(/was just taken/).count()) === 1 && (await page.getByRole("dialog").count()) === 0,
    `C3 ${taken} taken on all ${takenAll} courts after the list was read: the page reads club_slots, says so and opens nothing`, calls.slice(before).join(","));
  // C2 / C4 signed in (18+ confirmed): the first time
  q(`select set_config('request.jwt.claim.sub', '${PLAYER}', false), confirm_age(true, 'web')`);
  await ctx.addCookies(await sessionCookies(PLAYER));
  await page.goto(list, { waitUntil: "networkidle" });
  const mine = page.getByRole("article").filter({ hasText: "Batroun" }).first();
  await mine.getByRole("button", { name: /^\d\d:\d\d$/ }).first().waitFor();
  const first = (await mine.getByRole("button", { name: /^\d\d:\d\d$/ }).allInnerTexts())[0];
  const b2 = calls.length;
  for (let i = 0; i < 4 && !(await page.getByRole("dialog").count()); i++) { await page.getByRole("article").filter({ hasText: "Batroun" }).first().getByRole("button", { name: first }).click(); await page.waitForTimeout(1500); }
  const dlg = page.getByRole("dialog");
  check((await dlg.count()) === 1 && calls.slice(b2).includes("club_slots") && (await dlg.getAttribute("aria-label")).includes(first), `C2 tapping ${first} reads club_slots and opens the panel for that time`, `${calls.slice(b2).join(",")} ${await dlg.getAttribute("aria-label").catch(() => "")}`);
  const n0 = q(`select count(*) from bookings where player_id = '${PLAYER}' and status = 'confirmed'`);
  await dlg.getByRole("button", { name: /^Reserve/ }).click();
  await page.waitForURL(/\/bookings\//, { timeout: 15000 }).catch(() => {});
  const booked = q(`select count(*) from bookings b where b.player_id = '${PLAYER}' and b.status = 'confirmed' and to_char(b.start_at at time zone '${TZ}', 'YYYY-MM-DD HH24:MI') = '${day} ${first}'`);
  check(/\/bookings\//.test(page.url()) && booked === "1" && Number(q(`select count(*) from bookings where player_id = '${PLAYER}' and status = 'confirmed'`)) === Number(n0) + 1,
    `C4 Reserve books ${first} once (book_at_desk) and opens the booking page`, `${page.url()} booked=${booked}`);
} catch (e) {
  bad("journey stopped", String(e?.message ?? e).split("\n").slice(0, 4).join(" "));
  const shot = process.env.E2E_SHOT ?? "/tmp/courtbook-api/e2e-failure.png";
  try { await current?.screenshot({ path: shot }); console.log(`     screenshot: ${shot}; url ${current?.url()}`); } catch { /* gone */ }
} finally {
  await browser.close();
}
console.log(`summary: ${oks} ok, ${fails} FAIL`);
process.exit(fails ? 1 : 0);
