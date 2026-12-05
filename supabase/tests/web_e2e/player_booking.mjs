// A new player's first court booking at a pay-at-desk club (the pilot's mode), driven in Chrome through the real
// website and database API (see run.sh). Each step acts through the page and checks the database.
//   P1  signed out: choosing a time asks to sign in, and comes back to that time
//   P2  a new player is asked once to confirm they are 18 or over, then returns to the club
//   P3  Reserve asks for a name and contact phone the first time (a number already on another account is refused
//       with its reason), then returns with the same time selected
//   P4  Reserve books it: the booking page opens; the database has one confirmed app booking for this player
//   P5  the club page now shows that time as booked; My bookings lists it
//   P6  the player cancels it from the booking page
//   P7  a player cannot open the staff calendar
//   P8  a favourite whose answer is lost (saved, answer dropped): "couldn't confirm", and the heart ends as the server has it
//       P8d-g: the answer to removing it is lost AND the re-read fails: the heart stays drawn with the message; back online,
//       the list is re-read and the heart shows what the server holds
//   P9  an account that has not answered the age question can still reach Delete my account (from /age and Profile)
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
const day = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + 4 * 86400e3));
const club = `${WEB}/club/batroun?date=${day}`;
const settled = { waitUntil: "networkidle" };

/** Choose a free time on the club page (a click before the page has hydrated does nothing: retried until the sheet opens). */
async function chooseFree(p, label) {
  const cell = p.getByRole("button", { name: label });
  for (let i = 0; i < 4; i++) {
    await cell.click();
    if (await p.getByRole("dialog", { name: "Book this time" }).waitFor({ timeout: 3000 }).then(() => true, () => false)) return p.getByRole("dialog", { name: "Book this time" });
  }
  throw new Error(`the booking sheet for ${label} did not open`);
}

let current = null;
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
try {
  // ---- P1 signed out -------------------------------------------------------------------------------------------
  const anon = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const ap = await anon.newPage(); current = ap; ap.setDefaultTimeout(15000);
  await ap.goto(club, settled);
  const freeLabels = await ap.getByRole("button", { name: /, free$/ }).evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  check(freeLabels.length > 10, `P1a a visitor sees the club's free times for ${day} (${freeLabels.length})`);
  // a free time on one court with two clear hours after it, away from the staff journey's day
  const parsed = freeLabels.map((l) => { const m = /^(.+), (\d\d:\d\d), free$/.exec(l); return { court: m[1], t: m[2], l }; });
  const has = new Set(freeLabels);
  const later = (t, d) => { const m = +t.slice(0, 2) * 60 + +t.slice(3) + d; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
  const pick = parsed.find((s) => s.t >= "10:00" && [30, 60, 90].every((d) => has.has(`${s.court}, ${later(s.t, d)}, free`)));
  if (!pick) throw new Error("no free two-hour window that day");
  console.log(`     ${pick.court} at ${pick.t} on ${day}`);
  let sheet = await chooseFree(ap, pick.l);
  await sheet.getByRole("button", { name: "Sign in to reserve" }).click();
  await ap.waitForURL((u) => u.pathname === "/login", { timeout: 15000 }).catch(() => {});
  const next = new URL(ap.url()).searchParams.get("next") ?? "";
  check(new URL(ap.url()).pathname === "/login" && next.startsWith("/club/batroun?at="), "P1b Reserve while signed out asks to sign in, and will come back to this time", ap.url());
  await anon.close();

  // ---- P2 age, once ----------------------------------------------------------------------------------------------
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addCookies(await sessionCookies(NEW));
  const page = await ctx.newPage(); current = page; page.setDefaultTimeout(15000);
  await page.goto(club, settled);
  await page.waitForURL((u) => u.pathname === "/age", { timeout: 15000 }).catch(() => {});
  check(new URL(page.url()).pathname === "/age", "P2a a new player is asked to confirm they are 18 or over first", page.url());
  await page.getByRole("button", { name: "Yes, I am 18 or over" }).click();
  await page.waitForURL((u) => u.pathname === "/club/batroun", { timeout: 15000 }).catch(() => {});
  check(new URL(page.url()).pathname === "/club/batroun", "P2b then returns to the club", page.url());
  check(q(`select age_confirmed_via from profiles where id = '${NEW}'`) === "web", "P2c the confirmation is recorded (via web)");

  // ---- P3 details at the first Reserve ---------------------------------------------------------------------------
  await page.goto(club, settled);
  sheet = await chooseFree(page, pick.l);
  await sheet.getByRole("button", { name: "Reserve: you pay at the club" }).click();
  await page.waitForURL((u) => u.pathname === "/details", { timeout: 15000 }).catch(() => {});
  check(new URL(page.url()).pathname === "/details", "P3a the first Reserve asks for a name and contact phone", page.url());
  check(q(`select count(*) from bookings where player_id = '${NEW}'`) === "0", "P3b nothing is booked yet");
  // a number already on another account (the fixture player's +961 70 000 002) is refused: the player is told why
  await page.getByLabel("Name").fill("Nadia Test");
  await page.getByLabel("Contact phone").fill("70 000 002");
  await page.getByRole("button", { name: "Save and continue" }).click();
  const inUse = page.getByText("This phone number is already on another MatchSlot account. Enter a different number.");
  check(await inUse.waitFor({ timeout: 10000 }).then(() => true, () => false) && new URL(page.url()).pathname === "/details",
    "P3e a phone already on another account is refused with a clear reason, and the player stays on the form");
  check(q(`select coalesce(phone, '-') from profiles where id = '${NEW}'`) === "-", "P3f nothing was saved");
  await page.getByLabel("Contact phone").fill(PHONE_LOCAL);
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.waitForURL((u) => u.pathname === "/club/batroun", { timeout: 15000 }).catch(() => {});
  check(q(`select name || ' ' || coalesce(phone, '-') from profiles where id = '${NEW}'`) === `Nadia Test ${PHONE_INTL}`, "P3c the name and phone are saved (phone in international form)",
    q(`select name || ' ' || coalesce(phone, '-') from profiles where id = '${NEW}'`));
  sheet = page.getByRole("dialog", { name: "Book this time" });
  check(await sheet.waitFor({ timeout: 10000 }).then(() => true, () => false) && (await sheet.innerText()).includes(pick.t),
    `P3d back on the club page with ${pick.court} at ${pick.t} still selected`);

  // ---- P4 book ---------------------------------------------------------------------------------------------------
  await sheet.getByRole("button", { name: "Reserve: you pay at the club" }).click();
  await page.waitForURL((u) => /^\/bookings\/[0-9a-f-]{36}$/.test(u.pathname), { timeout: 15000 }).catch(() => {});
  const id = /^\/bookings\/([0-9a-f-]{36})$/.exec(new URL(page.url()).pathname)?.[1];
  check(!!id, "P4a Reserve opens the new booking's page", page.url());
  const row = id ? q(`select b.status || ' ' || b.source || ' ' || k.name || ' ' || to_char(b.start_at at time zone '${TZ}', 'HH24:MI') from bookings b join courts k on k.id = b.court_id where b.id = '${id}' and b.player_id = '${NEW}'`) : "";
  check(row === `confirmed app ${pick.court} ${pick.t}`, "P4b the database has it: confirmed, booked in the app, that court and time", row);
  check(q(`select count(*) from bookings where player_id = '${NEW}' and status = 'confirmed'`) === "1", "P4c exactly one booking for this player");

  // ---- P5 ----------------------------------------------------------------------------------------------------------
  await page.goto(club, settled);
  check(await page.getByRole("button", { name: `${pick.court}, ${pick.t}, booked` }).count() === 1, "P5a the club page shows that time as booked");
  await page.goto(`${WEB}/bookings`, settled);
  check(await page.getByText(pick.court).first().isVisible().catch(() => false), "P5b My bookings lists it");

  // ---- P6 cancel ---------------------------------------------------------------------------------------------------
  if (id) {
    await page.goto(`${WEB}/bookings/${id}`, settled);
    await page.getByRole("button", { name: "Cancel booking" }).click();
    await page.getByRole("button", { name: "Yes, cancel booking" }).click();
    for (let i = 0; i < 20 && q(`select status from bookings where id = '${id}'`) !== "cancelled"; i++) await page.waitForTimeout(250);
    check(q(`select status from bookings where id = '${id}'`) === "cancelled", "P6 the player cancels it from the booking page");
  }

  // ---- P7 ----------------------------------------------------------------------------------------------------------
  await page.goto(`${WEB}/staff/batroun`, settled);
  check(await page.getByText(/You are not staff at /).count() > 0, "P7 a player cannot open the staff calendar");

  // ---- P8 a favourite whose answer is lost -------------------------------------------------------------------------
  // the save really reaches the database and commits; then the browser's connection drops before the page reads the
  // answer (a dropped mobile connection). Done in the browser, so no retry or preflight can hide it.
  const clubName = q("select name from clubs where slug = 'batroun'");
  await page.goto(`${WEB}/club/batroun`, settled);
  const heart = page.getByRole("button", { name: `Add ${clubName} to favourites` });
  await heart.waitFor();
  await page.route("**/rest/v1/rpc/set_club_favourite", async (route) => {
    if (route.request().method() === "OPTIONS") return route.continue();
    await route.fetch();                 // committed on the server
    await route.abort("connectionreset"); // the page never gets the answer
  }, { times: 1 });
  await heart.click();
  const unconfirmed = page.getByText("We couldn't confirm the change to your favourites. Check your connection and try again.");
  check(await unconfirmed.waitFor({ timeout: 15000 }).then(() => true, () => false), "P8a a favourite whose answer is lost says it couldn't be confirmed (never 'couldn't save')",
    `shown: ${(await page.getByRole("alert").allInnerTexts()).join(" | ") || "(no alert)"}`);
  check(q(`select count(*) from club_favourites f join clubs c on c.id = f.club_id where f.profile_id = '${NEW}' and c.slug = 'batroun'`) === "1", "P8b it was saved in the database");
  check(await page.getByRole("button", { name: `Remove ${clubName} from favourites` }).waitFor({ timeout: 15000 }).then(() => true, () => false),
    "P8c after the re-read the heart shows what the server holds (a favourite)");
  let reread = false;
  await page.route("**/rest/v1/rpc/set_club_favourite", async (route) => {
    if (route.request().method() === "OPTIONS") return route.continue();
    await route.fetch(); await route.abort("connectionreset");
  }, { times: 1 });
  await page.route("**/rest/v1/rpc/my_favourite_clubs", async (route) => {
    if (route.request().method() === "OPTIONS") return route.continue();
    reread = true; await route.abort("internetdisconnected");   // the re-read gets no answer either
  }, { times: 1 });
  await page.getByRole("button", { name: `Remove ${clubName} from favourites` }).click();
  for (let i = 0; i < 60 && !reread; i++) await page.waitForTimeout(250);
  await page.waitForTimeout(500);
  check(reread && q(`select count(*) from club_favourites f join clubs c on c.id = f.club_id where f.profile_id = '${NEW}' and c.slug = 'batroun'`) === "0",
    "P8d the removal was saved, and the re-read after it got no answer");
  check(await page.getByRole("button", { name: new RegExp(`(Add ${clubName} to|Remove ${clubName} from) favourites`) }).count() > 0,
    "P8e the heart is still drawn (the last list read stays on screen)");
  check(await unconfirmed.count() > 0, "P8f and the page still says the change couldn't be confirmed");
  await ctx.setOffline(true); await ctx.setOffline(false);   // the connection comes back: the browser fires "online"
  check(await page.getByRole("button", { name: `Add ${clubName} to favourites` }).waitFor({ timeout: 15000 }).then(() => true, () => false),
    "P8g back online, the list is re-read and the heart shows what the server holds (not a favourite)");
  await ctx.close();

  // ---- P9 deletion without the age answer (approved 4 Dec; the server never gates deletion on age, 0079/0086) -------
  const UNDECLARED = "e2e00000-0000-4000-8000-000000000010";
  const uctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await uctx.addCookies(await sessionCookies(UNDECLARED));
  const up = await uctx.newPage(); current = up; up.setDefaultTimeout(15000);
  await up.goto(`${WEB}/age`, settled);
  const del = up.getByRole("link", { name: "Delete my account" }).first();
  check(await del.count() > 0, "P9a the age question offers Delete my account");
  await del.click();
  await up.waitForURL((u) => u.pathname === "/profile", { timeout: 15000 }).catch(() => {});
  check(new URL(up.url()).pathname === "/profile", "P9b it opens Profile, not the age question again", up.url());
  const delButton = up.getByRole("button", { name: /^Delete my account/ });
  const shown = await delButton.first().waitFor({ timeout: 10000 }).then(() => true, () => false);
  check(shown && await up.getByRole("heading", { name: "Delete account", exact: true }).count() === 1,
    "P9c the Delete account section and its button are there",
    `button ${await delButton.count()}, headings ${(await up.getByRole("heading").allInnerTexts()).join(" | ")}`);
  check(q(`select age_confirmed_at is null from profiles where id = '${UNDECLARED}'`) === "t", "P9d and the account still has no age answer (nothing was asked or recorded)");
  await uctx.close();
} catch (e) {
  bad("journey stopped", String(e?.message ?? e).split("\n").slice(0, 4).join(" "));
  const shot = process.env.E2E_SHOT ?? "/tmp/courtbook-api/e2e-failure.png";
  try {
    await current?.screenshot({ path: shot });
    const shown = await current?.locator("[role=dialog], [role=status], [role=alert]").allInnerTexts();
    console.log(`     screenshot: ${shot}; url ${current?.url()}; shown: ${(shown ?? []).join(" | ").replace(/\s+/g, " ").slice(0, 300)}`);
  } catch { /* the page is gone */ }
} finally {
  await browser.close();
}
console.log(`summary: ${oks} ok, ${fails} FAIL`);
process.exit(fails ? 1 : 0);
