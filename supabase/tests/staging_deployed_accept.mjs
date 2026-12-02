// Acceptance of the website ACTUALLY DEPLOYED on staging (the courtbook-staging project's staging-web address), in a real
// browser. web_accept tests this branch's website built inside the runner; this tests what Vercel serves.
//   D0  identity: staging-web is at EXPECTED_SHA; Vercel built that commit for courtbook-staging ("Deployment has
//       completed", not skipped by the ignore rule); the address serves the new build (a response only it gives)
//   D1  /api/health answers 200 {"ok":true} (the deployed server reaches its database)
//   D2  a signed-out visitor sees the demo club's page
//   S*  the staff calendar on a temporary court of the demo club (zz-dep-<run>): sign-in redirect, the day's grid, a walk-in,
//       a player taking an hour while the desk's form is open (refused, told), a move, a block added and removed, a
//       cancellation (gone from the grid, in the List view's cancelled bookings), another club refused, a phone-sized
//       screen
// ORDER (review of #176, 2 Dec): D0–D1 are a PREFLIGHT that reads only. Nothing is written to the staging database before
// every preflight check has passed; a failed preflight stops the run at once, with 0 writes (counted: every write goes
// through write() or account(), and the count is printed and asserted).
// Fixtures belong to THIS run only: accounts dep-<tag>-<run>@courtbook.test (real Supabase Auth accounts, password
// sign-in through @supabase/ssr exactly as web_accept does), the temporary court zz-dep-<run> in the demo club and a
// hidden club zz-dep-<run>, where <run> is unique to the run. Cleanup selects exactly those names, so it can never touch
// another run's data, nor existing clubs, courts, players, bookings or blocks. It runs after the journey, on failure and
// on cancellation, and only if this run wrote anything; Z1 checks it.
//
// STAGING (staging-db action deployed_accept): DB, STAGING_SUPABASE_URL, STAGING_ANON_KEY, STAGING_SERVICE_ROLE_KEY,
//   EXPECTED_REF, BYPASS (Vercel protection bypass for automation), EXPECTED_SHA, GITHUB_TOKEN, GITHUB_REPOSITORY,
//   PW_MODULE (playwright-core), CHROME.
// LOCAL rehearsal (MODE=local, supabase/tests/staging_deployed_local.sh): the same steps against a local build behind a
//   stand-in for Vercel's login wall; sessions are signed locally; identity (D0a, D0b) reads GitHub answers from
//   GH_FIXTURE (a JSON file standing in for the API), so the same checks and their refusals are exercised.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";

const MODE = process.env.MODE ?? "staging";
const STAGING_HOST = "courtbook-staging-git-staging-web-paul-bc50.vercel.app";   // the same address deletion-retry.yml targets
const WEB = MODE === "local" ? process.env.WEB_URL : `https://${STAGING_HOST}`;
const BYPASS = process.env.BYPASS ?? "";
const SHOTS = process.env.SHOTS ?? "/tmp/deployed-accept"; mkdirSync(SHOTS, { recursive: true });
const req = createRequire(import.meta.url);
const { chromium } = req(`${process.env.PW_MODULE ?? "/tmp/tools/node_modules"}/playwright-core`);
const { createServerClient } = await import("@supabase/ssr");
const { createClient } = await import("@supabase/supabase-js");

// ---- environment and refusals ------------------------------------------------------------------------------------
let URL_, ANON, SERVICE, sqlArgs;
if (MODE === "staging") {
  const DB = process.env.DB, REF = process.env.EXPECTED_REF;
  URL_ = process.env.STAGING_SUPABASE_URL?.trim(); ANON = process.env.STAGING_ANON_KEY?.trim(); SERVICE = process.env.STAGING_SERVICE_ROLE_KEY?.trim();
  if (!DB || !URL_ || !ANON || !SERVICE || !REF || !BYPASS || !process.env.EXPECTED_SHA) { console.log("missing environment"); process.exit(2); }
  if ([DB, URL_].some((v) => v.includes("lgujfbwunokobjxlvpuf"))) { console.log("refusing: LIVE project"); process.exit(2); }
  if (new URL(URL_).host !== `${REF}.supabase.co`) { console.log("refusing: API URL is not the expected staging project"); process.exit(2); }
  sqlArgs = ["psql", [DB, "-X", "-At", "-v", "ON_ERROR_STOP=1"]];
} else {
  if (!WEB || !process.env.API_DB) { console.log("local: WEB_URL and API_DB needed"); process.exit(2); }
  const p = (process.env.PSQL ?? "psql").split(" ");
  sqlArgs = [p[0], [...p.slice(1), "-X", "-At", "-v", "ON_ERROR_STOP=1", "-d", process.env.API_DB]];
}
function sql(q) {
  const r = spawnSync(sqlArgs[0], [...sqlArgs[1], "-c", q], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`sql: ${r.stderr.trim().slice(0, 300)}`);
  return r.stdout.trim();
}
const STAMP = `${Date.now().toString(36)}${randomUUID().replace(/-/g, "").slice(0, 6)}`;   // unique to this run: [a-z0-9]
const COURT_NAME = `zz-dep-${STAMP}`, CLUB_SLUG = `zz-dep-${STAMP}`;
let writes = 0;   // every write to the staging database or its Auth goes through write() or account()
function write(q) { writes++; return sql(q); }
const PW = `T-${randomUUID()}`;
const U = `(select id from auth.users where email like 'dep-%-${STAMP}@courtbook.test')`;   // this run's accounts only
const CLUB = sql("select id from clubs where slug = 'batroun'");
const TZ = sql(`select timezone from clubs where id = '${CLUB}'`);
const COURTS = `(select id from courts where club_id = '${CLUB}' and name = '${COURT_NAME}')`;   // this run's court only
const TESTCLUBS = `(select id from clubs where slug = '${CLUB_SLUG}')`;                            // this run's club only
function cleanup() {
  write(`begin;
    delete from notifications where profile_id in ${U} or actor_id in ${U};
    delete from payments where booking_id in (select id from bookings where court_id in ${COURTS} or player_id in ${U} or created_by in ${U});
    delete from bookings where court_id in ${COURTS} or player_id in ${U} or created_by in ${U};
    delete from blocks where court_id in ${COURTS};
    delete from courts where id in ${COURTS};
    delete from price_rules where club_id in ${TESTCLUBS};
    delete from courts where club_id in ${TESTCLUBS};
    delete from club_staff where profile_id in ${U} or club_id in ${TESTCLUBS};
    delete from clubs where id in ${TESTCLUBS};
    delete from auth.users where email like 'dep-%-${STAMP}@courtbook.test';
    commit;`);
}
const results = [];
const record = (id, what, pass, detail = "") => { results.push({ id, pass }); console.log(`  ${pass ? "ok  " : "FAIL"}  ${id} ${what}${detail && !pass ? ` — ${String(detail).slice(0, 200)}` : ""}`); };
const withBypass = (h = {}) => (BYPASS ? { ...h, "x-vercel-protection-bypass": BYPASS } : h);

// ---- sessions ------------------------------------------------------------------------------------------------------
async function account(tag, name) {
  const email = `dep-${tag}-${STAMP}@courtbook.test`;
  let id;
  writes++;
  if (MODE === "staging") {
    const admin = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await admin.auth.admin.createUser({ email, password: PW, email_confirm: true });
    if (error) throw new Error(`createUser: ${error.message}`);
    id = data.user.id;
  } else {
    id = randomUUID();
    write(`insert into auth.users (id, email) values ('${id}', '${email}')`);
  }
  write(`update profiles set name = '${name}', age_confirmed_at = now(), age_confirmed_via = 'web' where id = '${id}'`);
  return { id, email };
}
async function cookiesFor(who) {
  const jar = [];
  const setAll = (cs) => { for (const c of cs) { const i = jar.findIndex((x) => x.name === c.name); if (i >= 0) jar.splice(i, 1); if (c.value) jar.push({ name: c.name, value: c.value }); } };
  if (MODE === "staging") {
    const ssr = createServerClient(URL_, ANON, { cookies: { getAll: () => jar, setAll } });
    const s = await ssr.auth.signInWithPassword({ email: who.email, password: PW });   // as the website does it
    if (s.error) throw new Error(`signIn: ${s.error.message}`);
  } else {
    const { jwt, API_URL } = await import("./api/lib.mjs");
    const token = jwt({ sub: who.id, role: "authenticated", email: who.email, amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: randomUUID() });
    const ssr = createServerClient(API_URL, jwt({ role: "anon" }), { cookies: { getAll: () => jar, setAll } });
    const { error } = await ssr.auth.setSession({ access_token: token, refresh_token: "local" });
    if (error) throw new Error(`setSession: ${error.message}`);
  }
  return jar.map((c) => ({ name: c.name, value: c.value, url: WEB }));
}
let browser, current = null;
/** A browser context for the deployed site: the protection bypass header is added to requests for that address only
 *  (never to Supabase or anything else). */
async function context(viewport, who) {
  const ctx = await browser.newContext({ viewport, ...(viewport.width < 500 ? { isMobile: true, hasTouch: true } : {}) });
  if (BYPASS) await ctx.route(`${WEB}/**`, (route) => route.continue({ headers: withBypass(route.request().headers()) }));
  if (who) await ctx.addCookies(await cookiesFor(who));
  const page = await ctx.newPage(); page.setDefaultTimeout(20000); current = page;
  return { ctx, page };
}
const settled = { waitUntil: "networkidle", timeout: 60000 };

// ---- D0 identity -------------------------------------------------------------------------------------------------
async function identity() {
  const { stagingIdentity } = await import("./staging_identity.mjs");
  const repo = process.env.GITHUB_REPOSITORY;
  let gh, opts = {};
  if (MODE === "staging") {
    gh = (p) => fetch(`https://api.github.com/repos/${repo}/${p}`, { headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: "application/vnd.github+json" } }).then((r) => r.json());
  } else {
    const fx = JSON.parse((await import("node:fs")).readFileSync(process.env.GH_FIXTURE, "utf8"));
    gh = async (p) => fx[p] ?? {};
    opts = { polls: 1 };
  }
  const id = await stagingIdentity(process.env.EXPECTED_SHA ?? "", gh, opts);   // staging: waits up to 20 min for Vercel
  record("D0a", `staging-web is at the expected commit ${process.env.EXPECTED_SHA.slice(0, 12)}`, id.headOk, id.head);
  record("D0b", "Vercel built that commit for courtbook-staging (completed, not skipped)", id.builtOk, id.built);
}
async function servesNewBuild() {
  // Only the new website answers a signed-out CSV request with a malformed club id by 400 and no-store (#164); the
  // previous one asks to sign in (401). This proves the address serves the new build, not an older deployment.
  const r = await fetch(`${WEB}/api/payments.csv?club=not-a-uuid&month=2026-12`, { headers: withBypass(), redirect: "manual" });
  record("D0c", "the address serves the new build (#164's answer: 400, private no-store)",
    r.status === 400 && /no-store/.test(r.headers.get("cache-control") ?? ""), `HTTP ${r.status} ${r.headers.get("cache-control")}`);
}

const bye = () => { try { if (writes) cleanup(); } finally { process.exit(130); } };
process.on("SIGINT", bye); process.on("SIGTERM", bye);

// ---- PREFLIGHT: reads only; any failure stops here with 0 writes --------------------------------------------------
console.log(`--- deployed site: ${WEB} (${MODE}); this run: ${STAMP}`);
try {
  if (MODE === "staging" || process.env.GH_FIXTURE) await identity();
  await servesNewBuild();
  const h = await fetch(`${WEB}/api/health`, { headers: withBypass() });
  const hb = await h.json().catch(() => null);
  record("D1", "/api/health answers 200 {\"ok\":true}", h.status === 200 && hb?.ok === true, `HTTP ${h.status} ${JSON.stringify(hb)}`);
  const unprotected = await fetch(`${WEB}/api/health`, { redirect: "manual" });
  record("D1b", "without the bypass the address is still behind a login wall", unprotected.status !== 200, `HTTP ${unprotected.status}`);
} catch (e) {
  record("D0", "preflight could not complete", false, String(e?.message ?? e).split("\n")[0]);
}
if (results.some((r) => !r.pass) || writes !== 0) {
  console.log(`PREFLIGHT FAILED (${results.filter((r) => !r.pass).map((r) => r.id).join(" ")}): stopped before any fixture; writes to the staging database: ${writes}`);
  console.log("DEPLOYED ACCEPTANCE: FAIL (preflight)");
  process.exit(1);
}
console.log(`preflight passed; writes so far: ${writes}`);

let exitCode = 0;
try {
  console.log(`--- fixtures: dep-*-${STAMP}@courtbook.test, court ${COURT_NAME}, club ${CLUB_SLUG}`);

  browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const anon = await context({ width: 1280, height: 900 });
  await anon.page.goto(`${WEB}/club/batroun`, settled);
  const clubName = sql(`select name from clubs where id = '${CLUB}'`);
  record("D2", "signed out: the demo club's page is served", await anon.page.getByText(clubName).first().isVisible().catch(() => false));

  // fixtures
  const staff = await account("desk", "zz dep desk"), player = await account("player", "zz dep player");
  write(`insert into club_staff (club_id, profile_id) values ('${CLUB}', '${staff.id}')`);
  write(`insert into courts (club_id, name, sport, surface, sort) values ('${CLUB}', '${COURT_NAME}', 'padel', 'test', 941)`);
  write(`insert into clubs (name, slug, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes)
       values ('zz dep other ${STAMP}', '${CLUB_SLUG}', 30, 6, '08:00', '23:00', 60, 120)`);
  const COURT = sql(`select id from courts where club_id = '${CLUB}' and name = '${COURT_NAME}'`);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + 5 * 86400e3));
  const cal = `${WEB}/staff/batroun?date=${day}`;
  const atLocal = (t) => sql(`select ((date '${day}' + time '${t}') at time zone '${TZ}')::text`);
  const on = (t) => sql(`select count(*) from bookings where court_id = '${COURT}' and status = 'confirmed' and start_at = '${atLocal(t)}'`);

  // S1
  await anon.page.goto(cal, settled);
  await anon.page.waitForURL((u) => u.pathname === "/login", { timeout: 20000 }).catch(() => {});
  record("S1a", "signed out: the staff calendar sends to sign in", new URL(anon.page.url()).pathname === "/login", anon.page.url());
  await anon.ctx.close();
  const desk = await context({ width: 1280, height: 900 }, staff);
  const page = desk.page;
  await page.goto(cal, settled);
  const grid = page.getByRole("group", { name: /^Courts, / });
  await grid.waitFor();
  const free = await grid.getByRole("button", { name: new RegExp(`^Add booking ${COURT_NAME} `) }).evaluateAll((els, pre) => els.map((e) => e.getAttribute("aria-label").slice(pre.length)), `Add booking ${COURT_NAME} `);
  record("S1b", `the desk sees the day's calendar (${day}) with the temporary court free`, free.length >= 10, free.length);
  const mins = (t) => +t.slice(0, 2) * 60 + +t.slice(3);
  const fmt = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const set = new Set(free.map(mins)); const wins = []; let last = -1e9;
  for (const m of [...set].sort((a, b) => a - b)) if (m - last >= 180 && [0, 30, 60, 90].every((d) => set.has(m + d))) { wins.push(fmt(m)); last = m; }
  if (wins.length < 5) throw new Error(`not enough free windows on ${COURT_NAME}: ${wins.join(" ")}`);
  const [T1, T2, T3, T4, T5] = wins;
  async function openCell(p, t) {
    const cell = p.getByRole("button", { name: `Add booking ${COURT_NAME} ${t}` });
    for (let i = 0; i < 4; i++) { await cell.click(); if (await p.getByRole("dialog").waitFor({ timeout: 3000 }).then(() => true, () => false)) return p.getByRole("dialog"); }
    throw new Error(`the dialog for ${t} did not open`);
  }
  async function addBooking(p, t, name) {
    const d = await openCell(p, t);
    await d.getByRole("combobox", { name: "Customer name" }).fill(name);
    const len = d.getByRole("radiogroup", { name: "Booking length" }).getByRole("radio").first();
    if (await len.count()) await len.click();
    await d.getByRole("button", { name: "Add booking" }).click();
  }
  const waitFor = async (fn, ms = 15000) => { for (let i = 0; i < ms / 250 && !fn(); i++) await page.waitForTimeout(250); return fn(); };

  // S2 walk-in
  await addBooking(page, T1, "zz dep walk-in");
  record("S2a", `a walk-in at ${T1} is booked through the calendar`, await waitFor(() => on(T1) === "1"), on(T1));
  record("S2b", "recorded as a desk booking with the customer's name", sql(`select count(*) from bookings where court_id = '${COURT}' and guest_name = 'zz dep walk-in' and player_id is null`) === "1");
  // S3 contested hour
  const dlg = await openCell(page, T2);
  await dlg.getByRole("combobox", { name: "Customer name" }).fill("zz dep late");
  write(`insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, created_by)
       values ('${CLUB}', '${COURT}', '${player.id}', '${atLocal(T2)}', '${atLocal(T2)}'::timestamptz + interval '1 hour', 'confirmed', 'app', '${player.id}')`);
  const len = dlg.getByRole("radiogroup", { name: "Booking length" }).getByRole("radio").first();
  if (await len.count()) await len.click();
  await dlg.getByRole("button", { name: "Add booking" }).click();
  await page.waitForTimeout(3000);
  record("S3a", "a player took the hour while the form was open: the desk's save adds no second booking", on(T2) === "1" && sql(`select count(*) from bookings where guest_name = 'zz dep late'`) === "0");
  const said = (await page.locator("[role=status], [role=alert], [role=dialog]").allInnerTexts()).join(" | ");
  record("S3b", "the desk is told the time is no longer free", /taken|no longer free|already|booked|not free|isn.t free|someone/i.test(said), said.slice(0, 160));
  // S4 move
  await page.goto(cal, settled); await grid.waitFor();
  await page.getByRole("button", { name: new RegExp(`^zz dep walk-in, ${COURT_NAME}, `) }).first().click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Move" }).click();
  await sheet.getByLabel("Start").selectOption(T3);
  const save = sheet.getByRole("button", { name: /^Save move/ });
  for (let i = 0; i < 40 && (await save.isDisabled()); i++) await page.waitForTimeout(250);
  const agree = sheet.getByRole("checkbox"); if (await agree.count()) await agree.first().check();
  await save.click();
  record("S4", `the walk-in moves from ${T1} to ${T3}`, await waitFor(() => on(T3) === "1" && on(T1) === "0"), `${on(T1)}/${on(T3)}`);
  // S5 block, remove
  await page.goto(cal, settled); await grid.waitFor();
  const bd = await openCell(page, T4);
  await bd.getByRole("button", { name: "Block this time instead" }).click();
  await bd.getByLabel("Block reason").fill("zz dep repair");
  await bd.getByRole("button", { name: "Block this time" }).click();
  const blocks = () => sql(`select count(*) from blocks where court_id = '${COURT}' and reason = 'zz dep repair'`);
  record("S5a", `a block at ${T4} is recorded`, await waitFor(() => blocks() === "1"));
  await page.goto(cal, settled); await grid.waitFor();
  await page.getByRole("button", { name: new RegExp(`^zz dep repair, ${COURT_NAME}, .*blocked$`) }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove block" }).click();
  record("S5b", "removing it deletes it", await waitFor(() => blocks() === "0"));
  // S6 cancel
  await page.goto(cal, settled); await grid.waitFor();
  await page.getByRole("button", { name: new RegExp(`^zz dep walk-in, ${COURT_NAME}, `) }).first().click();
  const cs = page.getByRole("dialog");
  await cs.getByRole("button", { name: "Cancel booking" }).click();
  await cs.getByRole("button", { name: "Confirm cancellation" }).click();
  record("S6a", "the walk-in is cancelled", await waitFor(() => sql(`select status from bookings where guest_name = 'zz dep walk-in' and court_id = '${COURT}'`) === "cancelled"));
  await page.goto(`${cal}&view=list`, settled);
  const crow = page.getByTestId("cancelled-row").filter({ hasText: "zz dep walk-in" });
  await crow.first().waitFor({ timeout: 15000 }).catch(() => {});
  record("S6b", "it is listed among the day's cancelled bookings (List view)", await crow.count() > 0);
  // S7 another club
  await page.goto(`${WEB}/staff/${CLUB_SLUG}?date=${day}`, settled);
  record("S7", "another club's calendar is refused (no courts shown)", await page.getByRole("group", { name: /^Courts, / }).count() === 0);
  await desk.ctx.close();
  // S8 phone
  const phone = await context({ width: 390, height: 844 }, staff);
  await phone.page.goto(cal, settled);
  await phone.page.getByRole("group", { name: /^Courts, / }).waitFor();
  await addBooking(phone.page, T5, "zz dep phone");
  record("S8", `on a phone-sized screen the desk adds a booking at ${T5}`, await waitFor(() => on(T5) === "1"));
  await phone.ctx.close();
} catch (e) {
  record("X", "the acceptance stopped", false, String(e?.message ?? e).split("\n")[0]);
  try { await current?.screenshot({ path: `${SHOTS}/stopped.png` }); } catch { /* gone */ }
} finally {
  try { await browser?.close(); } catch { /* closed */ }
  try {
    if (writes) cleanup();
    const left = sql(`select (select count(*) from auth.users where email like 'dep-%-${STAMP}@courtbook.test') + (select count(*) from courts where name = '${COURT_NAME}') + (select count(*) from clubs where slug = '${CLUB_SLUG}')`);
    record("Z1", "every fixture is removed", left === "0", left);
  } catch (e) { record("Z1", "every fixture is removed", false, String(e.message)); }
}
const failed = results.filter((r) => !r.pass);
console.log(`summary: ${results.length - failed.length} ok, ${failed.length} FAIL`);
console.log(failed.length ? `DEPLOYED ACCEPTANCE: FAIL (${failed.map((r) => r.id).join(" ")})` : "DEPLOYED ACCEPTANCE: PASS");
process.exit(failed.length ? 1 : 0);
