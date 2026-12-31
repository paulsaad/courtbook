// 0128 walk-in request ids in a real browser against the local database (campaign workstream 3). Each step acts through
// the page and checks the database afterwards. Lost answers are made by letting a request reach the database and then
// dropping its answer (Playwright route: fetch, then abort); "offline" checks drop the outcome lookup too.
//   J1 lost answer, calendar unreadable: uncertain; the submission is kept in the browser; one booking in the database
//   J2 the page is reloaded: "Not confirmed yet" with Check; Check finds it saved; still one booking
//   J3 the tab is closed and a new one opened: the same
//   J4 a second tab, its sheet already open, submits the same details after the first tab's answer was lost: the same
//      request id (shared browser storage), "Already saved"
//   J5 the booking is moved by someone else before the check: saved (the moved one); no second booking
//   J6 the booking is cancelled before the check: saved (cancelled since); not booked again
//   J7 the request never reached the database (network down): Check says not saved; Book it now books ONCE, with the
//      same request id
//   J8 the receptionist loses access meanwhile: nothing is booked by the stored submission
//   J9 a double click on Add booking: one booking
//   J10 a stored submission older than a day: dropped with a notice to check the calendar
//   J11 another receptionist signs in on the same browser: the first one's unconfirmed walk-in is neither shown nor kept
//   J12 Discard closes the request id: the request arriving afterwards is refused (request_withdrawn)
//   J13 Discard of a request that landed although the check said not received: reported saved, one booking
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { jwt, API_URL, API_DB } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL;
const STAFF = "e2e00000-0000-4000-8000-000000000001";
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
const day = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + Number(process.env.E2E_WALKIN_DAY ?? 7) * 86400e3));
const CLUB = q("select id from clubs where slug = 'batroun'");
const atLocal = (t) => q(`select ((date '${day}' + time '${t}') at time zone '${TZ}')::text`);
const cal = `${WEB}/staff/batroun?date=${day}`;
const SKEY = `matchslot.desk.walkins.${CLUB}.${STAFF}`;   // §4: per club AND staff account
const named = (n) => q(`select count(*) from bookings where club_id = '${CLUB}' and guest_name = '${n}'`);
const namedConfirmed = (n) => q(`select count(*) from bookings where club_id = '${CLUB}' and guest_name = '${n}' and status = 'confirmed'`);
const stored = (p) => p.evaluate((k) => localStorage.getItem(k) ?? "[]", SKEY);
async function loseAnswer(ctx, alsoOutcome, notEvenSent = false) {
  await ctx.route("**/rest/v1/rpc/staff_book_req", async (r) => { if (!notEvenSent) await r.fetch().catch(() => {}); await r.abort("connectionreset"); });
  if (alsoOutcome) await ctx.route("**/rest/v1/rpc/desk_request_outcome", (r) => r.abort("connectionreset"));
}
async function online(ctx) { await ctx.unrouteAll({ behavior: "ignoreErrors" }); }

let current = null;
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addCookies(await sessionCookies(STAFF));
  let page = await ctx.newPage(); current = page;
  page.setDefaultTimeout(15000);
  await page.goto(cal, { waitUntil: "networkidle" });
  const grid = () => page.getByRole("group", { name: /^Courts, / });
  await grid().waitFor();
  const free = await grid().getByRole("button", { name: /^Add booking / }).evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  const slots = free.map((l) => { const m = /^Add booking (.+) (\d\d:\d\d)$/.exec(l); return { court: m[1], t: m[2] }; });
  const mins = (t) => +t.slice(0, 2) * 60 + +t.slice(3);
  // seven separate free windows; J8 and J9 reuse the one J5 moves away from (J8 books nothing)
  const wins = [];
  for (const c of [...new Set(slots.map((s) => s.court))]) {
    const on = new Set(slots.filter((s) => s.court === c).map((s) => mins(s.t))); let last = -1e9;
    for (const m of [...on].sort((a, b) => a - b)) if (m - last >= 120 && [0, 30, 60, 90].every((d) => on.has(m + d))) { wins.push({ court: c, t: `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}` }); last = m; }
  }
  if (wins.length < 10) throw new Error(`only ${wins.length} free two-hour windows on ${day}`);
  console.log(`     ${day}: ${wins.length} windows`);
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

  const bannerText = async (p) => (await p.getByTestId("pending-walkins").count()) ? await p.getByTestId("pending-walkins").innerText() : "";
  async function checkAll(p) {
    for (let i = 0; i < 3 && (await p.getByRole("button", { name: "Check" }).count()); i++) { await p.getByRole("button", { name: "Check" }).first().click(); await p.waitForTimeout(1500); }
  }

  // ---- J1 / J2 -----------------------------------------------------------------------------------------------------
  await loseAnswer(ctx, true);
  await addBooking(page, wins[0].court, wins[0].t, "Walk-in J1", null);
  await page.getByText(/may have been saved|Couldn't confirm/).first().waitFor().catch(() => {});
  check(named("Walk-in J1") === "1", "J1a the request reached the database: one booking", named("Walk-in J1"));
  check((await stored(page)).includes("Walk-in J1"), "J1b the unresolved submission is kept in the browser (survives a refresh)", await stored(page));
  await online(ctx);
  await page.reload({ waitUntil: "networkidle" });
  check((await bannerText(page)).includes("Not confirmed yet: a walk-in for Walk-in J1"), "J2a after a reload the desk is shown the unresolved walk-in", await bannerText(page));
  await checkAll(page);
  check(!(await bannerText(page)).includes("Walk-in J1") && named("Walk-in J1") === "1", "J2b Check finds it saved; still exactly one booking", `${await bannerText(page)} / ${named("Walk-in J1")}`);

  // ---- J3 close and reopen -----------------------------------------------------------------------------------------
  await loseAnswer(ctx, true);
  await addBooking(page, wins[1].court, wins[1].t, "Walk-in J3", null);
  await page.waitForTimeout(2500);
  await page.close();
  await online(ctx);
  page = await ctx.newPage(); current = page; page.setDefaultTimeout(15000);
  await page.goto(cal, { waitUntil: "networkidle" });
  check((await bannerText(page)).includes("Walk-in J3"), "J3a a new tab after closing the old one shows the unresolved walk-in", await bannerText(page));
  await checkAll(page);
  check(!(await bannerText(page)).includes("Walk-in J3") && named("Walk-in J3") === "1", "J3b resolved as saved; one booking", named("Walk-in J3"));

  // ---- J4 two tabs: the second tab's sheet is already open on the same cell when the first tab's answer is lost --------
  const tab2 = await ctx.newPage(); tab2.setDefaultTimeout(15000);
  await tab2.goto(cal, { waitUntil: "networkidle" });
  const d4 = await openCell(tab2, wins[2].court, wins[2].t);
  await d4.getByRole("combobox", { name: "Customer name" }).fill("Walk-in J4");
  const len4 = d4.getByRole("radiogroup", { name: "Booking length" }).getByRole("radio").first();
  if (await len4.count()) await len4.click();
  await loseAnswer(ctx, true);
  await addBooking(page, wins[2].court, wins[2].t, "Walk-in J4", null);
  await page.waitForTimeout(2500);
  await online(ctx);
  await d4.getByRole("button", { name: "Add booking" }).click();
  await tab2.waitForTimeout(2500);
  const shown4 = (await tab2.locator("[role=status], [role=alert]").allInnerTexts()).join(" | ");
  check(named("Walk-in J4") === "1", "J4a the second tab's identical submission did not book again", named("Walk-in J4"));
  check(shown4.includes("Already saved") && q(`select count(*) from staff_book_requests r join bookings b on b.id = r.booking_id where b.guest_name = 'Walk-in J4'`) === "1",
    "J4b the second tab reused the first tab's request id: 'Already saved' (not 'slot taken'), one request row", shown4.slice(0, 200));
  await tab2.close();
  await page.reload({ waitUntil: "networkidle" }); await checkAll(page);

  // ---- J5 moved before the check -----------------------------------------------------------------------------------
  await loseAnswer(ctx, true);
  await addBooking(page, wins[3].court, wins[3].t, "Walk-in J5", null);
  await page.waitForTimeout(2500);
  await online(ctx);
  const target = wins[4];
  q(`alter table bookings disable trigger user; update bookings set court_id = (select id from courts where club_id = '${CLUB}' and name = '${target.court}'), start_at = '${atLocal(target.t)}', end_at = end_at - start_at + '${atLocal(target.t)}'::timestamptz where guest_name = 'Walk-in J5'; alter table bookings enable trigger user;`);
  await page.reload({ waitUntil: "networkidle" }); await checkAll(page);
  check(!(await bannerText(page)).includes("Walk-in J5") && named("Walk-in J5") === "1", "J5 moved by someone else before the check: found saved; no second booking", named("Walk-in J5"));

  // ---- J6 cancelled before the check -------------------------------------------------------------------------------
  await loseAnswer(ctx, true);
  await addBooking(page, wins[5].court, wins[5].t, "Walk-in J6", null);
  await page.waitForTimeout(2500);
  await online(ctx);
  q(`alter table bookings disable trigger user; update bookings set status = 'cancelled', cancelled_at = now() where guest_name = 'Walk-in J6'; alter table bookings enable trigger user;`);
  await page.reload({ waitUntil: "networkidle" }); await checkAll(page);
  check(!(await bannerText(page)).includes("Walk-in J6") && named("Walk-in J6") === "1" && namedConfirmed("Walk-in J6") === "0", "J6 cancelled before the check: found (cancelled since); not booked again", `${named("Walk-in J6")}/${namedConfirmed("Walk-in J6")}`);

  // ---- J7 never reached the database ---------------------------------------------------------------------------------
  await loseAnswer(ctx, true, true);
  await addBooking(page, wins[6].court, wins[6].t, "Walk-in J7", null);
  await page.waitForTimeout(2500);
  const id7 = JSON.parse(await stored(page)).find((p) => p.w.name === "Walk-in J7")?.id;
  check(named("Walk-in J7") === "0" && !!id7, "J7a network down: nothing in the database; the submission is kept", `${named("Walk-in J7")} ${id7}`);
  await online(ctx);
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Check" }).first().click();
  await page.getByRole("button", { name: "Book it now" }).waitFor();
  await page.getByRole("button", { name: "Book it now" }).click(); await page.getByRole("button", { name: "Book it now" }).click({ timeout: 1500 }).catch(() => {});
  await page.waitForTimeout(2500);
  check(named("Walk-in J7") === "1" && q(`select count(*) from staff_book_requests where request_id = '${id7}'`) === "1", "J7b Check says not saved; Book it now books ONCE, with the same request id", `${named("Walk-in J7")}`);

  // ---- J8 access removed meanwhile -----------------------------------------------------------------------------------
  await loseAnswer(ctx, true, true);
  await addBooking(page, wins[3].court, wins[3].t, "Walk-in J8", null);
  await page.waitForTimeout(2500);
  await online(ctx);
  const staffRows = q(`select count(*) from club_staff where profile_id = '${STAFF}' and club_id = '${CLUB}'`);
  // 15 Dec (#500): restore the member's ROLE too. Re-inserting without it made the demo club's manager a receptionist
  // (the column's default) for every journey after this one (route_access saw a receptionist as "desk").
  const hasRole = q("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'club_staff' and column_name = 'role'") === "1";
  const staffRole = staffRows === "1" && hasRole ? q(`select role from club_staff where profile_id = '${STAFF}' and club_id = '${CLUB}'`) : "";
  q(`delete from club_staff where profile_id = '${STAFF}' and club_id = '${CLUB}'`);
  await page.reload({ waitUntil: "networkidle" }).catch(() => {});
  await checkAll(page).catch(() => {});
  if (await page.getByRole("button", { name: "Book it now" }).count()) await page.getByRole("button", { name: "Book it now" }).click().catch(() => {});
  await page.waitForTimeout(1500);
  check(named("Walk-in J8") === "0", "J8 the receptionist lost access before retrying: the stored submission books nothing", named("Walk-in J8"));
  if (staffRows === "1") q(staffRole ? `insert into club_staff (club_id, profile_id, role) values ('${CLUB}', '${STAFF}', '${staffRole}') on conflict do nothing`
                                      : `insert into club_staff (club_id, profile_id) values ('${CLUB}', '${STAFF}') on conflict do nothing`);
  await page.evaluate((k) => localStorage.removeItem(k), SKEY);

  // ---- J9 double click -----------------------------------------------------------------------------------------------
  await page.goto(cal, { waitUntil: "networkidle" });
  const d9 = await openCell(page, wins[3].court, wins[3].t);
  await d9.getByRole("combobox", { name: "Customer name" }).fill("Walk-in J9");
  const add = d9.getByRole("button", { name: "Add booking" });
  await Promise.all([add.click(), add.click({ timeout: 1000 }).catch(() => {}), add.dblclick({ timeout: 1000 }).catch(() => {})]);
  await page.waitForTimeout(2500);
  check(named("Walk-in J9") === "1", "J9 several quick clicks on Add booking: one booking", named("Walk-in J9"));

  // ---- J10 expired ---------------------------------------------------------------------------------------------------
  await page.evaluate(([k, at]) => localStorage.setItem(k, JSON.stringify([{ id: crypto.randomUUID(), key: "x", at, w: { club: "x", court: "x", start: new Date().toISOString(), end: new Date().toISOString(), name: "Walk-in J10", phone: "" } }])), [SKEY, Date.now() - 25 * 3600e3]);
  await page.reload({ waitUntil: "networkidle" });
  const shown10 = (await page.locator("[role=status]").allInnerTexts()).join(" | ");
  check(shown10.includes("more than a day ago") && !(await bannerText(page)).includes("Walk-in J10"), "J10 an unresolved walk-in older than a day is dropped, with a notice to check the calendar", shown10.slice(0, 200));

  // ---- J11 another receptionist signs in on the same browser (§4) -----------------------------------------------------
  const STAFF_B = "e2e00000-0000-4000-8000-000000000021";
  q(`insert into auth.users (id, email) values ('${STAFF_B}', 'desk2@e2e.test') on conflict do nothing`);
  q(`update profiles set name = 'Desk Two' where id = '${STAFF_B}'`);
  q(`insert into club_staff (club_id, profile_id) values ('${CLUB}', '${STAFF_B}') on conflict do nothing`);
  await page.goto(cal, { waitUntil: "networkidle" });
  await loseAnswer(ctx, true, true);
  await addBooking(page, wins[7].court, wins[7].t, "Walk-in J11", "70 999 011");
  await page.waitForTimeout(2500);
  await online(ctx);
  const a11 = await stored(page);
  await ctx.clearCookies(); await ctx.addCookies(await sessionCookies(STAFF_B));
  await page.goto(cal, { waitUntil: "networkidle" });
  await page.waitForTimeout(1000);
  const leftA = await page.evaluate((k) => localStorage.getItem(k), SKEY);
  const anyA = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("matchslot.desk.walkins.")).map((k) => localStorage.getItem(k)).join(""));
  check(a11.includes("Walk-in J11") && !(await bannerText(page)).includes("Walk-in J11") && leftA === null && !anyA.includes("Walk-in J11") && !anyA.includes("999011"),
    "J11 another receptionist signs in on this browser: the first one's unconfirmed walk-in (guest name and phone) is not shown and is removed from the browser",
    `before ${a11.length} chars; banner "${(await bannerText(page)).slice(0, 80)}"; left ${leftA}`);
  check(named("Walk-in J11") === "0", "J11b nothing was booked by it", named("Walk-in J11"));
  await ctx.clearCookies(); await ctx.addCookies(await sessionCookies(STAFF));

  // ---- J12 Discard closes the request: one still on its way is refused when it arrives (§4) ---------------------------
  await page.goto(cal, { waitUntil: "networkidle" });
  await loseAnswer(ctx, true, true);
  await addBooking(page, wins[8].court, wins[8].t, "Walk-in J12", null);
  await page.waitForTimeout(2500);
  const id12 = JSON.parse(await stored(page)).find((p) => p.w.name === "Walk-in J12")?.id;
  await online(ctx);
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Check" }).first().click();
  await page.getByRole("button", { name: "Discard" }).waitFor();
  await page.getByRole("button", { name: "Discard" }).click();
  await page.waitForTimeout(2000);
  let late12 = "no id";
  if (id12) { try { late12 = q(`set role authenticated; set request.jwt.claim.sub = '${STAFF}'; select coalesce((select booking_id::text from staff_book_req('${CLUB}', (select id from courts where club_id = '${CLUB}' and name = '${wins[8].court}'), '${atLocal(wins[8].t)}', '${atLocal(wins[8].t)}'::timestamptz + interval '1 hour', 'Walk-in J12', null, '${id12}')), 'none')`.replace(/\n/g, " ")); } catch (e) { late12 = /request_withdrawn/.test(String(e)) ? "request_withdrawn" : `error: ${String(e).slice(0, 160)}`; } }
  check(!(await bannerText(page)).includes("Walk-in J12") && named("Walk-in J12") === "0", "J12a Discard of a submission the database never received: gone from the desk, nothing booked", named("Walk-in J12"));
  check(late12 === "request_withdrawn", "J12b that request arriving afterwards (it was still on its way) is refused: request_withdrawn, nothing booked", late12);
  check(named("Walk-in J12") === "0", "J12c still nothing booked", named("Walk-in J12"));

  // ---- J13 Discard of a request that DID land although the check said not saved: reported saved, not booked twice ----
  await page.goto(cal, { waitUntil: "networkidle" });
  await loseAnswer(ctx, true);                                      // it lands; its answer and the check are lost
  await addBooking(page, wins[9].court, wins[9].t, "Walk-in J13", null);
  await page.waitForTimeout(2500);
  await online(ctx);
  // the check answers "not received" (as if the request were still on its way when it ran)
  await ctx.route("**/rest/v1/rpc/desk_request_outcome", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Check" }).first().click();
  await page.getByRole("button", { name: "Discard" }).waitFor();
  await page.getByRole("button", { name: "Discard" }).click();
  await page.waitForTimeout(2000);
  await online(ctx);
  const shown13 = (await page.locator("[role=status]").allInnerTexts()).join(" | ");
  check(shown13.includes("Not discarded: that walk-in was saved") && named("Walk-in J13") === "1", "J13 Discard of one that landed: the desk is told it was saved (not discarded), one booking", `${named("Walk-in J13")} ${shown13.slice(0, 160)}`);
} catch (e) {
  bad("journey stopped", String(e?.message ?? e).split("\n").slice(0, 4).join(" "));
  const shot = process.env.E2E_SHOT ?? "/tmp/courtbook-api/e2e-failure.png";
  try { await current?.screenshot({ path: shot }); console.log(`     screenshot: ${shot}; url ${current?.url()}`); } catch { /* gone */ }
} finally {
  await browser.close();
}
console.log(`summary: ${oks} ok, ${fails} FAIL`);
process.exit(fails ? 1 : 0);
