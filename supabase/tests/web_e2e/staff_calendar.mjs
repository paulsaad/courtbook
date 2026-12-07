// A desk day in the staff calendar, driven in Chrome through the real website and the real database API (see
// staff_calendar.sh). Every step acts through the page as a person would (labels and buttons a screen reader names) and
// checks the result in the database, not only on the screen.
//   S1  the desk opens the club's calendar for a day; a signed-out visitor is sent to sign in
//   S2  a walk-in booking from an empty slot (name, phone, length)
//   S3  a player takes a slot while the desk's form is open: the desk's save is refused, one booking stays
//   S4  move the walk-in to a later time (same price) — the move the database checks against what the desk saw (0099)
//   S5  block a slot instead of booking it, then remove the block
//   S6  cancel the walk-in; it leaves the grid and shows in the List view's cancelled bookings
//   S7  staff of one club cannot open another club's calendar
//   S8  the same calendar on a phone-sized screen: add a booking
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { jwt, API_URL, API_DB } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL;
const STAFF = "e2e00000-0000-4000-8000-000000000001", PLAYER = "e2e00000-0000-4000-8000-000000000002";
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

/** The session cookies @supabase/ssr itself writes for this user (the format the website reads). */
async function sessionCookies(sub) {
  const token = jwt({ sub, role: "authenticated", email: `${sub}@e2e.test`, amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: crypto.randomUUID() });
  const jar = [];
  const sb = createServerClient(API_URL, jwt({ role: "anon" }), { cookies: { getAll: () => jar, setAll: (cs) => { for (const c of cs) { const i = jar.findIndex((x) => x.name === c.name); if (i >= 0) jar.splice(i, 1); if (c.value) jar.push({ name: c.name, value: c.value }); } } } });
  const { error } = await sb.auth.setSession({ access_token: token, refresh_token: "e2e-no-refresh" });
  if (error) throw new Error(`setSession: ${error.message}`);
  return jar.map((c) => ({ name: c.name, value: c.value, url: WEB }));
}

// a day three days ahead, in the club's time zone
const TZ = q("select timezone from clubs where slug = 'batroun'");
const day = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + 3 * 86400e3));
const CLUB = q("select id from clubs where slug = 'batroun'");
const atLocal = (t) => q(`select ((date '${day}' + time '${t}') at time zone '${TZ}')::text`);
const bookingsAt = (court, t) => q(`select count(*) from bookings b join courts k on k.id = b.court_id where k.club_id = '${CLUB}' and k.name = '${court}' and b.status = 'confirmed' and b.start_at = '${atLocal(t)}'`);
const cal = `${WEB}/staff/batroun?date=${day}`;

let current = null;   // the page in use, for a screenshot if a step stops
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
try {
  // ---- S1 -------------------------------------------------------------------------------------------------------
  const anon = await browser.newContext();
  const ap = await anon.newPage();
  await ap.goto(cal);
  // the page answers with a streamed redirect that the browser follows once loaded
  await ap.waitForURL((u) => u.pathname === "/login", { timeout: 15000 }).catch(() => {});
  check(new URL(ap.url()).pathname === "/login", "S1a a signed-out visitor opening the calendar is sent to sign in", ap.url());
  await anon.close();

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addCookies(await sessionCookies(STAFF));
  const page = await ctx.newPage(); current = page;
  page.setDefaultTimeout(15000);
  await page.goto(cal, { waitUntil: "networkidle" });
  const grid = page.getByRole("group", { name: /^Courts, / });
  await grid.waitFor();
  const adds = grid.getByRole("button", { name: /^Add booking / });
  const free = await adds.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  check(free.length >= 6, `S1b the desk sees the club's calendar for ${day} with free slots (${free.length})`);
  // five separate free windows on one court, each with two clear hours (no booking length can reach the next)
  const parse = (l) => { const m = /^Add booking (.+) (\d\d:\d\d)$/.exec(l); return { court: m[1], t: m[2] }; };
  const slots = free.map(parse);
  const mins = (t) => +t.slice(0, 2) * 60 + +t.slice(3);
  const windows = (c) => {
    const on = new Set(slots.filter((s) => s.court === c).map((s) => mins(s.t)));
    const out = []; let last = -1e9;
    for (const m of [...on].sort((a, b) => a - b)) {
      if (m - last >= 180 && [0, 30, 60, 90].every((d) => on.has(m + d))) { out.push(m); last = m; }
    }
    return out.map((m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  };
  const court = [...new Set(slots.map((s) => s.court))].find((c) => windows(c).length >= 5);
  if (!court) throw new Error("no court with five free two-hour windows that day");
  const [T1, T2, T3, T4, T5] = windows(court);
  console.log(`     court ${court}; walk-in ${T1}, contested ${T2}, move to ${T3}, block ${T4}, phone ${T5}`);

  // ---- S2 walk-in -----------------------------------------------------------------------------------------------
  /** Click a free cell until its dialog is open (a click before the page has hydrated does nothing; opening is
   *  idempotent, so a second click cannot book twice). */
  async function openCell(p, courtName, t) {
    const cell = p.getByRole("button", { name: `Add booking ${courtName} ${t}` });
    for (let i = 0; i < 4; i++) {
      await cell.click();
      if (await p.getByRole("dialog").waitFor({ timeout: 3000 }).then(() => true, () => false)) return p.getByRole("dialog");
    }
    throw new Error(`the dialog for ${courtName} ${t} did not open`);
  }
  async function addBooking(p, courtName, t, name, phone) {
    const dlg = await openCell(p, courtName, t);
    await dlg.getByRole("combobox", { name: "Customer name" }).fill(name);
    if (phone) await dlg.getByLabel("Phone (optional)").fill(phone);
    const len = dlg.getByRole("radiogroup", { name: "Booking length" }).getByRole("radio").first();
    if (await len.count()) await len.click();
    await dlg.getByRole("button", { name: "Add booking" }).click();
    return dlg;
  }
  await addBooking(page, court, T1, "Walk-in Karim", "+96171555111");
  const walkIn = page.getByRole("button", { name: new RegExp(`^Walk-in Karim, [0-9:–]+, desk booking.*, ${court}$`) });
  await walkIn.first().waitFor({ timeout: 15000 }).catch(() => {});
  check(await walkIn.count() > 0, `S2a the walk-in at ${T1} appears on ${court} as a desk booking`);
  check(bookingsAt(court, T1) === "1", "S2b the database has exactly one confirmed booking at that time", bookingsAt(court, T1));
  check(q(`select count(*) from bookings where guest_name = 'Walk-in Karim' and club_id = '${CLUB}' and player_id is null`) === "1",
    "S2c it is recorded as a desk booking with the customer's name (no player account)");

  // ---- S3 a player takes the slot while the desk's form is open -------------------------------------------------
  const dlg = await openCell(page, court, T2);
  await dlg.getByRole("combobox", { name: "Customer name" }).fill("Walk-in Late");
  const courtId = q(`select id from courts where club_id = '${CLUB}' and name = '${court}'`);
  // the player books the same hour through the API meanwhile (service key: the slot is simply taken)
  q(`insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, created_by)
     values ('${CLUB}', '${courtId}', '${PLAYER}', '${atLocal(T2)}', '${atLocal(T2)}'::timestamptz + interval '1 hour', 'confirmed', 'app', '${PLAYER}')`);
  const len = dlg.getByRole("radiogroup", { name: "Booking length" }).getByRole("radio").first();
  if (await len.count()) await len.click();
  await dlg.getByRole("button", { name: "Add booking" }).click();
  await page.waitForTimeout(2500);
  check(bookingsAt(court, T2) === "1", "S3a the desk's save does not create a second booking on the taken hour (database constraint)", bookingsAt(court, T2));
  check(q(`select count(*) from bookings where guest_name = 'Walk-in Late'`) === "0", "S3b no desk booking was recorded for it");
  const said = await page.locator("[role=status], [role=alert], [role=dialog]").allInnerTexts();
  check(said.some((s) => /taken|no longer free|already|booked|not free|isn.t free|someone/i.test(s)), "S3c the desk is told the time is no longer free", said.join(" | ").slice(0, 200));
  await page.goto(cal, { waitUntil: "networkidle" });
  await grid.waitFor();

  // ---- S4 move the walk-in to a later time ----------------------------------------------------------------------
  await walkIn.first().click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Move" }).click();
  await sheet.getByLabel("Start").selectOption(T3);
  const save = sheet.getByRole("button", { name: /^Save move/ });
  await save.waitFor();
  for (let i = 0; i < 20 && (await save.isDisabled()); i++) await page.waitForTimeout(250);   // the price is checked first
  const agree = sheet.getByRole("checkbox");
  if (await agree.count()) await agree.first().check();
  await save.click();
  await page.waitForTimeout(2500);
  check(bookingsAt(court, T3) === "1" && bookingsAt(court, T1) === "0", `S4a the walk-in moved from ${T1} to ${T3} in the database`,
    `at ${T1}: ${bookingsAt(court, T1)}, at ${T3}: ${bookingsAt(court, T3)}`);
  await page.goto(cal, { waitUntil: "networkidle" }); await grid.waitFor();
  check(await page.getByRole("button", { name: new RegExp(`^Walk-in Karim, ${T3}–[0-9:]+, desk booking.*, ${court}$`) }).count() > 0, `S4b the calendar shows it at ${T3}`);

  // ---- S5 block instead of booking, then remove ------------------------------------------------------------------
  const bd = await openCell(page, court, T4);
  await bd.getByRole("button", { name: "Block this time instead" }).click();
  await bd.getByLabel("Block reason").fill("Net repair");
  await bd.getByRole("button", { name: "Block this time" }).click();
  const blockBtn = page.getByRole("button", { name: new RegExp(`^Net repair, [0-9:–]+, ${court}, blocked$`) });
  await blockBtn.first().waitFor({ timeout: 15000 }).catch(() => {});
  check(await blockBtn.count() > 0, `S5a the block appears at ${T4}`);
  check(q(`select count(*) from blocks where club_id = '${CLUB}' and reason = 'Net repair'`) === "1", "S5b the database has the block");
  await blockBtn.first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove block" }).click();
  await page.waitForTimeout(2000);
  check(q(`select count(*) from blocks where club_id = '${CLUB}' and reason = 'Net repair'`) === "0", "S5c removing it deletes it in the database");

  // ---- S6 cancel the walk-in -------------------------------------------------------------------------------------
  await page.goto(cal, { waitUntil: "networkidle" }); await grid.waitFor();
  await page.getByRole("button", { name: new RegExp(`^Walk-in Karim, [0-9:–]+, desk booking.*, ${court}$`) }).first().click();
  const cs = page.getByRole("dialog");
  await cs.getByRole("button", { name: "Cancel booking" }).click();
  await cs.getByRole("button", { name: "Confirm cancellation" }).click();
  await page.waitForTimeout(2500);
  check(q(`select status from bookings where guest_name = 'Walk-in Karim'`) === "cancelled", "S6a the walk-in is cancelled in the database");
  await page.goto(cal, { waitUntil: "networkidle" }); await grid.waitFor();
  check(await page.getByRole("button", { name: new RegExp(`^Walk-in Karim, [0-9:–]+, desk booking.*, ${court}$`) }).count() === 0, "S6b it is no longer on the grid");
  // the day's cancelled bookings are listed in the List view (F3)
  await page.goto(`${cal}&view=list`, { waitUntil: "networkidle" });
  const crow = page.getByTestId("cancelled-row").filter({ hasText: "Walk-in Karim" });
  await crow.first().waitFor({ timeout: 10000 }).catch(() => {});
  check(await crow.count() > 0, "S6c it is listed among the day's cancelled bookings (List view)");

  // ---- S7 another club's calendar --------------------------------------------------------------------------------
  await page.goto(`${WEB}/staff/other-club-e2e?date=${day}`, { waitUntil: "networkidle" });
  check(await page.getByText("You are not staff at Other Club.").count() > 0, "S7a staff of one club are refused another club's calendar");
  check(await page.getByRole("group", { name: /^Courts, / }).count() === 0, "S7b and see none of its courts");
  await ctx.close();

  // ---- S8 phone-sized screen -------------------------------------------------------------------------------------
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await phone.addCookies(await sessionCookies(STAFF));
  const pp = await phone.newPage(); current = pp;
  pp.setDefaultTimeout(15000);
  await pp.goto(cal, { waitUntil: "networkidle" });
  await pp.getByRole("group", { name: /^Courts, / }).waitFor();
  const pt = T5;
  await addBooking(pp, court, pt, "Walk-in Phone", null);
  await pp.waitForTimeout(2500);
  check(bookingsAt(court, pt) === "1" && q(`select count(*) from bookings where guest_name = 'Walk-in Phone' and status = 'confirmed'`) === "1",
    `S8 on a phone-sized screen the desk adds a booking at ${pt}`);
  await phone.close();
} catch (e) {
  bad("journey stopped", String(e?.message ?? e).split("\n").slice(0, 4).join(" "));
  const shot = process.env.E2E_SHOT ?? "/tmp/courtbook-api/e2e-failure.png";
  try {
    await current?.screenshot({ path: shot, fullPage: false });
    const shown = await current?.locator("[role=dialog], [role=status], [role=alert]").allInnerTexts();
    console.log(`     screenshot: ${shot}; url ${current?.url()}; shown: ${(shown ?? []).join(" | ").replace(/\s+/g, " ").slice(0, 300)}`);
  } catch { /* the page is gone */ }
} finally {
  await browser.close();
}
console.log(`summary: ${oks} ok, ${fails} FAIL`);
process.exit(fails ? 1 : 0);
