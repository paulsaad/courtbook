// WS6: a club onboarded end to end through the real website and database (LOCAL rehearsal; no real club is contacted
// or onboarded). An admin creates the club and fills every part of the readiness checklist in the admin pages; the club
// cannot be published before; then it is published, a visitor finds it, a player books it, and the new desk account
// sees the booking. Every step checks the database.
//   O1 create the club: hidden, with an incomplete checklist; publishing is refused by the page and by the database
//   O2 hours (O2b: only that section is saved)   O3 location and map point   O4 two courts   O5 one price for all hours   O6 contact phone   O7 a desk account
//   O8 the checklist is complete; Publish makes it visible
//   O9 a visitor finds it on the club page with prices
//   O10 a player books a time on it (book_at_desk)   O11 the new desk account sees that booking on its calendar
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
const OWNER = "e2e00000-0000-4000-8000-000000000031";   // 0153: the club's first owner (an id no other journey uses: 0012 is route_access's desk)
const ADMIN = "e2e00000-0000-4000-8000-000000000011", PLAYER = "e2e00000-0000-4000-8000-000000000002", DESK = "e2e00000-0000-4000-8000-000000000007";
const NAME = `Onboard Rehearsal ${Date.now() % 100000}`, SLUG = NAME.toLowerCase().replace(/ /g, "-");
const settled = { waitUntil: "networkidle" };
q(`insert into auth.users (id, email) values ('${ADMIN}', 'admin@e2e.test') on conflict do nothing`);
q(`update profiles set roles = '{player,admin}', name = 'Ada Admin', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'web' where id = '${ADMIN}'`);
q(`select set_config('request.jwt.claim.sub', '${PLAYER}', false), confirm_age(true, 'web')`);
q(`insert into auth.users (id, email) values ('${OWNER}', 'owner@e2e.test') on conflict do nothing`);
const ONB = q("select (to_regproc('club_onboarding_state') is not null)::text") === "true";   // draft 0153 applied
const club = () => q(`select coalesce((select active::text || '|' || coalesce(town_id::text, '') || '|' || coalesce(lat::text, '') || '|' || coalesce(contact_phone, '') || '|' || open_time || '|' || close_time from clubs where slug = '${SLUG}'), 'none')`);
const CID = () => q(`select id from clubs where slug = '${SLUG}'`);
let current = null;
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  await ctx.addCookies(await sessionCookies(ADMIN));
  const page = await ctx.newPage(); current = page; page.setDefaultTimeout(15000);
  const section = (h) => page.getByRole("heading", { name: h, exact: true }).locator("xpath=ancestor::*[self::section or self::div][1]");
  const saved = async () => { await page.waitForLoadState("networkidle"); await page.waitForTimeout(800); };

  // ---- O1 create ------------------------------------------------------------------------------------------------
  await page.goto(`${WEB}/admin/clubs`, settled);
  await page.getByRole("button", { name: "Add a club" }).click();
  await page.getByPlaceholder("Club name").fill(NAME);
  await page.getByPlaceholder("url-name (letters, numbers, dashes)").fill(SLUG);
  await page.getByRole("button", { name: "Create club" }).click();
  await page.waitForURL(new RegExp(`/admin/clubs/${SLUG}`), { timeout: 15000 }).catch(async () => { await page.goto(`${WEB}/admin/clubs/${SLUG}`, settled); });
  await page.goto(`${WEB}/admin/clubs/${SLUG}`, settled);
  const pub = page.getByRole("button", { name: /^Publish/ });
  // the database's own refusal, as the signed-in admin (rolled back whatever happens)
  let refused = false;
  try { q(`begin; set local role authenticated; set local request.jwt.claim.sub = '${ADMIN}'; update clubs set active = true where slug = '${SLUG}'; rollback;`); }
  catch (e) { refused = /club_not_ready|club_not_approved/.test(String(e)); }
  if (ONB) {
    // 0153: no Publish control at all until MatchSlot approved the club; the state is shown in words
    check(club().startsWith("false|") && (await pub.count()) === 0 && refused && (await page.getByText("Draft: setup not started").count()) === 1,
      "O1 created hidden (0153: Draft, no Publish control before approval), and the database refuses publishing too", club());
  } else {
    check(club().startsWith("false|") && (await pub.isDisabled()) && refused,
      "O1 created hidden; Publish is disabled until the checklist is complete, and the database refuses publishing too", club());
  }

  // ---- O2 hours --------------------------------------------------------------------------------------------------
  const hours = section("Hours and booking rules");
  // 17 Dec (Paul): each section saves on its own. A map link typed in Location and not saved is neither saved by the
  // Hours button nor lost from the page; each section reports its own state.
  const locUrl = () => q(`select coalesce(location_url, '') from clubs where slug = '${SLUG}'`);
  const urlBefore = locUrl();
  await section("Location").getByLabel("Map link").fill("https://maps.google.com/?q=unsaved");
  await hours.getByLabel("Opens").fill("08:00");
  await hours.getByLabel("Closes").fill("22:00");
  await hours.getByRole("button", { name: "Save hours and rules" }).click(); await saved();
  check(club().endsWith("|08:00:00|22:00:00"), "O2 opening hours 08:00–22:00 saved", club());
  check(locUrl() === urlBefore && (await section("Location").getByLabel("Map link").inputValue()) === "https://maps.google.com/?q=unsaved"
    && (await hours.getByText("Saved.").count()) === 1 && (await section("Location").getByText("Unsaved changes in this section.").count()) === 1
    && (await section("Location").getByText("Saved.").count()) === 0,
    "O2b Save in Hours saved only the hours: the location typed but not saved stays on the page, unsaved, and is marked so", `${locUrl()}`);

  // ---- O3 location -------------------------------------------------------------------------------------------------
  const loc = section("Location");
  const gov = q("select g.code from governorates g join districts d on d.governorate_code = g.code join towns t on t.district_code = d.code where d.code = 'batroun' limit 1");
  await loc.getByLabel("Governorate").selectOption(gov);
  await loc.getByLabel("District").selectOption("batroun");
  const town = loc.getByLabel("Town");
  await town.focus(); await page.waitForTimeout(800);
  const townName = q("select name_en from towns where district_code = 'batroun' order by name_en limit 1");
  await town.selectOption({ label: townName });
  await loc.getByLabel("Latitude").fill("34.2553");
  await loc.getByLabel("Longitude").fill("35.6586");
  await loc.getByLabel("Map link").fill("https://maps.google.com/?q=34.2553,35.6586");
  await loc.getByRole("button", { name: "Save location" }).click(); await saved();
  check(/^false\|[0-9a-f-]{36}\|34\.2553/.test(club()), `O3 town (${townName}), map point and map link saved`, club());

  // ---- O4 courts ---------------------------------------------------------------------------------------------------
  for (const c of ["Padel A", "Padel B"]) {
    await page.getByLabel("Court name").fill(c);
    await page.getByLabel("Sport").selectOption("padel");
    await page.getByRole("button", { name: "Add court" }).click(); await saved();
  }
  check(q(`select count(*) from courts where club_id = '${CID()}' and active and sport = 'padel'`) === "2", "O4 two padel courts added");

  // ---- O5 prices ---------------------------------------------------------------------------------------------------
  const one = page.locator("form[aria-labelledby=one-price]");
  await one.getByLabel("Price per hour ($)").fill("28");
  await one.getByRole("button", { name: /Set|Save/ }).first().click(); await saved();
  const gaps = q(`select coalesce(string_agg(item, ','), '') from club_readiness_rows('${CID()}') where item like 'price%' and not ok`);
  check(gaps === "" && q(`select count(*) from price_rules where club_id = '${CID()}'`) !== "0", "O5 one price ($28/h) covers every court, day and start time", gaps);

  // ---- O6 contact ----------------------------------------------------------------------------------------------------
  const contact = section("Contact");
  await contact.getByLabel("Phone").fill("+961 6 740 740");
  await contact.getByRole("button", { name: "Save contact" }).click(); await saved();
  check(/\|\+?961.*740.*740\|/.test(club()) || q(`select contact_phone from clubs where slug = '${SLUG}'`).includes("740"), "O6 contact phone saved", club());

  // ---- O7 desk account ---------------------------------------------------------------------------------------------
  const staff = section("Staff (admin)");
  await staff.getByPlaceholder("staff@email.com").fill("outsider@e2e.test");
  await staff.getByRole("button", { name: "Add" }).click(); await saved();
  if (ONB) {
    // D-A1 (decided 11 Dec): onboarding assistance covers identity, contact, location, hours, courts, prices and photos,
    // never staff. The admin's Add is refused by the database; the desk account joins through the club's owner (their
    // invitation, accepted: team.sh), recorded here as data once the first owner is assigned (O7b).
    check(q(`select count(*) from club_staff where club_id = '${CID()}' and profile_id = '${DESK}'`) === "0", "O7 0153: the admin cannot add a desk account (staff are the owner's; D-A1)");
  } else {
    check(q(`select count(*) from club_staff where club_id = '${CID()}' and profile_id = '${DESK}'`) === "1", "O7 a desk account added by email");
  }

  // ---- O8 publish ----------------------------------------------------------------------------------------------------
  await page.reload(settled);
  if (ONB) {
    // 0153: MatchSlot assigns the first owner (by email, with a reason), approves (reason), then publishes
    const onb = page.locator("section[aria-labelledby=onboarding]");
    await onb.getByLabel("Owner's account email").fill("owner@e2e.test");
    await onb.getByLabel(/How you confirmed the owner/).fill("met the owner in person (rehearsal)");
    await onb.getByRole("button", { name: "Assign first owner" }).click();
    // wait for the server's answer (the panel refreshes to the new state, or shows the refusal), not a fixed delay
    await page.getByText("Ready for MatchSlot's review").or(onb.getByRole("alert")).first().waitFor({ timeout: 20000 }).catch(() => {});
    const said = await onb.getByRole("alert").allInnerTexts().catch(() => []);
    q(`insert into club_staff (club_id, profile_id, role) values ('${CID()}', '${DESK}', 'receptionist') on conflict do nothing`);   // the owner's invitation, accepted
    await page.reload(settled);
    check(q(`select count(*) from club_staff where club_id = '${CID()}' and profile_id = '${OWNER}' and role = 'owner'`) === "1"
      && (await page.getByText("Ready for MatchSlot's review").count()) === 1, "O7b 0153: the first owner assigned from the onboarding panel; Ready for MatchSlot's review",
      `${q(`select coalesce(string_agg(profile_id || ':' || role, ','), 'none') from club_staff where club_id = '${CID()}'`)}; owner account ${q(`select count(*) from profiles where id = '${OWNER}'`)}; ${said.join(" | ")}`);
    await page.locator("section[aria-labelledby=onboarding]").getByLabel(/Why MatchSlot approves/).fill("pilot agreement signed (rehearsal)");
    await page.locator("section[aria-labelledby=onboarding]").getByRole("button", { name: "Approve this club" }).click();
    await page.getByText("Approved, not yet published").first().waitFor({ timeout: 20000 }).catch(() => {});
    check(q(`select approval_reason from clubs where id = '${CID()}'`) === "pilot agreement signed (rehearsal)", "O7c 0153: approved with the written reason");
  }
  const missing = q(`select coalesce(string_agg(item || ': ' || coalesce(detail, ''), '; '), '') from club_readiness_rows('${CID()}') where not ok`);
  await page.getByRole("button", { name: "Publish to players" }).click(); await saved();
  check(missing === "" && club().startsWith("true|"), "O8 the checklist is complete and Publish makes the club visible", missing || club());

  // ---- O9 a visitor ----------------------------------------------------------------------------------------------------
  const visitor = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const vp = await visitor.newPage(); vp.setDefaultTimeout(15000);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Beirut", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + 3 * 86400e3));
  await vp.goto(`${WEB}/club/${SLUG}?date=${day}`, settled);
  const free = await vp.getByRole("button", { name: /, free$/ }).count();
  check((await vp.getByText(NAME).count()) > 0 && free > 0, `O9 a visitor (phone size) sees ${NAME} with ${free} free times`);
  await visitor.close();

  // ---- O10 a player books ----------------------------------------------------------------------------------------------
  const pctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await pctx.addCookies(await sessionCookies(PLAYER));
  const pp = await pctx.newPage(); pp.setDefaultTimeout(15000);
  await pp.goto(`${WEB}/club/${SLUG}?date=${day}`, settled);
  const cell = pp.getByRole("button", { name: /, free$/ }).first();
  const label = await cell.getAttribute("aria-label");
  for (let i = 0; i < 4 && !(await pp.getByRole("dialog", { name: "Book this time" }).count()); i++) { await cell.click(); await pp.waitForTimeout(1200); }
  await pp.getByRole("dialog", { name: "Book this time" }).getByRole("button", { name: /^Reserve/ }).click();
  await pp.waitForURL(/\/bookings\//, { timeout: 15000 }).catch(() => {});
  const bk = q(`select count(*) from bookings b join courts k on k.id = b.court_id where k.club_id = '${CID()}' and b.player_id = '${PLAYER}' and b.status = 'confirmed'`);
  check(bk === "1" && /\/bookings\//.test(pp.url()), `O10 a player books ${label} on the new club (confirmed, pays at the desk)`, `${bk} ${pp.url()}`);
  await pctx.close();

  // ---- O11 the new desk --------------------------------------------------------------------------------------------------
  const dctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await dctx.addCookies(await sessionCookies(DESK));
  const dp = await dctx.newPage(); dp.setDefaultTimeout(15000);
  await dp.goto(`${WEB}/staff/${SLUG}?date=${day}`, settled);
  const shown = await dp.getByText("Rana Player").count();
  check(shown > 0, "O11 the new desk account opens the club's calendar and sees the player's booking");
  await dctx.close();
} catch (e) {
  bad("journey stopped", String(e?.message ?? e).split("\n").slice(0, 4).join(" "));
  const shot = process.env.E2E_SHOT ?? "/tmp/courtbook-api/e2e-failure.png";
  try { await current?.screenshot({ path: shot, fullPage: true }); console.log(`     screenshot: ${shot}; url ${current?.url()}`); } catch { /* gone */ }
} finally {
  await browser.close();
}
console.log(`summary: ${oks} ok, ${fails} FAIL`);
process.exit(fails ? 1 : 0);
