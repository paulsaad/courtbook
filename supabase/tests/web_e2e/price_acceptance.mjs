// 0130 price acceptance (P0, 7 Dec), driven in Chrome through the real website and database API (see run.sh). The
// defect it closes: a player shown one price could be booked at another and be told only afterwards.
//   Q1  the club page shows the authoritative quote ($20 at the desk club)
//   Q2  the price rule changes while the sheet is open; Reserve books NOTHING and shows the new price with a notice
//   Q3  the player taps Accept: booked at exactly the new price (the database's booking says so); one booking
//   Q4  the Courts page sheet does the same (club in simulated mode: price + fee, paid in the app → payment page)
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { jwt, API_URL, API_DB } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL;
const PLAYER = process.env.E2E_PRICE_PLAYER ?? "e2e00000-0000-4000-8000-000000000007";   // 18+, name and phone set (fixtures)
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
const CLUB = q("select id from clubs where slug = 'batroun'");
const TZ = q("select timezone from clubs where slug = 'batroun'");
// six days ahead in the club's zone; E2E_PRICE_DAY=YYYY-MM-DD (local qualification only, price_qualify.sh) names the date
const day = process.env.E2E_PRICE_DAY ?? new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + 6 * 86400e3));
if (!/^\d{4}-\d\d-\d\d$/.test(day)) throw new Error(`E2E_PRICE_DAY must be YYYY-MM-DD, got ${day}`);
const setPrice = (usd) => q(`update price_rules set price_usd = ${usd} where club_id = '${CLUB}' and court_id is null and start_time = '08:00'`);
const original = q(`select price_usd from price_rules where club_id = '${CLUB}' and court_id is null and start_time = '08:00'`);
const originalMode = q(`select payment_mode from clubs where id = '${CLUB}'`);
const settled = { waitUntil: "networkidle" };
const mine = (extra = "") => q(`select count(*) from bookings where player_id = '${PLAYER}' and status in ('pending', 'confirmed') ${extra}`);

async function chooseFree(p, label) {
  const cell = p.getByRole("button", { name: label });
  for (let i = 0; i < 4; i++) {
    await cell.click();
    if (await p.getByRole("dialog", { name: "Book this time" }).waitFor({ timeout: 3000 }).then(() => true, () => false)) return p.getByRole("dialog", { name: "Book this time" });
  }
  throw new Error(`the booking sheet for ${label} did not open`);
}

let current = null;
const made = [];   // bookings this run creates (Q3, Q4): cancelled at the end, so the run can repeat on one database
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
try {
  setPrice(20);
  q(`update clubs set payment_mode = 'at_desk' where id = '${CLUB}'`);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addCookies(await sessionCookies(PLAYER));
  const page = await ctx.newPage(); current = page; page.setDefaultTimeout(15000);
  await page.goto(`${WEB}/club/batroun?date=${day}`, settled);
  const labels = await page.getByRole("button", { name: /, free$/ }).evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  // 13 Dec (WS3): the journey tests the club-wide price it has just set, so it picks a time that no COURT-SPECIFIC rule
  // covers on that date. courtbook_test (run.sh N.36) leaves one behind on purpose: Padel 1, Saturdays 10:00-12:00, $25;
  // six days ahead of a Sunday the journey used to pick it and the sheet rightly showed $25 (CI #455, #441, #454 on
  // 13 Dec). The choice reads the rules table, not the quote function under test; Q0 then requires the database's own
  // quote to be the $20 just set, so a rule the selection does not know about, or a wrong quote, fails loudly instead of
  // being skipped. Saturdays are still tested (another court or time); every expectation is unchanged.
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay();                    // 0 = Sunday; price_rules: bit 0 = Monday
  const bit = 1 << ((dow + 6) % 7);
  const courtRuled = (s) => q(`select exists (select 1 from price_rules r join courts k on k.id = r.court_id
      where k.club_id = '${CLUB}' and k.name = '${s.court.replace(/'/g, "''")}' and (r.weekday_mask & ${bit}) <> 0
        and r.start_time < time '${s.t}' + interval '1 hour' and r.end_time > time '${s.t}')`) === "t";
  const pick = labels.map((l) => { const m = /^(.+), (\d\d:\d\d), free$/.exec(l); return { court: m[1], t: m[2], l }; }).find((s) => s.t >= "10:00" && s.t <= "13:00" && !courtRuled(s));
  if (!pick) throw new Error("no free morning time that day");
  console.log(`     ${pick.court} at ${pick.t} on ${day}`);
  const quoted = q(`select quote_price((select id from courts where club_id = '${CLUB}' and name = '${pick.court.replace(/'/g, "''")}'), ('${day} ${pick.t}'::timestamp at time zone '${TZ}'), ('${day} ${pick.t}'::timestamp at time zone '${TZ}') + interval '1 hour')`);
  check(quoted === "20.00", "Q0 the database quotes that court and time at the club-wide $20.00 just set (no court rule covers it)", `quote_price ${quoted}`);
  const before = mine();

  // ---- Q1
  const sheet = await chooseFree(page, pick.l);
  await sheet.getByText("$20.00").first().waitFor({ timeout: 10000 });
  check(true, "Q1 the sheet shows the quote: $20.00, pay at the club");

  // ---- Q2 the club's price changes while the player looks at $20
  setPrice(25);
  await sheet.getByRole("button", { name: "Reserve: you pay at the club" }).click();
  const notice = sheet.getByRole("alert").filter({ hasText: "The price changed" });
  const shown = await notice.waitFor({ timeout: 10000 }).then(() => true, () => false);
  check(shown && (await notice.innerText()).includes("$25.00 (it was $20.00). Nothing was booked."), "Q2a Reserve books nothing and says the price changed to $25.00 (was $20.00)",
    shown ? await notice.innerText() : "no notice");
  check(new URL(page.url()).pathname === "/club/batroun", "Q2b the player stays on the club page with the time selected", page.url());
  check(mine() === before, "Q2c the database has no new booking for this player", `${before} → ${mine()}`);
  check(await sheet.getByText("$25.00").count() > 0, "Q2d the sheet now shows $25.00");

  // ---- Q3 accept
  await sheet.getByRole("button", { name: "Accept the new price and reserve" }).click();
  await page.waitForURL((u) => /^\/bookings\/[0-9a-f-]{36}$/.test(u.pathname), { timeout: 15000 }).catch(() => {});
  const id = /^\/bookings\/([0-9a-f-]{36})$/.exec(new URL(page.url()).pathname)?.[1];
  check(!!id, "Q3a accepting opens the new booking's page", page.url());
  if (id) made.push(id);
  const row = id ? q(`select b.status || ' ' || b.price_usd || ' ' || b.fee_usd || ' ' || k.name || ' ' || to_char(b.start_at at time zone '${TZ}', 'HH24:MI') from bookings b join courts k on k.id = b.court_id where b.id = '${id}' and b.player_id = '${PLAYER}'`) : "";
  check(row === `confirmed 25.00 0.00 ${pick.court} ${pick.t}`, "Q3b the database booked it at the accepted $25.00 (no fee), that court and time", row);
  check(+mine() === +before + 1, "Q3c exactly one new booking");

  // ---- Q4 the Courts page sheet, club taking payment in the app (simulated): $20 + $1 shown, $30 + $1 at Reserve
  setPrice(20);
  q(`update clubs set payment_mode = 'simulated' where id = '${CLUB}'`);
  await page.goto(`${WEB}/courts?date=${day}`, settled);
  const slot = page.getByRole("button", { name: /^\d\d:\d\d$/ }).first();   // the club card's first free time that day
  const when = await slot.innerText();
  let open = false;
  for (let i = 0; i < 4 && !open; i++) { await slot.click(); open = await page.getByRole("dialog").first().waitFor({ timeout: 3000 }).then(() => true, () => false); }
  if (!open) throw new Error(`the Courts sheet for ${when} did not open`);
  console.log(`     Courts page: ${when}`);
  const cs = page.getByRole("dialog").first();
  const reserveBtn = cs.getByRole("button", { name: /^Reserve and pay \$/ });
  await reserveBtn.waitFor({ timeout: 10000 });
  const offered = await reserveBtn.innerText();
  const m = /\$(\d+\.\d\d)/.exec(offered); const was = m ? +m[1] : NaN;
  setPrice(30);
  await reserveBtn.click();
  const n2 = cs.getByRole("alert").filter({ hasText: "The price changed" });
  const s2 = await n2.waitFor({ timeout: 10000 }).then(() => true, () => false);
  check(s2 && (await n2.innerText()).includes(`(it was $${was.toFixed(2)}). Nothing was booked.`), `Q4a the Courts sheet: nothing booked, the change from $${was.toFixed(2)} is shown`, s2 ? await n2.innerText() : `no notice (button said "${offered}")`);
  check(+mine() === +before + 1, "Q4b still only the one booking from Q3");
  await cs.getByRole("button", { name: "Accept the new price and reserve" }).click();
  await page.waitForURL((u) => /^\/pay\/[0-9a-f-]{36}$/.test(u.pathname), { timeout: 15000 }).catch(() => {});
  const hid = /^\/pay\/([0-9a-f-]{36})$/.exec(new URL(page.url()).pathname)?.[1];
  if (hid) made.push(hid);
  const hrow = hid ? q(`select b.status || ' ' || b.price_usd || ' ' || b.fee_usd || ' ' || p.total_usd from bookings b join payments p on p.booking_id = b.id where b.id = '${hid}'`) : "";
  const fee = q(`select service_fee_usd from clubs where id = '${CLUB}'`);
  const court = (+q(`select price_usd from bookings where id = '${hid ?? "00000000-0000-0000-0000-000000000000"}'`)).toFixed(2);
  check(!!hid && hrow === `pending ${court} ${fee} ${(+court + +fee).toFixed(2)}` && +court > 0 && (+court + +fee) > was,
    "Q4c accepting holds it at the new price and goes to payment; the payment is the accepted total", `${page.url()} ${hrow}`);
  await ctx.close();
} catch (e) {
  bad("journey stopped", String(e?.message ?? e).split("\n").slice(0, 4).join(" "));
  const shot = process.env.E2E_SHOT ?? "/tmp/courtbook-api/e2e-price-failure.png";
  try {
    await current?.screenshot({ path: shot });
    const shown = await current?.locator("[role=dialog], [role=status], [role=alert]").allInnerTexts();
    console.log(`     screenshot: ${shot}; url ${current?.url()}; shown: ${(shown ?? []).join(" | ").replace(/\s+/g, " ").slice(0, 300)}`);
  } catch { /* the page is gone */ }
} finally {
  try { setPrice(original); q(`update clubs set payment_mode = '${originalMode}' where id = '${CLUB}'`); } catch { /* the database is torn down by run.sh */ }
  // WS3 (13 Dec): the player's own bookings from this run are cancelled through the player's cancel_booking, after every
  // check: on one database the journey otherwise stops at the club's limit of upcoming bookings (10) after ten runs
  for (const b of made) {
    try { q(`select set_config('request.jwt.claim.sub', '${PLAYER}', true), cancel_booking('${b}', false)`); } catch { /* already gone */ }
  }
  await browser.close();
}
console.log(`summary: ${oks} ok, ${fails} FAIL`);
process.exit(fails ? 1 : 0);
