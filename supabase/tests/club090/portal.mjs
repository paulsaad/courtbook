// 0.9.0 club workspace: browser journeys and ACTUAL screenshots of the real build (next build + next start) against
// the local API on a copy of club090 (portal.sh). LOCAL ONLY. Roles: owner, manager, receptionist, another club's
// receptionist, a player, a platform admin. Screenshots: desktop 1440, tablet 834, phone 390, in SHOTS.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { jwt, API_URL } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL, SHOTS = process.env.SHOTS ?? "/tmp/club090-shots", DB = process.env.API_DB;
fs.rmSync(SHOTS, { recursive: true, force: true }); fs.mkdirSync(SHOTS, { recursive: true });
const U = { newbie: "c9000000-0000-4000-8000-0000000f00e1", owner: "c9000000-0000-4000-8000-00000000a001", manager: "c9000000-0000-4000-8000-00000000a002", reception: "c9000000-0000-4000-8000-00000000a003",
  other: "c9000000-0000-4000-8000-00000000a004", admin: "c9000000-0000-4000-8000-00000000a005", player: "c9000000-0000-4000-8000-00000000a006" };
const sql = (q) => execFileSync("sudo", ["-u", "postgres", "psql", "-X", "-At", "-d", DB, "-c", q]).toString().trim();
let n = 0, fails = 0;
// WS5 (11 Dec): every date is the club's day relative to now (the fixtures move with the clock); never a fixed date
const DAY = (n) => sql(`select ((now() at time zone 'Asia/Beirut')::date + (${Number(n)}))::text`);
const ok = (name, pass, detail = "") => { n++; if (!pass) fails++; console.log(`${pass ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`); };

async function cookiesFor(sub) {
  const token = jwt({ sub, role: "authenticated", email: `${sub.slice(-4)}@club090.test`, amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: crypto.randomUUID() });
  const jar = [];
  const sb = createServerClient(API_URL, jwt({ role: "anon" }), { cookies: { getAll: () => jar, setAll: (cs) => { for (const c of cs) { const i = jar.findIndex((x) => x.name === c.name); if (i >= 0) jar.splice(i, 1); if (c.value) jar.push({ name: c.name, value: c.value }); } } } });
  const { error } = await sb.auth.setSession({ access_token: token, refresh_token: "club090-no-refresh" });
  if (error) throw new Error(error.message);
  return jar.map((c) => ({ name: c.name, value: c.value, url: WEB }));
}
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
async function as(who, width = 1440, height = 900) {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: "en-GB", timezoneId: "Asia/Beirut" });
  if (who) await ctx.addCookies(await cookiesFor(U[who]));
  const page = await ctx.newPage();
  // Paul's P2 (12 Dec): every address the browser asks the website for is recorded, and checked at the end (P2-URL)
  ctx.on("request", (r) => { if (r.url().startsWith(WEB) && !legacyVisit) seenUrls.push(r.url()); });
  return { ctx, page };
}
const seenUrls = []; let legacyVisit = false;
/** R1 + P2: search a club's bookings by posting the name or phone (never in the address); then every date if offered */
async function findEvery(page, slug, q, { every = true } = {}) {
  // review of #441 (final): the day list's name-or-phone filter runs in the page; "Search every date" posts it
  await go(page, `/staff/${slug}/bookings`);
  const f = page.getByRole("search", { name: "Find in this list" });
  await f.getByLabel("Name or phone").fill(q);
  const btn = f.getByRole("button", { name: "Search every date" });
  if (every && await btn.count()) { await btn.click(); await page.getByTestId("find-count").waitFor({ timeout: 15000 }).catch(() => {}); await page.waitForLoadState("networkidle"); }
}
async function customerSearch(page, slug, q) {
  await go(page, `/staff/${slug}/customers`);
  const f = page.getByRole("search"); await f.locator('input[name="q"]').fill(q);
  await f.getByRole("button", { name: "Search" }).click();
  await f.getByRole("button", { name: "Clear" }).waitFor({ timeout: 15000 }).catch(() => {}); await page.waitForLoadState("networkidle");
}
/** Review of #441 (final): every place a browser can keep something — the address, cookies (decoded), localStorage,
 *  sessionStorage, IndexedDB and the history entry — searched for the term; [] when it is nowhere. */
async function storedAnywhere(ctx, page, term) {
  const t = term.toLowerCase(), has = (x) => { const v = String(x ?? "").toLowerCase(); let d = v; try { d = decodeURIComponent(v); } catch {} let b = ""; try { b = Buffer.from(v, "base64").toString("utf8").toLowerCase(); } catch {} return v.includes(t) || d.includes(t) || b.includes(t); };
  const where = [];
  if (has(page.url())) where.push("address");
  for (const c of await ctx.cookies()) if (has(c.value)) where.push(`cookie ${c.name}`);
  const inPage = await page.evaluate(async () => {
    const dump = (st) => { const o = {}; try { for (let i = 0; i < st.length; i++) { const k = st.key(i); o[k] = st.getItem(k); } } catch {} return o; };
    let idb = [];
    try { idb = (await indexedDB.databases()).map((d) => d.name); } catch {}
    return { local: dump(localStorage), session: dump(sessionStorage), idb, history: JSON.stringify(history.state ?? null) };
  }).catch(() => ({ local: {}, session: {}, idb: [], history: "" }));
  for (const [k, v] of Object.entries(inPage.local)) if (has(k) || has(v)) where.push(`localStorage ${k}`);
  for (const [k, v] of Object.entries(inPage.session)) if (has(k) || has(v)) where.push(`sessionStorage ${k}`);
  for (const n of inPage.idb) if (has(n)) where.push(`indexedDB ${n}`);
  if (has(inPage.history)) where.push("history state");
  return where;
}
async function shot(page, name) { await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }); }
async function go(page, p) { const r = await page.goto(WEB + p, { waitUntil: "networkidle" }); return r?.status() ?? 0; }

try {
  // ---- screenshots: every section as the owner, three widths
  const sections = [["overview", "/staff/cedars/overview"], ["calendar", "/staff/cedars"], ["bookings", "/staff/cedars/bookings?days=7"], ["customers", "/staff/cedars/customers"],
    ["money", "/staff/cedars/money"], ["reports", "/staff/cedars/reports?range=30"], ["team", "/staff/cedars/team"], ["setup", "/staff/cedars/setup"], ["clubs", "/staff"]];
  for (const [w, h, tag] of [[1440, 900, "desktop"], [834, 1112, "tablet"], [390, 844, "phone"]]) {
    const { ctx, page } = await as("manager", w, h);
    for (const [k, p] of sections) {
      const st = await go(page, p);
      ok(`S ${tag} ${k}: answers 200 and shows its title`, st === 200 && !(await page.locator("text=Couldn't load").count()), `HTTP ${st}`);
      await shot(page, `${tag}-${k}`);
    }
    await ctx.close();
  }
  { const { ctx, page } = await as("owner", 1440, 900); await go(page, "/staff/new-club/setup"); await shot(page, "desktop-new-club-setup");
    ok("S new club: set-up lists what is missing before bookings", (await page.locator("text=to do").count()) > 0); await go(page, "/staff/new-club/overview"); await shot(page, "desktop-new-club-overview");
    ok("S new club: overview answers with zero courts, no error", (await page.locator("text=Courts free now").count()) === 1 && !(await page.locator("text=Couldn't load").count())); await ctx.close(); }
  { const { ctx, page } = await as("reception", 1440, 900); await go(page, "/staff/cedars/overview"); await shot(page, "desktop-overview-reception");
    ok("R1 reception: overview shows no money figures (managers and owners only)", (await page.locator("text=Money figures are shown to managers and owners").count()) === 1);
    const nav = await page.locator('nav[aria-label="Club sections"] a').allInnerTexts();
    ok("R2 reception: no Reports, Team or set-up in the navigation", !nav.some((t) => /Reports|Team|Courts, hours/.test(t)), nav.join("|"));
    await go(page, "/staff/cedars/reports"); ok("R3 reception: the reports URL typed directly shows the refusal, no figures", (await page.locator("text=Reports are for managers and owners").count()) === 1);
    const csv = await page.request.get(WEB + `/staff/cedars/reports/csv?from=${DAY(-6)}&to=${DAY(0)}`);
    ok("R4 reception: CSV download refused by the database (403)", csv.status() === 403, `HTTP ${csv.status()}`);
    await ctx.close(); }

  // ---- team: invite → accept (the invitee) → confirm (the owner) → access; remove in two steps
  { sql(`insert into auth.users (id, email) values ('${U.newbie}', 'nour.new@example.test') on conflict do nothing;
         update profiles set name = 'Nour New', rules_accepted_at = now() where id = '${U.newbie}'`);
    const o = await as("owner", 1440, 900);
    await go(o.page, "/staff/cedars/team");
    await o.page.getByLabel("Who is it for").fill("Nour, weekend reception");
    await o.page.getByRole("button", { name: "Make an invitation link" }).click();
    const link = await o.page.getByTestId("invite-link").innerText({ timeout: 10000 }).catch(() => "");
    ok("T1 the owner makes an invitation: the link is shown once, its token in the #fragment", /\/club-invite#[0-9a-f]{64}$/.test(link), link.slice(-80));
    await shot(o.page, "desktop-team-invited");
    const nb = await as("newbie", 390, 844);
    await nb.page.goto(link.replace(/^https?:\/\/[^/]+/, WEB), { waitUntil: "networkidle" });
    await nb.page.getByRole("button", { name: "Accept the invitation" }).click();
    await nb.page.getByRole("status").waitFor({ timeout: 10000 }).catch(() => {});
    const told = await nb.page.getByRole("status").innerText().catch(() => "");
    await shot(nb.page, "phone-invite-accepted");               // the result, before leaving the page
    ok("T2 the invitee accepts (phone): told the club will confirm; no access yet",
       /club will confirm/.test(told) && (await go(nb.page, "/staff/cedars/overview")) >= 200 && (await nb.page.locator("text=Not found").count()) === 1);
    await shot(nb.page, "phone-invite-no-access-yet");
    await go(o.page, "/staff/cedars/team");
    const item = o.page.getByTestId("invitation").filter({ hasText: "Nour, weekend reception" });
    ok("T3 the owner sees it accepted by Nour New (masked e-mail)", /Nour New/.test(await item.innerText()) && /n\*\*\*@example\.test/.test(await item.innerText()));
    await item.getByRole("button", { name: "Confirm it is them" }).click();
    await o.page.waitForTimeout(2000);
    await go(nb.page, "/staff/cedars/overview");
    ok("T4 after the owner confirms, the invitee opens the club's workspace as Reception", (await nb.page.locator("text=Reception").count()) > 0 && (await nb.page.locator("text=Not found").count()) === 0);
    await go(o.page, "/staff/cedars/team");
    const row = o.page.locator("li", { hasText: "Nour New" }).first();
    await row.getByRole("button", { name: "Remove…" }).click();
    await row.getByRole("button", { name: "Remove Nour New now" }).click();
    await o.page.waitForTimeout(2000);
    await go(nb.page, "/staff/cedars/overview");
    ok("T5 removed in two steps; the next page the former member opens is not found", (await nb.page.locator("text=Not found").count()) === 1 && sql(`select count(*) from club_staff where profile_id = '${U.newbie}'`) === "0");
    await shot(o.page, "desktop-team");
    const m = await as("manager", 834, 1112); await go(m.page, "/staff/cedars/team");
    const opts = await m.page.getByLabel("Responsibility").locator("option").allInnerTexts();
    ok("T6 a manager can invite reception only (no Manager option), and has no role buttons for managers",
       opts.join() === "Reception" && (await m.page.getByRole("button", { name: "Make reception" }).count()) === 0, opts.join("|"));
    await shot(m.page, "tablet-team-manager");
    await Promise.all([o.ctx.close(), nb.ctx.close(), m.ctx.close()]); }

  // ---- B9: an approved club (MatchSlot created it, hidden, with its location) made bookable by its owner
  { const OB = "c9000000-0000-4000-8000-0000000c00b9";
    sql(`insert into clubs (id, name, slug, timezone, is_demo, payment_mode, active, town_id, lat, lng, location_url)
           values ('${OB}', 'Byblos Courts', 'zz-onboard', 'Asia/Beirut', false, 'at_desk', false, (select id from towns limit 1), 34.12, 35.65, 'https://maps.google.com/?q=34.12,35.65')
           on conflict do nothing;
         insert into club_staff (club_id, profile_id, role) values ('${OB}', '${U.owner}', 'owner') on conflict do nothing`);
    const o = await as("owner", 1440, 1000);
    await go(o.page, "/staff/zz-onboard/setup");
    const todo = async () => (await o.page.locator('[aria-label="Set-up steps"] li[data-ok="false"]').allInnerTexts()).map((t) => t.split("\n").map((l) => l.trim()).filter((l) => l && !/^(\d+|✓)$/.test(l))[0] ?? "");
    const before = await todo();
    ok("O1 the approved club's set-up lists what is missing (contact, courts, prices, players' offer), not published",
       ["Contact phone", "Courts and sports", "Prices for every opening hour", "What players will be offered"].every((t) => before.some((x) => x.includes(t)))
       && (await o.page.locator("text=Not published").count()) > 0, before.join(" | "));
    await shot(o.page, "desktop-onboarding-start");
    // the steps' buttons lead into the settings editor, inside the workspace
    await o.page.locator('li[data-step="4"]').getByRole("link", { name: "Edit courts" }).click(); await o.page.waitForURL(/settings#courts/);
    ok("O2 a step's button opens the settings editor inside the workspace, at that section", (await o.page.locator('aside nav[aria-label="Club sections"]').count()) === 1);
    const saved = async () => { await o.page.waitForLoadState("networkidle"); await o.page.waitForTimeout(900); };
    for (const c of ["Court A", "Court B"]) { await o.page.getByLabel("Court name").fill(c); await o.page.getByLabel("Sport").selectOption("padel"); await o.page.getByRole("button", { name: "Add court" }).click(); await saved(); }
    const one = o.page.locator("form[aria-labelledby=one-price]");
    await one.getByLabel("Price per hour ($)").fill("25"); await one.getByRole("button", { name: /Set|Save/ }).first().click(); await saved();
    const contact = o.page.getByRole("heading", { name: "Contact", exact: true }).locator("xpath=ancestor::*[self::section or self::div][1]");
    await contact.getByLabel("Phone").fill("+961 9 540 540"); await contact.getByRole("button", { name: "Save contact" }).click(); await saved();
    ok("O3 the owner added two courts, one price for all hours and a phone (database)", sql(`select count(*) from courts where club_id = '${OB}' and active`) === "2"
       && sql(`select count(*) from price_rules where club_id = '${OB}'`) !== "0" && /540/.test(sql(`select coalesce(contact_phone, '') from clubs where id = '${OB}'`)));
    await go(o.page, "/staff/zz-onboard/setup");
    const after = await todo();
    const offered = await o.page.locator("text=What players would be offered").count();
    ok("O4 every step done; players would be offered free times at $25 for 60 min; ready for MatchSlot's review", after.length === 0 && offered === 1
       && (await o.page.locator("text=$25.00").count()) > 0
       // 0153: a club created by server work is approved by that act, so it reads "Approved, not yet published"
       && (await o.page.locator(`text=${sql("select to_regproc('club_onboarding_state') is not null") === "t" ? "Approved, not yet published" : "Ready for MatchSlot's review"}`).count()) === 1, after.join(" | "));
    await shot(o.page, "desktop-onboarding-ready");
    const self = sql(`set role authenticated; set request.jwt.claim.sub = '${U.owner}'; update clubs set active = true where id = '${OB}' returning active`).split("\n").pop();
    // 0150 (16 Dec brief, WS6): MatchSlot approves a club once; its owner publishes it when ready, through
    // club_set_published only. Before 0150 only MatchSlot published. Either way a direct table write changes nothing.
    const ownerPublishes = sql("select to_regproc('club_set_published') is not null") === "t";
    const pub = o.page.getByTestId("publish-club");
    ok(ownerPublishes ? "O5 approved and ready: the owner is offered Publish; a direct table write still changes nothing"
                      : "O5 the owner cannot publish it (no button, and the database changes nothing)",
       (ownerPublishes ? (await pub.isVisible()) && (await pub.isEnabled()) : (await o.page.getByRole("button", { name: /^Publish/ }).count()) === 0)
       && sql(`select active from clubs where id = '${OB}'`) === "f", `owner update answered: ${self}`);
    if (ownerPublishes) {
      await pub.click();
      for (let i = 0; i < 40 && sql(`select active from clubs where id = '${OB}'`) !== "t"; i++) await o.page.waitForTimeout(250);
      ok("O5b the owner publishes it from set-up (recorded as the owner's act)", sql(`select active from clubs where id = '${OB}'`) === "t"
         && sql(`select count(*) from club_access_log where club_id = '${OB}' and actor_rank = 'owner'`) !== "0");
    }
    sql(`update clubs set active = true where id = '${OB}'`);   // before 0150: MatchSlot publishes it (web_e2e/club_onboarding.mjs)
    const v = await as(null, 390, 844); await go(v.page, `/club/zz-onboard?date=${DAY(1)}`);   // WS5: tomorrow, whatever the hour
    ok("O6 published by MatchSlot: a visitor on a phone finds it with free times (tomorrow: never clock-dependent)", (await v.page.getByText("Byblos Courts").count()) > 0 && (await v.page.getByRole("button", { name: /, free$/ }).count()) > 0);
    await shot(v.page, "phone-onboarded-public");
    await Promise.all([o.ctx.close(), v.ctx.close()]); }

  // ---- B10: the public club page: what a player needs before booking, and the next free times one tap away
  { const C = sql("select id from clubs where slug = 'cedars'");
    sql(`insert into club_media (club_id, kind, external_url, caption, sort, width, height, created_by) values
         ('${C}', 'cover', '/test-media/cedars-padel.jpg', null, 0, 1200, 750, '${U.owner}'),
         ('${C}', 'gallery', '/test-media/cedars-tennis.jpg', 'Clay tennis courts', 1, 1200, 750, '${U.owner}'),
         ('${C}', 'gallery', '/test-media/cedars-clubhouse.jpg', 'The clubhouse', 2, 1200, 750, '${U.owner}')`); }
  for (const [w, h, tag] of [[390, 844, "phone"], [1440, 900, "desktop"]]) {
    const v = await as(null, w, h); await go(v.page, "/club/cedars");
    const chips = (await v.page.locator('section[aria-label="About this club"] li').allInnerTexts()).join(" | ");
    const next = v.page.locator('[aria-label="Next available times"] a');
    ok(`P1 ${tag}: courts per sport, payment, cancellation and booking window on the booking page`,
       /padel court/i.test(chips) && /Pay at the club/.test(chips) && /Free cancellation until \d+ h before/.test(chips) && /Book up to \d+ days ahead/.test(chips), chips.slice(0, 160));
    const n = await next.count();
    ok(`P2 ${tag}: next free times shown (up to 8, one court per time)`, n > 0 && n <= 8, `${n}`);
    // review 10 Dec: the club's photos, where it is and its facilities come first; the next free times stay on the first screen
    const photo = v.page.locator('section[aria-label="About this club"] img:visible').first();
    const pb = await photo.boundingBox(), nb = await next.first().boundingBox();
    const where = await v.page.getByText("Main road, Byblos").first().isVisible();
    const dir = await v.page.getByRole("link", { name: "Directions" }).first().isVisible();
    const fac = (await v.page.locator('[aria-label="Facilities"] li').allInnerTexts()).map((t) => t.replace("✓", "").trim());
    ok(`P4 ${tag}: photos lead (main photo above the next free times), with where it is, directions and the facilities it confirmed`,
       !!pb && !!nb && pb.y < nb.y && where && dir && fac.includes("Parking") && fac.includes("Showers") && !fac.includes("Equipment rental"), `photo y ${pb?.y}, next y ${nb?.y}, ${fac.join(",")}`);
    ok(`P5 ${tag}: quick booking stays on the first screen (the first next free time within ${h}px)`, !!nb && nb.y + nb.height <= h, `next at ${Math.round(nb?.y ?? -1)}`);
    await shot(v.page, `${tag}-club-public`);
    if (tag === "phone" && n) {
      const label = (await next.first().innerText()).split("\n");
      await next.first().click(); await v.page.waitForURL(/at=.*court=/); await v.page.waitForLoadState("networkidle");
      await v.page.waitForTimeout(800);
      const picked = await v.page.locator('button[aria-label$=", selected"]').evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
      ok("P3 tapping a next free time opens the grid with that court and time chosen", picked.some((l) => l.startsWith(label[1] + ", " + label[0].slice(-5))), `${label.join(" ")} -> ${picked.join(" | ")}`);
      await shot(v.page, "phone-club-public-picked");
    }
    await v.ctx.close();
  }

  // ---- R1 (S1): Find on every date. A customer booked "some day": the desk's Find (this day only) offers every date
  { sql(`insert into bookings (id, club_id, court_id, guest_name, guest_phone, start_at, end_at, status, source, created_by, price_usd, fee_usd)
         select v.id::uuid, k.club_id, k.id, 'Zz Findme Karam', '+961 71 444 909', v.st, v.st + interval '1 hour', 'confirmed', 'staff', '${U.reception}', 30, 0
           from (select id, club_id from courts where club_id = (select id from clubs where slug = 'cedars') order by sort limit 1) k,
                (values ('f1d00000-0000-4000-8000-000000000001', (((now() at time zone 'Asia/Beirut')::date + 9) + time '07:00') at time zone 'Asia/Beirut'),
                        ('f1d00000-0000-4000-8000-000000000002', (((now() at time zone 'Asia/Beirut')::date - 40) + time '07:00') at time zone 'Asia/Beirut')) v(id, st)`);
    const { ctx, page } = await as("reception", 1440, 900); await go(page, "/staff/cedars");
    await page.getByRole("searchbox", { name: /Find a booking/ }).fill("findme");
    const link = page.getByRole("button", { name: /Search every date for “findme”/ });
    ok("F1 the day's Find offers every date when nothing on this day matches (a posted button, P2)", (await link.count()) === 1 && (await page.locator("text=No booking on this day matches.").count()) === 1);
    await link.click(); await page.waitForURL(/\/staff\/cedars\/bookings$/, { timeout: 15000 }).catch(() => {});
    await page.getByTestId("find-count").waitFor({ timeout: 15000 }).catch(() => {}); await page.waitForLoadState("networkidle");
    ok("F1b P2: the every-date results come with an address that carries no name or search, and nothing stored anywhere",
       /\/staff\/cedars\/bookings$/.test(page.url()) && (await storedAnywhere(ctx, page, "findme")).length === 0, `${page.url()} ${(await storedAnywhere(ctx, page, "findme")).join(", ")}`);
    const up = await page.getByRole("region", { name: "Upcoming" }).innerText().catch(() => "");
    const past = await page.getByRole("region", { name: "Earlier" }).innerText().catch(() => "");
    ok("F2 every date: the booking 9 days ahead under Upcoming and the one 40 days back under Earlier, with name and phone",
       /Zz Findme Karam/.test(up) && /\+961 71 444 909/.test(up) && /Zz Findme Karam/.test(past), `${up.slice(0, 120)} || ${past.slice(0, 120)}`);
    await shot(page, "desktop-find-every-date");
    await page.getByRole("region", { name: "Upcoming" }).getByRole("link", { name: "Open day" }).first().click();
    const want = sql(`select ((now() at time zone 'Asia/Beirut')::date + 9)::text`);
    await page.waitForURL(new RegExp(`/staff/cedars\\?date=${want}`), { timeout: 15000 }).catch(() => {});
    ok("F3 Open day goes to that day's calendar", page.url().includes(`date=${want}`), page.url());
    // 0151 (campaign III, WS4): a number is searched from its start; the middle digits "444909" no longer match
    await findEvery(page, "cedars", "71 444 9");
    ok("F4 the start of the phone finds the same two", (await page.locator("text=Zz Findme Karam").count()) === 2);
    await findEvery(page, "cedars", "44");
    ok("F5 two digits are not a search: the one-day list, no every-date offer, no error", !(await page.locator("text=Couldn't").count()) && (await page.getByRole("search", { name: "Find in this list" }).count()) === 1
       && (await page.getByRole("button", { name: "Search every date" }).count()) === 0);
    await ctx.close();
    const t = await as("other", 1440, 900); await findEvery(t.page, "tripoli-tennis", "findme");
    ok("F6 another club's desk (Tripoli's receptionist) searches every date and finds nothing of Cedars'", (await t.page.getByTestId("find-count").count()) === 1 && (await t.page.locator("text=Zz Findme Karam").count()) === 0);
    await t.ctx.close();
    // F7: never silently partial. 55 matches: page 1 says 1–50 of 55 and links the next 5; page 2 shows them
    sql(`insert into bookings (club_id, court_id, guest_name, start_at, end_at, status, source, created_by, price_usd, fee_usd)
         select k.club_id, k.id, 'Zz Pager ' || n, st, st + interval '1 hour', 'confirmed', 'staff', '${U.reception}', 30, 0
           from (select id, club_id from courts where club_id = (select id from clubs where slug = 'cedars') order by sort limit 1) k,
                generate_series(1, 55) n, lateral (select (((now() at time zone 'Asia/Beirut')::date + 20 + n) + time '07:00') at time zone 'Asia/Beirut' st) s`);
    const pg = await as("reception", 1440, 900); await findEvery(pg.page, "cedars", "zz pager");
    const c1 = await pg.page.getByTestId("find-count").innerText();
    const next = pg.page.getByRole("navigation", { name: "Pages of results" }).getByRole("button", { name: "Next 5" });
    ok("F7 55 matches: page 1 says 1–50 of 55 and offers the next 5 (nothing hidden)", /1–50 of 55/.test(c1) && (await next.count()) === 1 && (await pg.page.locator("section[aria-label] li").count()) === 50, c1);
    await next.click(); await pg.page.getByText(/51–55 of 55/).waitFor({ timeout: 15000 }).catch(() => {}); await pg.page.waitForLoadState("networkidle");
    const c2 = await pg.page.getByTestId("find-count").innerText();
    ok("F8 page 2: 51–55 of 55, the last five, and Previous", /51–55 of 55/.test(c2) && (await pg.page.locator("section[aria-label] li").count()) === 5
       && (await pg.page.getByRole("button", { name: "Previous 50" }).count()) === 1, c2);
    { const ef = pg.page.getByRole("form", { name: "Search every date" });
      await ef.locator('input[name="from"]').fill(DAY(21)); await ef.locator('input[name="to"]').fill(DAY(23));
      await ef.getByRole("button", { name: "Search" }).click(); await pg.page.getByText(/1–3 of 3/).waitFor({ timeout: 15000 }).catch(() => {}); await pg.page.waitForLoadState("networkidle"); }
    ok("F9 a date range narrows it: 1–3 of 3", /1–3 of 3/.test(await pg.page.getByTestId("find-count").innerText()));
    await pg.ctx.close();
    sql(`delete from bookings where guest_name like 'Zz Pager %'`);
    sql(`delete from bookings where id in ('f1d00000-0000-4000-8000-000000000001', 'f1d00000-0000-4000-8000-000000000002')`);
  }

  // ---- R2 live across devices and R4 check-in (draft 0143). Cedars opens all day for this block, then is restored.
  {
    sql(`update clubs set open_time = '00:00', close_time = '24:00' where slug = 'cedars'`);
    const { ctx, page } = await as("reception", 1440, 900); await go(page, "/staff/cedars");
    await page.waitForTimeout(1500);                                       // the first fingerprint is taken
    // another device (here: the database directly, as a player's booking would) adds a booking on a free court, now
    sql(`insert into bookings (id, club_id, court_id, guest_name, start_at, end_at, status, source, created_by, price_usd, fee_usd)
         select 'f1d00000-0000-4000-8000-0000000000a1', k.club_id, k.id, 'Zz Live Arrival', date_trunc('hour', now()), date_trunc('hour', now()) + interval '1 hour', 'confirmed', 'staff', '${U.reception}', 30, 0
           from courts k where k.club_id = (select id from clubs where slug = 'cedars') and k.active
            and not exists (select 1 from bookings b where b.court_id = k.id and b.status in ('confirmed', 'pending') and tstzrange(b.start_at, b.end_at) && tstzrange(date_trunc('hour', now()), date_trunc('hour', now()) + interval '1 hour'))
            and not exists (select 1 from blocks x where x.court_id = k.id and tstzrange(x.start_at, x.end_at) && tstzrange(date_trunc('hour', now()), date_trunc('hour', now()) + interval '1 hour'))
          order by k.sort limit 1`);
    const t0 = Date.now();
    const chip = page.getByRole("button", { name: /^Zz Live Arrival,/ });
    await chip.first().waitFor({ timeout: 8000 }).catch(() => {});
    const seen = Date.now() - t0;
    ok("L1 a booking made elsewhere appears on an open desk within seconds, without reloading (fingerprint every 3 s)", (await chip.count()) === 1 && seen < 8000, `${seen} ms`);
    await chip.first().click();
    await page.getByRole("button", { name: "Arrived" }).click();
    await page.getByRole("button", { name: /^Zz Live Arrival,.*, arrived,/ }).first().waitFor({ timeout: 8000 }).catch(() => {});
    ok("A1 the database recorded the arrival, by this receptionist", sql(`select (arrived_by = '${U.reception}') from bookings where id = 'f1d00000-0000-4000-8000-0000000000a1'`) === "t");
    const label = await page.getByRole("button", { name: /^Zz Live Arrival,/ }).first().getAttribute("aria-label");
    ok("A2 the grid says so (✓ and 'arrived' in its label)", /, arrived,/.test(label ?? ""), label ?? "");
    await page.getByRole("button", { name: /^Zz Live Arrival,/ }).first().click();
    await page.getByText(/✓ Arrived \d\d:\d\d/).first().waitFor({ timeout: 8000 }).catch(() => {});
    ok("A3 reopened: the panel shows the arrival time with Undo; Mark no-show is no longer offered",
       (await page.getByText(/✓ Arrived \d\d:\d\d/).count()) >= 1 && (await page.getByRole("button", { name: "Undo" }).count()) === 1 && (await page.getByRole("button", { name: "Mark no-show" }).count()) === 0);
    await shot(page, "desktop-arrived");
    // Paul's E3 (12 Dec): a checked-in booking is not cancelled the ordinary way; reception is told who can
    ok("E3-UI1 reception, checked in: no ordinary cancellation, told a manager or the owner cancels with a reason",
       (await page.getByRole("button", { name: "Cancel booking" }).count()) === 0 && (await page.getByText(/only a manager or the owner can cancel this booking, with a reason/).count()) === 1);
    await ctx.close();
    { const m = await as("manager", 1440, 900); await go(m.page, "/staff/cedars"); await m.page.waitForTimeout(1500);
      await m.page.getByRole("button", { name: /^Zz Live Arrival,/ }).first().click();
      await m.page.getByRole("button", { name: /Cancel after check-in/ }).click();
      const confirm = m.page.getByRole("button", { name: "Confirm cancellation" });
      const offAtFirst = await confirm.isDisabled();
      await m.page.getByLabel("Reason").selectOption("court_unusable");
      await shot(m.page, "desktop-cancel-after-checkin");
      await confirm.click(); await m.page.waitForTimeout(2500);
      ok("E3-UI2 a manager cancels it after check-in only with a reason: cancelled (club-caused), the reason recorded as a desk event by the manager",
         offAtFirst && sql(`select status || '|' || coalesce(cancelled_cause, '-') from bookings where id = 'f1d00000-0000-4000-8000-0000000000a1'`) === "cancelled|club"
         && sql(`select count(*) from booking_desk_events where booking_id = 'f1d00000-0000-4000-8000-0000000000a1' and kind = 'cancelled_after_arrival' and reason = 'court_unusable' and by_profile = '${U.manager}'`) === "1",
         sql(`select status || '|' || coalesce(cancelled_cause, '-') from bookings where id = 'f1d00000-0000-4000-8000-0000000000a1'`));
      await m.ctx.close(); }
    sql(`delete from bookings where id = 'f1d00000-0000-4000-8000-0000000000a1'`);
    sql(`update clubs set open_time = '07:00', close_time = '23:00' where slug = 'cedars'`);
  }

  // ---- Hours & closures (draft 0143): a midday break on weekdays catches existing bookings → listed, confirmed, KEPT
  {
    const confirmed0 = sql(`select count(*) from bookings where club_id = (select id from clubs where slug = 'cedars') and status = 'confirmed' and start_at > now()`);
    const caught = sql(`select count(*) from bookings b where b.club_id = (select id from clubs where slug = 'cedars') and b.status in ('confirmed', 'pending') and b.end_at > now()
       and extract(isodow from b.start_at at time zone 'Asia/Beirut') between 1 and 5
       and (b.start_at at time zone 'Asia/Beirut')::time < '16:00' and (b.end_at at time zone 'Asia/Beirut')::time > '13:00'`);
    const r = await as("reception", 1440, 900); await go(r.page, "/staff/cedars/hours");
    ok("H1 a receptionist is told hours are for managers and owners (no editor)", (await r.page.getByText("Hours are set by managers and owners").count()) === 1 && (await r.page.getByRole("button", { name: "Save weekly hours" }).count()) === 0);
    await r.ctx.close();
    const { ctx, page } = await as("manager", 1440, 900); await go(page, "/staff/cedars/hours");
    ok("H2 a manager sees every weekday at today's single pair (07:00–23:00)", (await page.getByRole("group", { name: "Monday" }).locator("select").count()) === 2);
    const mon = page.getByRole("group", { name: "Monday" });
    await mon.getByLabel("Monday period 1 closes").selectOption("780");                 // 07:00–13:00
    await mon.getByRole("button", { name: "Add a period" }).click();                     // 14:00–24:00 by default
    await mon.getByLabel("Monday period 2 opens").selectOption("960");                  // 16:00
    await mon.getByLabel("Monday period 2 closes").selectOption("1380");                // 23:00
    await page.getByRole("button", { name: "Copy Monday to Tuesday–Friday" }).click();
    await page.getByRole("button", { name: "Save weekly hours" }).click();
    const dlg = page.getByRole("alertdialog", { name: "Bookings outside the new hours" });
    await dlg.waitFor({ timeout: 10000 }).catch(() => {});
    const shown = await dlg.locator("li").count();
    ok("H3 the existing bookings in the new midday break are listed before anything changes", Number(caught) > 0 && shown === Number(caught) && sql(`select count(*) from club_weekly_hours where club_id = (select id from clubs where slug = 'cedars')`) === "0", `${shown} listed, ${caught} expected`);
    await shot(page, "desktop-hours-confirm");
    await dlg.getByRole("button", { name: /^Save and keep these/ }).click();
    await page.getByRole("status").filter({ hasText: "Weekly hours: saved" }).waitFor({ timeout: 10000 }).catch(() => {});
    ok("H4 confirmed: the schedule is saved (2 periods Mon–Fri, 1 at the weekend = 12 rows); every booking kept (same count, none cancelled)",
       sql(`select count(*) from club_weekly_hours where club_id = (select id from clubs where slug = 'cedars')`) === "12"
       && sql(`select count(*) from bookings where club_id = (select id from clubs where slug = 'cedars') and status = 'confirmed' and start_at > now()`) === confirmed0);
    await page.reload(); await page.waitForLoadState("networkidle");
    ok("H5 the kept bookings are listed under 'Bookings outside the opening hours'",
       (await page.getByRole("region", { name: "Bookings outside the opening hours" }).locator("li").count()) === Number(caught));
    // a holiday
    const hol = sql(`select ((now() at time zone 'Asia/Beirut')::date + 30)::text`);
    const form = page.getByRole("form", { name: "Add a special day" });
    await form.getByLabel("Date").fill(hol); await form.getByLabel("Note (optional)").fill("Zz holiday");
    await form.getByRole("button", { name: "Save this day" }).click();
    await page.getByRole("status").filter({ hasText: /Closed on .*: saved/ }).waitFor({ timeout: 10000 }).catch(() => {});
    ok("H6 a holiday 30 days ahead: closed in the database with its note", sql(`select count(*) || ' ' || max(note) from club_date_hours where club_id = (select id from clubs where slug = 'cedars') and on_date = '${hol}' and open_min is null`) === "1 Zz holiday");
    // a recurring block with a booking in the way: nothing created, the clash named
    const rb = page.getByRole("form", { name: "New recurring block" });
    const way = sql(`select (b.start_at at time zone 'Asia/Beirut')::date || '|' || extract(isodow from b.start_at at time zone 'Asia/Beirut') || '|' || to_char(b.start_at at time zone 'Asia/Beirut', 'HH24:MI') || '|' || k.name || '|' || to_char(b.end_at at time zone 'Asia/Beirut', 'HH24:MI')
         from bookings b join courts k on k.id = b.court_id where b.club_id = (select id from clubs where slug = 'cedars') and b.status = 'confirmed' and b.start_at > now() + interval '1 day'
          and (b.start_at at time zone 'Asia/Beirut')::time >= '16:00' and extract(isodow from b.start_at at time zone 'Asia/Beirut') between 1 and 5 order by b.start_at limit 1`).split("|");
    await rb.getByLabel(way[3], { exact: true }).check();
    await rb.getByLabel("Every").selectOption(way[1]);
    const [h1, m1] = way[2].split(":").map(Number); await rb.getByLabel(/^From/).selectOption(String(h1 * 60 + m1));
    const [h2, m2] = way[4].split(":").map(Number); await rb.getByLabel(/^To/).selectOption(String(h2 * 60 + m2));
    await rb.getByLabel("Reason").fill("Zz academy");
    await rb.getByLabel("First week").fill(way[0]); await rb.getByLabel("Last week").fill(sql(`select ('${way[0]}'::date + 14)::text`));
    await rb.getByRole("button", { name: "Check" }).click();
    await page.getByText(/in the way, so nothing can be created yet/).waitFor({ timeout: 10000 }).catch(() => {});
    ok("H7 a weekly block over an existing booking: the check names the clash; nothing is created",
       (await page.getByText("a booking is there").count()) >= 1 && sql(`select count(*) from block_series where reason = 'Zz academy'`) === "0");
    await ctx.close();
    sql(`delete from club_weekly_hours where club_id = (select id from clubs where slug = 'cedars'); delete from club_date_hours where club_id = (select id from clubs where slug = 'cedars');
         update clubs set open_time = '07:00', close_time = '23:00' where slug = 'cedars'`);
  }

  // ---- accessibility of the pages changed on 10 Dec (axe, WCAG 2.1 A/AA; critical and serious fail, as web_e2e WS11)
  { const AXE = fs.readFileSync(`${process.env.PW_MODULE}/axe-core/axe.min.js`, "utf8");
    for (const [who, w, h, p, open] of [[null, 390, 844, "/club/cedars"], [null, 834, 1112, "/club/cedars"], [null, 1440, 900, "/club/cedars"], [null, 390, 844, `/club/cedars?date=${DAY(-1)}`], [null, 1440, 900, `/club/cedars?date=${DAY(-1)}`],
                                        ["reception", 390, 844, "/staff/cedars", true], ["reception", 1440, 900, "/staff/cedars"], ["owner", 390, 844, "/staff/cedars/money"], ["reception", 390, 844, "every-date search for walk (posted, P2)"], ["manager", 390, 844, "/staff/cedars/hours"], ["manager", 1440, 900, "/staff/cedars/hours"]]) {
      const { ctx, page } = await as(who, w, h);
      if (p.startsWith("every-date")) await findEvery(page, "cedars", "walk"); else await go(page, p);
      await page.waitForTimeout(300);
      if (open) await page.locator('header nav[aria-label="Club sections"] summary').click();
      await page.addScriptTag({ content: AXE });
      const v = await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }, resultTypes: ["violations"] }))
        .violations.filter((x) => ["critical", "serious"].includes(x.impact)).map((x) => `${x.id} ${x.nodes.map((n) => n.target.join(" ")).slice(0, 2).join(", ")}`));
      ok(`A11Y ${p} at ${w}px${open ? " (More open)" : ""}${who ? ` as ${who}` : ""}: no critical or serious violation`, v.length === 0, v.join(" | "));
      await ctx.close();
    } }

  // ---- review 10 Dec: the all-courts calendar is the reception's main view; no "free" while the club is closed
  { const { ctx, page } = await as("reception", 1440, 900); await go(page, "/staff/cedars");
    const tabs = await page.locator("main a", { hasText: /^(Courts|Now|Week|List)$/ }).allInnerTexts();
    const cols = new Set((await page.getByRole("group", { name: /^Courts, / }).getByRole("button", { name: /^Add booking / })
      .evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")))).map((l) => l.replace(/^Add booking (.+) \d\d:\d\d$/, "$1"))).size;
    const courtsN = Number(sql("select count(*) from courts c join clubs k on k.id = c.club_id where k.slug = 'cedars' and c.active"));
    ok("V1 the receptionist's calendar opens on every court side by side (Courts first, then Now, Week, List)",
       tabs.join(",") === "Courts,Now,Week,List" && (cols === courtsN || cols > 1), `${tabs.join(",")}; ${cols} of ${courtsN} courts`);
    await shot(page, "desktop-calendar"); await ctx.close(); }
  { // Tripoli made closed right now (opening a while from now), its manager looks at "Now", then the hours are restored
    const was = sql("select open_time || '|' || close_time from clubs where slug = 'tripoli-tennis'").split("|");
    // WS5: a one-hour opening that is never "now": after the current hour when there is room before midnight, before it
    // otherwise (late at night: "Opens tomorrow"). Always applied; the check never depends on the hour it runs.
    const h = Number(sql("select extract(hour from now() at time zone 'Asia/Beirut')::int"));
    const loc = h <= 21 ? [`${String(h + 1).padStart(2, "0")}:00`, `${String(h + 2).padStart(2, "0")}:00`] : [`${String(h - 2).padStart(2, "0")}:00`, `${String(h - 1).padStart(2, "0")}:00`];
    const shifted = true;
    sql(`update clubs set open_time = '${loc[0]}', close_time = '${loc[1]}' where slug = 'tripoli-tennis'`);
    const { ctx, page } = await as("manager", 390, 844); await go(page, "/staff/tripoli-tennis?view=now");
    const body = await page.locator("main").innerText();
    if (shifted) ok("V2 the club is closed now: it says so and when it opens; no court is labelled free",
       /The club is closed now/.test(body) && new RegExp(`Opens ${h <= 21 ? "today" : "tomorrow"} at ${loc[0]}`).test(body) && !/· free/.test(body), body.slice(0, 120).replace(/\n/g, " / "));
    await shot(page, "phone-calendar-closed");
    if (shifted) sql(`update clubs set open_time = '${was[0]}', close_time = '${was[1]}' where slug = 'tripoli-tennis'`);
    await ctx.close(); }
  for (const who of ["owner", "reception"]) {   // every section the person may open is reachable on a phone
    const d = await as(who, 1440, 900); await go(d.page, "/staff/cedars/overview");
    const rail = await d.page.locator('aside nav[aria-label="Club sections"] a').allInnerTexts(); await d.ctx.close();
    const { ctx, page } = await as(who, 390, 844); await go(page, "/staff/cedars/overview");
    const bar = page.locator('header nav[aria-label="Club sections"]');
    const tabs = await bar.locator(":scope > a").allInnerTexts();
    const inView = await bar.locator(":scope > a, summary").evaluateAll((els) => els.every((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth; }));
    await bar.locator("summary").click();
    const more = await bar.locator("details a").allInnerTexts();
    const all = [...tabs, ...more].filter((t) => rail.includes(t));
    ok(`V3 ${who} on a phone: all ${rail.length} sections one tap away (tabs + More), nothing off the screen edge`,
       inView && rail.every((r) => all.includes(r)), `rail ${rail.join(",")}; tabs ${tabs.join(",")}; more ${more.join(",")}`);
    if (who === "owner") await shot(page, "phone-more-open");
    await ctx.close();
  }

  // ---- B4: the reception calendar inside the workspace
  { const { ctx, page } = await as("reception", 1440, 900);
    const day = sql("select to_char((now() at time zone 'Asia/Beirut')::date + 3, 'YYYY-MM-DD')");
    await go(page, `/staff/cedars?date=${day}&view=grid`);
    const rail = await page.locator('aside nav[aria-label="Club sections"] a[aria-current="page"]').allInnerTexts();
    ok("B4-1 the calendar is inside the workspace: the rail marks Calendar, no second staff bar", rail.join() === "Calendar" && (await page.locator('nav[aria-label="Club staff"]').count()) === 0, rail.join("|"));
    ok("B4-2 no duplicate navigation in the calendar header (no back link, no Payments/Settings links)",
       (await page.locator("main header a", { hasText: /^‹ Cedars|^Payments$|^Settings$/ }).count()) === 0);
    const chips = page.locator('[aria-label="Show courts"] a');
    const courtsShown = async () => new Set((await page.getByRole("group", { name: /^Courts, / }).getByRole("button", { name: /^Add booking / })
      .evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")))).map((l) => l.replace(/^Add booking (.+) \d\d:\d\d$/, "$1"))).size;
    const before = await courtsShown();
    await chips.nth(1).click(); await page.waitForURL(/court=/); await page.waitForLoadState("networkidle"); await page.waitForTimeout(500);
    const after = await courtsShown();
    ok("B4-3 the court filter shows one court (the chip marked)", before > 1 && after === 1 && (await page.locator('[aria-label="Show courts"] a[aria-current="true"]').count()) === 1, `${before} courts -> ${after}`);
    await shot(page, "desktop-calendar-one-court");
    // B4-4: the desk opens a free time, a player reserves that same time in the app meanwhile, then the desk saves
    await go(page, `/staff/cedars?date=${day}&view=grid`);
    const cells = await page.getByRole("group", { name: /^Courts, / }).getByRole("button", { name: /^Add booking / }).evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
    const label = cells.find((l) => / 1[0-6]:00$/.test(l)) ?? cells[0];
    const [, courtName, hhmm] = label.match(/^Add booking (.+) (\d\d:\d\d)$/);
    await page.getByRole("button", { name: label }).click();
    const dlg = page.getByRole("dialog"); await dlg.waitFor();
    await dlg.getByRole("combobox", { name: "Customer name" }).fill("Walk-in race");
    const len = dlg.getByRole("radiogroup", { name: "Booking length" }).getByRole("radio").first(); if (await len.count()) await len.click();
    const court = sql(`select id from courts where club_id = 'c9000000-0000-4000-8000-0000000c0001' and name = '${courtName.replace(/'/g, "''")}'`);
    const start = `((date '${day}' + time '${hhmm}') at time zone 'Asia/Beirut')`;
    const mins = sql("select min_booking_minutes from clubs where slug = 'cedars'");
    const player = sql(`select p.id from profiles p where p.id::text like 'c9000000-0000-4000-8000-0000000b%' and p.rules_accepted_at is not null
        and (select count(*) from bookings b where b.player_id = p.id and b.status in ('confirmed','pending') and b.start_at > now()) < 2 order by p.id limit 1`);
    const res = sql(`set role authenticated; set request.jwt.claim.sub = '${player}'; select reserve_quoted('${court}', ${start}, ${start} + interval '${mins} minutes', gen_random_uuid(), booking_quote('${court}', ${start}, ${start} + interval '${mins} minutes'))->>'result'`).split("\n").pop();
    await dlg.getByRole("button", { name: "Add booking" }).click();
    await page.waitForTimeout(2500);
    const said = (await page.locator("[role=alert], [role=status]").allInnerTexts()).join(" | ");
    const n = sql(`select count(*) from bookings where court_id = '${court}' and status in ('confirmed','pending') and period && tstzrange(${start}, ${start} + interval '${mins} minutes')`);
    ok("B4-4 a player reserved the time the desk had open: the desk's save is refused by name, one booking (the player's)",
       /confirmed|booked/.test(res) && n === "1" && /taken|no longer free|already booked|not free/i.test(said), `${res}; ${n} booking(s); "${said.slice(0, 160)}"`);
    await shot(page, "desktop-calendar-taken");
    await ctx.close(); }

  // ---- money at the desk: double submit records once; amounts stay right
  { const { ctx, page } = await as("reception", 1440, 900);
    const day = sql("select to_char((b.start_at at time zone 'Asia/Beirut')::date, 'YYYY-MM-DD') from bookings b cross join lateral booking_money(b.id) m where b.club_id = 'c9000000-0000-4000-8000-0000000c0001' and m.outstanding_cents > 0 and b.status = 'confirmed' and b.end_at < now() order by b.start_at desc limit 1");
    await go(page, `/staff/cedars/money?date=${day}`);
    const form = page.locator('form[aria-label^="Record a payment"]').first();
    const label = await form.getAttribute("aria-label");
    const before = Number(sql("select count(*) from club_ledger where kind = 'payment'"));
    await form.locator("select").selectOption("card");
    const btn = form.getByRole("button", { name: "Record" });
    await Promise.all([btn.click(), btn.click({ force: true }).catch(() => {})]);   // a double tap
    await page.waitForTimeout(2500);
    await shot(page, "desktop-money-recorded");
    const after = Number(sql("select count(*) from club_ledger where kind = 'payment'"));
    ok("M1 reception: a double tap on Record (card) records ONE payment", after - before === 1, `${label}: ${after - before} new rows`);
    { const said = await page.locator('[role=status]').first().innerText().catch(() => "");
      ok("M2 ...and the page says so above the list (the paid row has left it)", /Recorded\. Left to pay on this booking: \$0\.00|Already recorded .*Nothing was added/.test(said), said); }
    const cash = page.locator('form[aria-label^="Record a payment"]').first();
    await cash.locator("select").selectOption("cash"); await cash.getByRole("button", { name: "Record" }).click(); await page.waitForTimeout(1500);
    ok("M3 cash without an open drawer: refused by name, nothing recorded", (await page.locator("text=Open your cash drawer first").count()) >= 1 && Number(sql("select count(*) from club_ledger where kind = 'payment'")) === after);
    // review 10 Dec: the same money on two screens. This page shows a booking owing X; meanwhile another screen (the app)
    // records part of it. Recording from this page, which still shows X, is refused and nothing is added.
    await go(page, `/staff/cedars/money?date=${day}`);
    const f2 = page.locator('form[aria-label^="Record a payment"]').first();
    const bk = await f2.locator('input[name="booking"]').inputValue(), seenShown = await f2.locator('input[name="seen"]').inputValue(), revShown = await f2.locator('input[name="rev"]').inputValue();
    const mid = sql(`select outstanding_cents from booking_money('${bk}')`);
    sql(`insert into club_ledger (club_id, booking_id, kind, method, amount_cents, recorded_by, request_id) values ('c9000000-0000-4000-8000-0000000c0001', '${bk}', 'payment', 'card', 100, '${U.manager}', gen_random_uuid())`);
    const n0 = Number(sql(`select count(*) from club_ledger where booking_id = '${bk}' and kind = 'payment'`));
    await f2.locator("select").selectOption("card"); await f2.getByRole("button", { name: "Record" }).click(); await page.waitForTimeout(2000);
    const said2 = await page.locator('[role=status], [role=alert]').allInnerTexts();
    ok("M4 another screen recorded part of it first: this page's payment is refused (changed on another screen), nothing added",
       seenShown === mid && revShown === sql(`select count(*) - 1 from club_ledger where booking_id = '${bk}'`) && said2.some((t) => /changed on another screen/.test(t)) && Number(sql(`select count(*) from club_ledger where booking_id = '${bk}' and kind = 'payment'`)) === n0,
       `${seenShown}/${mid}; ${said2.join(" | ").slice(0, 160)}`);
    await shot(page, "desktop-money-changed-elsewhere");
    // campaign III: a mistake at the desk corrected on the website — open the drawer, take cash, void it (own entry,
    // with a reason), close the drawer; then the owner records a waiver. Every step checked in the database.
    await go(page, `/staff/cedars/money?date=${day}`);
    await page.locator('form').filter({ has: page.getByRole("button", { name: "Open my drawer" }) }).getByRole("button", { name: "Open my drawer" }).click();
    await page.waitForTimeout(1500); await go(page, `/staff/cedars/money?date=${day}`);
    const f3 = page.locator(`form[aria-label^="Record a payment"]:has(input[name="booking"][value="${bk}"])`);
    await f3.locator('input[name="amount"]').fill("1.00"); await f3.locator("select").selectOption("cash"); await f3.getByRole("button", { name: "Record" }).click();
    await page.waitForTimeout(2000);
    const cashId = sql(`select max(id) from club_ledger where booking_id = '${bk}' and kind = 'payment' and method = 'cash' and recorded_by = '${U.reception}'`);
    ok("M5 reception opened her drawer and took $1.00 cash on the booking (database)", cashId !== "" && sql(`select amount_cents from club_ledger where id = ${cashId || 0}`) === "100", cashId);
    await go(page, `/staff/cedars/money?date=${day}&b=${bk}`);
    const voidForm = page.locator(`form[aria-label^="Void"]:has(input[name="entry"][value="${cashId}"])`);
    await voidForm.locator('input[name="reason"]').fill("typed on the wrong booking");
    await shot(page, "desktop-money-entries");
    await voidForm.getByRole("button", { name: "Void this payment" }).click(); await page.waitForTimeout(2000);
    ok("M6 she voids her own cash payment from the booking's entries, with the reason kept; the screen says so",
       sql(`select count(*) || '|' || max(reason) from club_ledger where voids_id = ${cashId || 0} and kind = 'void'`) === "1|typed on the wrong booking"
       && (await page.locator("text=Payment voided").count()) >= 1,
       `${sql(`select count(*) || '|' || coalesce(max(reason), '-') from club_ledger where voids_id = ${cashId || 0} and kind = 'void'`)}; ${(await page.locator('[role=status], [role=alert]').allInnerTexts()).join(" | ").slice(0, 200)}`);
    ok("M6b a receptionist sees no owner correction form", (await page.locator('form[aria-label="Owner correction"]').count()) === 0);
    await go(page, `/staff/cedars/money?date=${day}`);
    const close = page.locator('form[aria-label="Close my drawer"]');
    await close.locator('input[name="counted"]').fill("0.00"); await close.getByRole("button", { name: "Close my drawer" }).click(); await page.waitForTimeout(2000);
    ok("M7 she closes her drawer with $0.00 counted: matches (the void took the cash back out), closed in the database",
       sql(`select count(*) from cash_sessions where opened_by = '${U.reception}' and closed_at is not null and counted_cents = 0 and expected_cents = 0`) !== "0"
       && (await page.locator("text=The count matches").count()) >= 1,
       `${sql(`select coalesce(string_agg(coalesce(closed_at::text, 'open') || ' ' || coalesce(counted_cents::text, '-') || '/' || coalesce(expected_cents::text, '-'), '; '), 'none') from cash_sessions where opened_by = '${U.reception}'`)}; ${(await page.locator('[role=status], [role=alert]').allInnerTexts()).join(" | ").slice(0, 200)}`);
    await ctx.close(); }
  // Paul's D1 (12 Dec): the owner closes another person's open drawer (e.g. when removing their access); the cashier
  // stays recorded as the one who opened it, the owner as the one who closed it, with the count and the reason
  { const r = await as("reception", 1440, 900); await go(r.page, `/staff/cedars/money`);
    await r.page.locator('form').filter({ has: r.page.getByRole("button", { name: "Open my drawer" }) }).getByRole("button", { name: "Open my drawer" }).click();
    await r.page.waitForTimeout(1500); await r.ctx.close();
    const sess = sql(`select id from cash_sessions where opened_by = '${U.reception}' and closed_at is null`);
    const mg = await as("manager", 1440, 900); await go(mg.page, `/staff/cedars/money`);
    ok("D1-UI1 a manager is not offered other people's drawers", (await mg.page.getByText(/Other drawers still open/).count()) === 0);
    await mg.ctx.close();
    const o = await as("owner", 1440, 900); await go(o.page, `/staff/cedars/money`);
    const card = o.page.getByText(/Other drawers still open \(1\)/);
    const form = o.page.locator('form[aria-label^="Close "][aria-label$="\'s drawer"]');
    const shown = (await card.count()) === 1 && (await form.count()) === 1;
    await form.locator('select[name="reason"]').selectOption("access_revoked");
    await shot(o.page, "desktop-owner-close-drawer");
    await form.getByRole("button", { name: "Close this drawer" }).click(); await o.page.waitForTimeout(2000);
    ok("D1-UI2 the owner sees the receptionist's open drawer and closes it (count as expected, reason access removed): opened by her, closed by the owner, recorded in the access log",
       shown && sess !== "" && sql(`select opened_by || '|' || closed_by || '|' || close_kind || '|' || close_reason || '|' || (counted_cents = expected_cents) from cash_sessions where id = '${sess || "00000000-0000-0000-0000-000000000000"}'`) === `${U.reception}|${U.owner}|owner|access_revoked|true`
       && sql(`select count(*) from club_access_log where action = 'drawer_closed_by_owner' and ref::text = '${sess || "-"}'`) === "1",
       sql(`select coalesce(string_agg(coalesce(closed_by::text, 'open') || ' ' || coalesce(close_kind, '-'), '; '), 'none') from cash_sessions where opened_by = '${U.reception}' and opened_at > now() - interval '5 minutes'`));
    await o.ctx.close(); }
  { const { ctx, page } = await as("owner", 1440, 900);
    const day = sql("select to_char((b.start_at at time zone 'Asia/Beirut')::date, 'YYYY-MM-DD') from bookings b cross join lateral booking_money(b.id) m where b.club_id = 'c9000000-0000-4000-8000-0000000c0001' and m.outstanding_cents > 100 and b.status = 'confirmed' and b.end_at < now() order by b.start_at desc limit 1");
    const bk = sql(`select b.id from bookings b cross join lateral booking_money(b.id) m where b.club_id = 'c9000000-0000-4000-8000-0000000c0001' and m.outstanding_cents > 100 and b.status = 'confirmed' and (b.start_at at time zone 'Asia/Beirut')::date = '${day}' order by b.start_at desc limit 1`);
    const owed = Number(sql(`select outstanding_cents from booking_money('${bk}')`));
    await go(page, `/staff/cedars/money?date=${day}&b=${bk}`);
    const oe = page.locator('form[aria-label="Owner correction"]');
    await oe.locator('select[name="kind"]').selectOption("waiver"); await oe.locator('input[name="amount"]').fill("1.00");
    await oe.locator('input[name="reason"]').fill("regular customer, late start"); await oe.getByRole("button", { name: "Record" }).click(); await page.waitForTimeout(2000);
    ok("M8 the owner waives $1.00 on a booking from its entries, with the reason; it now owes $1.00 less (database)",
       sql(`select count(*) from club_ledger where booking_id = '${bk}' and kind = 'waiver' and amount_cents = 100 and reason = 'regular customer, late start' and recorded_by = '${U.owner}'`) === "1"
       && Number(sql(`select outstanding_cents from booking_money('${bk}')`)) === owed - 100);
    await shot(page, "desktop-money-owner-waiver");
    await ctx.close(); }

  // ---- who may open the workspace at all (URL and club id tampering)
  // "404" = the not-found page and nothing of the club: the app's root loading.tsx streams the shell first, so Next.js
  // answers HTTP 200 with the not-found page (noindex) — the same as every other not-found page in the app.
  const cedarsWords = ["Cedars Sports Club", "Money at the desk", "Owed for completed bookings", "Today's bookings", "Walk-in"];
  for (const [who, p, want] of [["player", "/staff/cedars/overview", 404], ["other", "/staff/cedars/overview", 404], ["other", "/staff/tripoli-tennis/overview", 200],
                                ["admin", "/staff/cedars/overview", 404], ["player", "/staff/cedars/money", 404], ["manager", "/staff/tripoli-tennis/reports", 200]]) {
    const { ctx, page } = await as(who); const st = await go(page, p);
    const body = await page.locator("body").innerText();
    const notFound = /Not found/.test(body) && !cedarsWords.some((w) => body.includes(w));
    ok(`A ${who} → ${p}: ${want === 404 ? "not found, nothing of the club shown" : "opens"}`, want === 404 ? notFound : st === 200 && !notFound, `HTTP ${st}`);
    if (want === 404 && who === "player") await shot(page, "desktop-not-member");
    await ctx.close();
  }
  { const { ctx, page } = await as(null); const st = await go(page, "/staff/cedars/overview");
    ok("A signed out → sent to sign in", page.url().includes("/login"), `${st} ${page.url()}`); await ctx.close(); }
  { const { ctx, page } = await as("admin"); await go(page, "/staff");
    ok("A platform admin at /staff: as in 0.8.0, the first active club's calendar (not a member of its workspace)", /\/staff\/[a-z0-9-]+$/.test(new URL(page.url()).pathname), page.url()); await shot(page, "desktop-staff-admin"); await ctx.close(); }
  { const { ctx, page } = await as("manager"); await go(page, "/staff");
    ok("A manager of two clubs: /staff lists both", (await page.locator("main li").count()) === 2); await ctx.close(); }

  // ---- B1 (review 10 Dec): the real media route with D-A1 'refused'. The route checks the caller (assert_club_editor),
  // then the service role writes with the actor (assert_club_editor_as). An admin who manages ANOTHER club passes the
  // route's check for that club id, so the second check must refuse the Cedars image on its own.
  { const CEDID = sql("select id from clubs where slug = 'cedars'"), TRI = sql("select id from clubs where slug = 'tripoli-tennis'");
    const MID = sql(`insert into club_media (club_id, kind, path, caption, sort, width, height, created_by) values ('${CEDID}', 'gallery', 'clubs/${CEDID}/' || gen_random_uuid() || '.webp', 'before', 99, 800, 600, '${U.owner}') returning id`).split("\n")[0];
    const setting = (v) => sql(`insert into app_settings (key, value) values ('club090.admin_club_changes', '${v}') on conflict (key) do update set value = excluded.value`);
    const caption = () => sql(`select coalesce(caption, '') from club_media where id = '${MID}'`);
    const call = async (who, method, body) => { const { ctx, page } = await as(who); await go(page, "/");
      const r = await page.request.fetch(`${WEB}/api/club-media`, { method, data: body, headers: { "content-type": "application/json" } });
      const st = r.status(); await ctx.close(); return st; };
    setting("refused");
    sql(`insert into club_staff (club_id, profile_id, role) values ('${TRI}', '${U.admin}', 'manager') on conflict do nothing`);
    let st = await call("admin", "PATCH", { action: "caption", clubId: CEDID, mediaId: MID, caption: "admin" });
    ok("B1 refused: admin renames a Cedars caption through the route → 403, unchanged", st === 403 && caption() === "before", `HTTP ${st}, caption ${caption()}`);
    st = await call("admin", "PATCH", { action: "caption", clubId: TRI, mediaId: MID, caption: "admin" });
    ok("B1 refused: admin (manager of Tripoli) captions the Cedars image with Tripoli's id → refused by the database (409), unchanged", st === 409 && caption() === "before", `HTTP ${st}, caption ${caption()}`);
    st = await call("admin", "DELETE", { clubId: TRI, mediaId: MID });
    ok("B1 refused: same admin deletes the Cedars image with Tripoli's id → refused by the database (403/409), image still there", (st === 403 || st === 409) && sql(`select count(*) from club_media where id = '${MID}'`) === "1", `HTTP ${st}`);
    st = await call("admin", "PATCH", { action: "reorder", clubId: TRI, ids: [MID] });
    ok("B1 refused: same admin reorders the Cedars gallery with Tripoli's id → refused by the database (409)", st === 409 && sql(`select sort from club_media where id = '${MID}'`) === "99", `HTTP ${st}`);
    st = await call("manager", "PATCH", { action: "caption", clubId: CEDID, mediaId: MID, caption: "manager" });
    ok("B1 control: the Cedars manager captions it through the same route → 200", st === 200 && caption() === "manager", `HTTP ${st}, caption ${caption()}`);
    setting("allowed");
    st = await call("admin", "PATCH", { action: "caption", clubId: CEDID, mediaId: MID, caption: "admin" });
    ok("B1 allowed (only by a deliberate 'allowed' row; D-A1 decided read-only): the admin captions it → 200, written to the access log", st === 200 && caption() === "admin"
       && sql(`select count(*) from club_access_log where club_id = '${CEDID}' and actor = '${U.admin}' and action = 'admin_access' and reason = 'media' and origin = 'admin'`) !== "0", `HTTP ${st}`);
    sql(`delete from club_staff where club_id = '${TRI}' and profile_id = '${U.admin}'`); sql(`delete from club_media where id = '${MID}'`);
    setting("refused");   // back to D-A1 as decided
  }
  // OD-3 (decided 11 Dec): the club's money CSV is the club's members'; a platform admin (not a member) gets no data
  { const { ctx, page } = await as("admin"); const r = await page.request.get(WEB + `/staff/cedars/reports/csv?from=${DAY(-19)}&to=${DAY(0)}`);
    const body = await r.text();
    ok("C0 platform admin (not a member): the money CSV is refused, no figures", (r.status() === 403 || r.status() === 404) && !/cash|earned/i.test(body), `HTTP ${r.status()}`);
    await ctx.close(); }
  { const { ctx, page } = await as("owner"); const r = await page.request.get(WEB + `/staff/cedars/reports/csv?from=${DAY(-19)}&to=${DAY(0)}`);
    const body = await r.text();
    ok("C1 owner: CSV of 20 days, header + 20 rows, no cell can be a formula", r.status() === 200 && body.trim().split(/\r\n/).length === 21 && !/(^|,)"?[=+\-@]/.test(body.split("\r\n").slice(1).join("\n").replace(/,-?\d/g, ",0")), `HTTP ${r.status()}`);
    await ctx.close(); }
  // WS3: the CSV and the report are one source: the owner's CSV money cells equal club_period_report for the same caller
  { const { ctx, page } = await as("owner"); const r = await page.request.get(WEB + `/staff/cedars/reports/csv?from=${DAY(-6)}&to=${DAY(0)}`);
    const rows = (await r.text()).trim().split(/\r\n/).slice(1).map((l) => l.split(","));
    const db = sql(`set role authenticated; set request.jwt.claim.sub = '${U.owner}'; select string_agg(day || ':' || cash_received_cents || ':' || card_received_cents || ':' || outstanding_cents, ' ' order by day) from club_period_report('c9000000-0000-4000-8000-0000000c0001', '${DAY(-6)}', '${DAY(0)}')`).split("\n").pop();
    const csv = rows.map((c) => `${c[0].replace(/"/g, "")}:${Math.round(Number(c[8]) * 100)}:${Math.round(Number(c[9]) * 100)}:${Math.round(Number(c[11]) * 100)}`).join(" ");
    ok("C2 owner: the CSV's cash, card and still-owed cells equal the money report, day by day (7 days)", r.status() === 200 && csv === db, `${csv} | ${db}`);
    await ctx.close(); }
  { const { ctx, page } = await as("manager"); const r = await page.request.get(WEB + `/staff/cedars/reports/csv?from=${DAY(-100)}&to=${DAY(-94)}`);
    const rows = (await r.text()).trim().split(/\r\n/).slice(1).map((l) => l.split(","));
    ok("C3 manager, 94–100 days back: the usage rows come, every money cell is empty (D-M1, WS3)", r.status() === 200 && rows.length === 7 && rows.every((c) => c.slice(6).every((x) => x === "")), `HTTP ${r.status()} ${rows.length} rows`);
    await ctx.close(); }
  // WS2: a walk-in guest's removal request from the Customers page (a manager); the database decides
  { sql(`set session_replication_role = replica; insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, guest_phone, price_usd, cancel_cutoff_hours)
         select c.id, k.id, ((now() at time zone 'Asia/Beirut')::date - 50 + time '07:00') at time zone 'Asia/Beirut', ((now() at time zone 'Asia/Beirut')::date - 50 + time '08:00') at time zone 'Asia/Beirut',
                'confirmed', 'staff', 'Zz Privacy Guest', '+44 7700 900555', 0, 6 from clubs c join courts k on k.club_id = c.id where c.slug = 'cedars' order by k.sort limit 1`);
    const { ctx, page } = await as("manager", 390, 844); await customerSearch(page, "cedars", "privacy");
    await page.getByRole("button", { name: /Zz Privacy Guest/ }).first().click(); await page.waitForLoadState("networkidle"); await page.waitForTimeout(500);
    ok("P2-C the chosen customer is not in the address", !/privacy|guest|[?&]c=|[?&]q=/i.test(page.url()), page.url());
    await page.getByText("Remove this customer's details").click();
    const f = page.getByRole("form", { name: "Remove this customer's details" });
    // Campaign IV (WS1): nothing ticked → refused; then the booking ticked, a reason chosen, the identity check confirmed.
    // P4 (12 Dec): the identity-check select is required, so the browser stops an empty one; it is chosen first here so
    // that the database's own refusal of "nothing ticked" is what is tested
    await f.getByLabel("How you checked who is asking").selectOption("seen_in_person");
    await f.getByRole("button", { name: "Remove their details" }).click();
    await f.getByRole("alert").waitFor({ timeout: 10000 }).catch(() => {});   // the form's own alert (Next's route announcer is one too)
    const refused = await f.getByRole("alert").innerText().catch(() => "");
    const f2 = page.getByRole("form", { name: "Remove this customer's details" });
    await f2.getByRole("checkbox").first().check(); await f2.getByLabel("How it was asked").selectOption("asked_at_desk");
    await f2.getByLabel("How you checked who is asking").selectOption("seen_in_person");
    await f2.getByLabel("I checked who is asking and these bookings are theirs").check();
    await f2.getByRole("button", { name: "Remove their details" }).click();
    await page.getByRole("status").waitFor({ timeout: 10000 }).catch(() => {});
    const said = await page.getByRole("status").innerText().catch(() => "");
    const ref = (said.match(/RR-\d{8}-[0-9a-f]+/) ?? [""])[0];
    ok("G-UI a manager removes a walk-in guest's details from Customers: nothing ticked is refused; the ticked booking, a listed reason and the identity check remove the name and phone; the request is recorded by reference, without them",
      refused.length > 0 && /^Removed: the name and phone are gone from 1 booking/.test(said) && sql("select count(*) from bookings where guest_name = 'Zz Privacy Guest'") === "0"
      && ref !== "" && sql(`select count(*) from customer_removal_requests where reference = '${ref}' and cardinality(booking_ids) = 1 and reason_code = 'asked_at_desk' and identity_check = 'seen_in_person' and to_jsonb(customer_removal_requests)::text !~* 'privacy guest|7700'`) === "1", `${refused} | ${said}`);
    await shot(page, "phone-customer-removed"); await ctx.close(); }
  { const { ctx, page } = await as("reception", 390, 844); await customerSearch(page, "cedars", "walk");
    const link = page.getByRole("button").filter({ hasText: /walk/i }).first();
    if (await link.count()) { await link.click(); await page.waitForLoadState("networkidle"); }
    ok("G-UI2 a receptionist is not offered the removal", (await page.getByText("Remove this customer's details").count()) === 0);
    await ctx.close(); }
  // ---- review of #441 (final): a customer search is NEVER stored. It lives in the page's memory only; every request
  // re-checks the member's current role. So: nothing in the address, cookies, storage or history; nothing revived by a
  // restored role, another account, another club, a sign-out or a failed request.
  { const CED = "(select id from clubs where slug = 'cedars')", TRI = "(select id from clubs where slug = 'tripoli-tennis')";
    const shownSearch = async (page) => (await page.getByRole("search").getByRole("button", { name: "Clear" }).count()) === 1
      || (await page.getByRole("search").locator('input[name="q"]').inputValue().catch(() => "")) !== "";
    const { ctx, page } = await as("manager", 1440, 900);
    await customerSearch(page, "cedars", "walk");
    const during = await storedAnywhere(ctx, page, "walk");
    ok("P2-B0 while a search's results are on screen, the term is nowhere in the address, cookies, storage, IndexedDB or history",
       (await shownSearch(page)) && during.length === 0, during.join(", "));
    // B1: the role revoked, then restored: nothing comes back
    sql(`create table zz_saved_staff as select * from club_staff where profile_id = '${U.manager}' and club_id = ${CED}; delete from club_staff where profile_id = '${U.manager}' and club_id = ${CED}`);
    await page.getByRole("search").getByRole("button", { name: "Search" }).click();
    await page.getByText(/no longer have access/).waitFor({ timeout: 10000 }).catch(() => {});
    const goneShown = (await page.getByText(/no longer have access/).count()) === 1 && (await page.getByRole("region", { name: "Customers table" }).count()) === 0;
    sql(`insert into club_staff select * from zz_saved_staff; drop table zz_saved_staff`);
    const stillGone = (await page.getByText(/no longer have access/).count()) === 1;
    await go(page, "/staff/cedars/customers");
    ok("P2-B1 the role removed: the next request is refused and everything shown goes; restored: nothing revives (the page and a reload start empty, nothing stored)",
       goneShown && stillGone && !(await shownSearch(page)) && (await storedAnywhere(ctx, page, "walk")).length === 0, `${goneShown} ${stillGone}`);
    // B2: another account in the same browser
    await customerSearch(page, "cedars", "walk");
    await ctx.clearCookies(); await ctx.addCookies(await cookiesFor(U.reception));
    await go(page, "/staff/cedars/customers");
    ok("P2-B2 another account signed in in the same browser sees no search of the previous person, and none is stored",
       !(await shownSearch(page)) && (await storedAnywhere(ctx, page, "walk")).length === 0);
    // B3: sign-out (the browser posts the form, as the app's Sign out button does), then signing in again
    await ctx.clearCookies(); await ctx.addCookies(await cookiesFor(U.manager));
    await customerSearch(page, "cedars", "walk");
    await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/staff"), { timeout: 15000 }).catch(() => {}),
      page.evaluate(() => { const f = document.createElement("form"); f.method = "POST"; f.action = "/auth/signout"; document.body.appendChild(f); f.submit(); })]);
    await page.waitForLoadState("networkidle");
    const afterOut = await storedAnywhere(ctx, page, "walk");
    await ctx.addCookies(await cookiesFor(U.manager)); await go(page, "/staff/cedars/customers");
    ok("P2-B3 after sign-out nothing of the search is left anywhere, and signing in again starts empty",
       afterOut.length === 0 && !(await shownSearch(page)), afterOut.join(", "));
    // B4: two club workspaces of the same person
    const added = sql(`insert into club_staff (club_id, profile_id, role) values (${TRI}, '${U.manager}', 'receptionist') on conflict do nothing returning 1`) === "1";
    await customerSearch(page, "cedars", "walk");
    await go(page, "/staff/tripoli-tennis/customers");
    const otherClub = !(await shownSearch(page)) && (await page.getByText(/Customers/).count()) > 0;
    await go(page, "/staff/cedars/customers");
    ok("P2-B4 a member of two clubs: a search in one club's workspace is not in the other's, nor back in the first after moving away",
       otherClub && !(await shownSearch(page)) && (await storedAnywhere(ctx, page, "walk")).length === 0);
    if (added) sql(`delete from club_staff where club_id = ${TRI} and profile_id = '${U.manager}'`);   // only what this check added
    // B5: failed network requests
    await customerSearch(page, "cedars", "walk");
    await ctx.setOffline(true);
    const f = page.getByRole("search"); await f.locator('input[name="q"]').fill("zz offline"); await f.getByRole("button", { name: "Search" }).click();
    await page.getByText(/Couldn.t search/).waitFor({ timeout: 15000 }).catch(() => {});
    const failedShown = (await page.getByText(/Couldn.t search/).count()) === 1 && (await page.getByRole("search").getByRole("button", { name: "Clear" }).count()) === 0;
    await page.evaluate(() => { const fm = document.createElement("form"); fm.method = "POST"; fm.action = "/auth/signout"; document.body.appendChild(fm); fm.submit(); }).catch(() => {});
    await page.waitForTimeout(1500);
    await ctx.setOffline(false);
    await go(page, "/staff/cedars/customers");
    ok("P2-B5 offline: a failed search says so and clears the earlier results; a sign-out that cannot reach the server leaves this browser signed in (as documented), but no search is left or comes back",
       failedShown && !(await shownSearch(page)) && (await storedAnywhere(ctx, page, "walk")).length === 0 && (await storedAnywhere(ctx, page, "zz offline")).length === 0, `${failedShown}`);
    // B6: sign-out AFTER the role was removed (the refused page is still open), then the role restored and signing in again
    await customerSearch(page, "cedars", "walk");
    sql(`create table zz_saved_staff as select * from club_staff where profile_id = '${U.manager}' and club_id = ${CED}; delete from club_staff where profile_id = '${U.manager}' and club_id = ${CED}`);
    await page.getByRole("search").getByRole("button", { name: "Search" }).click();
    await page.getByText(/no longer have access/).waitFor({ timeout: 10000 }).catch(() => {});
    const refusedFirst = (await page.getByText(/no longer have access/).count()) === 1;
    await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/staff"), { timeout: 15000 }).catch(() => {}),
      page.evaluate(() => { const fm = document.createElement("form"); fm.method = "POST"; fm.action = "/auth/signout"; document.body.appendChild(fm); fm.submit(); })]);
    await page.waitForLoadState("networkidle");
    const outAfterRemoval = !new URL(page.url()).pathname.startsWith("/staff") && (await storedAnywhere(ctx, page, "walk")).length === 0;
    sql(`insert into club_staff select * from zz_saved_staff; drop table zz_saved_staff`);
    await ctx.addCookies(await cookiesFor(U.manager)); await go(page, "/staff/cedars/customers");
    ok("P2-B6 signing out after the role was removed leaves nothing; with the role restored and signed in again the page starts empty",
       refusedFirst && outAfterRemoval && !(await shownSearch(page)) && (await storedAnywhere(ctx, page, "walk")).length === 0, `${refusedFirst} ${outAfterRemoval}`);
    await ctx.close(); }

  // ---- review of #441 at 84c9c0d6: an OPEN page — answers out of order, access changing during a request or with
  // no click, another account in the same browser, back/forward. (useAccessGuard; the unit tests G1–G9, H1–H6.)
  { const CED = "(select id from clubs where slug = 'cedars')";
    const walkIns = async (page) => page.getByRole("region", { name: "Customers table" }).getByText("Walk-in").count();
    const nudge = async (page) => { await page.evaluate(() => window.dispatchEvent(new Event("focus"))); await page.waitForTimeout(1500); };
    const save = () => sql(`create table zz_saved_staff as select * from club_staff where profile_id = '${U.manager}' and club_id = ${CED}; delete from club_staff where profile_id = '${U.manager}' and club_id = ${CED}`);
    const restore = () => sql(`insert into club_staff select * from zz_saved_staff; drop table zz_saved_staff`);
    // R1 two customers opened in quick succession; the first one's answer is held back and arrives last (a search is
    // not offered twice at once: its button waits for the answer; opening a customer is not held)
    { const { ctx, page } = await as("manager", 1440, 900);
      await customerSearch(page, "cedars", "walk");
      const btns = page.getByRole("region", { name: "Customers table" }).getByRole("button");
      const [a, b] = [await btns.nth(0).innerText(), await btns.nth(1).innerText()];
      let held = false;
      await page.route(`${WEB}/staff/cedars/customers*`, async (route) => {
        const r = route.request();
        if (!held && r.method() === "POST" && (r.postData() ?? "").toLowerCase().includes(a.toLowerCase())) { held = true; await new Promise((res) => setTimeout(res, 3000)); }
        await route.continue();
      });
      await btns.nth(0).click(); await page.waitForTimeout(150); await btns.nth(1).click();
      await page.waitForTimeout(4500); await page.waitForLoadState("networkidle");
      const h2 = page.locator("h2"), shownA = await h2.filter({ hasText: a }).count(), shownB = await h2.filter({ hasText: b }).count();
      ok("P2-R1 two customers opened quickly, the first answer arriving last: the page shows the second customer, not the first",
         held && a !== b && shownB === 1 && shownA === 0, `held ${held}, opened [${a}] then [${b}], shown a=${shownA} b=${shownB}`);
      await ctx.close(); }
    // R2 the role is removed while an answer is on its way (obtained before the removal): shown, then wiped with no click
    { const { ctx, page } = await as("manager", 1440, 900);
      await page.route(`${WEB}/staff/cedars/customers*`, async (route) => {
        const r = route.request();
        if (r.method() === "POST" && (r.postData() ?? "").includes('"walk"')) { const resp = await route.fetch(); save(); await route.fulfill({ response: resp }); return; }
        await route.continue();
      });
      await go(page, "/staff/cedars/customers");
      const f = page.getByRole("search"); await f.locator('input[name="q"]').fill("walk"); await f.getByRole("button", { name: "Search" }).click();
      await page.waitForTimeout(1500);
      await nudge(page);
      const wiped = (await page.getByText(/no longer have access/).count()) === 1 && (await page.getByRole("region", { name: "Customers table" }).count()) === 0;
      restore();
      ok("P2-R2 the role removed while a search was on its way: the page re-checks by itself (returning to the tab) and wipes what the late answer showed",
         wiped && (await storedAnywhere(ctx, page, "walk")).length === 0, `${wiped}`);
      await ctx.close(); }
    // R3 back/forward: a search, then another page, the role removed, then Back
    { const { ctx, page } = await as("manager", 1440, 900);
      await customerSearch(page, "cedars", "walk");
      const before = await walkIns(page);
      await page.getByRole("link", { name: "Overview" }).first().click(); await page.waitForURL(/\/staff\/cedars\/overview/, { timeout: 15000 }).catch(() => {});
      save();
      await page.goBack({ waitUntil: "networkidle" }).catch(() => {}); await page.waitForTimeout(2000);
      const back = { walk: await walkIns(page), names: await page.getByRole("region", { name: "Customers table" }).count() };
      restore();
      await page.goForward({ waitUntil: "networkidle" }).catch(() => {}); await page.goBack({ waitUntil: "networkidle" }).catch(() => {}); await page.waitForTimeout(1500);
      ok("P2-R3 Back after the role was removed shows no customer and no search (the restored page re-checks); with the role back, Back/Forward bring no search back",
         before > 0 && back.walk === 0 && back.names === 0 && !(await page.getByRole("search").getByRole("button", { name: "Clear" }).count()) && (await storedAnywhere(ctx, page, "walk")).length === 0,
         `before ${before}, back ${JSON.stringify(back)}`);
      await ctx.close(); }
    // R4 another account signs in in the same browser while the page is open (no reload)
    { const { ctx, page } = await as("manager", 1440, 900);
      await customerSearch(page, "cedars", "walk");
      const before = await walkIns(page);
      await ctx.clearCookies(); await ctx.addCookies(await cookiesFor(U.reception));
      await nudge(page);
      ok("P2-R4 another account signed in while the page is open: the previous account's results are wiped and the page says so",
         before > 0 && (await walkIns(page)) === 0 && (await page.getByText(/opened by another account/).count()) === 1, `before ${before}`);
      await ctx.close(); }
    // R5 a manager demoted to reception while a walk-in customer is open (the removal control is a manager's)
    { const { ctx, page } = await as("manager", 1440, 900);
      await customerSearch(page, "cedars", "walk");
      const first = page.getByRole("region", { name: "Customers table" }).getByRole("button").filter({ hasText: /walk/i }).first();
      if (await first.count()) { await first.click(); await page.waitForLoadState("networkidle"); }
      await page.getByText("Remove this customer's details").waitFor({ timeout: 10000 }).catch(() => {});
      const had = await page.getByText("Remove this customer's details").count();
      if (!had) { await shot(page, "r5-debug"); console.log(`debug R5: buttons ${await first.count()}, url ${page.url()}`); }
      sql(`update club_staff set role = 'receptionist' where profile_id = '${U.manager}' and club_id = ${CED}`);
      await nudge(page); await page.waitForLoadState("networkidle"); await page.waitForTimeout(1500);
      const now = { control: await page.getByText("Remove this customer's details").count(), clear: await page.getByRole("search").getByRole("button", { name: "Clear" }).count() };
      sql(`update club_staff set role = 'manager' where profile_id = '${U.manager}' and club_id = ${CED}`);
      ok("P2-R5 demoted while a customer is open: the manager's removal control and the results go by themselves (the page renders again for the new role)",
         had === 1 && now.control === 0 && now.clear === 0, `had ${had}, now ${JSON.stringify(now)}`);
      await ctx.close(); }
  }

  // ---- Paul's P2 (12 Dec): an old address carrying a search or a customer opens the clean page; and no address the
  // browser asked the website for, in this whole run, carried a name, phone, search or customer
  { legacyVisit = true;
    const { ctx, page } = await as("manager", 1440, 900);
    await go(page, "/staff/cedars/customers?q=privacy&c=guest:zz"); const u1 = page.url();
    await go(page, "/staff/cedars/bookings?q=findme&all=1&date=" + DAY(0)); const u2 = page.url();
    ok("P2-L an old link with a search or a customer opens the same page without it", !/[?&](q|c)=/.test(u1) && !/[?&]q=|findme/.test(u2) && u2.includes("date="), `${u1} | ${u2}`);
    await ctx.close(); legacyVisit = false; }
  // (Next's own image addresses carry "q=75", the image quality: that parameter is removed before the check)
  // review of #441 (final): P2-URL failed intermittently. Its pattern matched "444", "7700" and "walk" ANYWHERE in an
  // address. Measured on this run's 4,274 addresses with the old pattern, by re-drawing the random parts 2,000 times:
  // the ids of records created during the run (a booking's id in ?b=…, random hex) make it fail in 5.0% of runs, Next's
  // router tokens (?_rsc=…, 16 random characters) in 0.8% — no customer data involved either way. Now: router tokens,
  // Next's own files and record ids (UUIDs; a customer key keeps its "player:"/"guest:" prefix, which is still caught)
  // are removed first, and every pattern is a search or customer value this run actually typed (the phone fragments as
  // typed or URL-encoded). All addresses are kept in SHOTS/requested-addresses.txt for audit.
  { const bare = (u) => u.replace(/[?&]_rsc=[^&#]*/g, "").replace(/\/_next\/[^#]*/, "/_next/")
                         .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>");
    const TYPED = /[?&](q|c|key|search)=|findme|pager|privacy(%20|\+| )guest|zz(%20|\+| )|[=/]walk\b|71(%20|\+| )?444|444(%20|\+| )?9|7700(%20|\+| )?900|player(%3A|:)|guest(%3A|:)/i;
    fs.writeFileSync(path.join(SHOTS, "requested-addresses.txt"), seenUrls.join("\n"));
    const looseHits = seenUrls.filter((u) => /444|7700/.test(u) && !TYPED.test(bare(u)));
    if (looseHits.length) console.log(`note P2-URL: ${looseHits.length} address(es) contain 444 or 7700 only inside Next's tokens or files or record ids, e.g. ${looseHits[0].slice(0, 120)}`);
    const bad = seenUrls.filter((u) => TYPED.test(bare(u)));
    ok("P2-URL no address requested from the website in this run carries a customer's name, phone, search or customer key", seenUrls.length > 100 && bad.length === 0,
       `${seenUrls.length} addresses; ${bad.slice(0, 3).join(" ; ")}`); }
} finally { await browser.close(); }
console.log(`\n${n} checks, ${fails} failed\nshots: ${SHOTS}`);
console.log(fails ? "CLUB PORTAL JOURNEYS: FAIL" : "CLUB PORTAL JOURNEYS: PASS");
process.exit(fails ? 1 : 0);
