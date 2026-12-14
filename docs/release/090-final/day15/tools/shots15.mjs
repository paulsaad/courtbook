// WS25 (15 Dec): screenshot package of the ACTUAL integrated website (prep/090-final-6) against the scratch API
// database (e2e fixtures + populated workflows below). LOCAL ONLY; synthetic data; no real club, person or logo.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const ROOT = process.env.REPO ?? "/home/claude/fin6";
const { jwt, API_URL, API_DB } = await import(`${ROOT}/supabase/tests/api/lib.mjs`);
const req = createRequire(`${ROOT}/package.json`);
const { createServerClient } = req("@supabase/ssr");
const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL, psql = (process.env.PSQL ?? "psql").split(" ");
const run = (s) => spawnSync(psql[0], [...psql.slice(1), "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-d", API_DB, "-c", s], { encoding: "utf8" });
const q = (s) => { const r = run(s); if (r.status) throw new Error(r.stderr); return r.stdout.trim().split("\n").pop(); };
const qq = (s) => { try { return q(s); } catch (e) { console.log("note:", String(e).slice(0, 200)); return null; } };
const as = (sub, s) => q(`select set_config('request.jwt.claim.sub', '${sub}', false), set_config('role', 'authenticated', false); ${s}`);
const asq = (sub, s) => { try { return as(sub, s); } catch (e) { console.log("note:", String(e).slice(0, 200)); return null; } };
spawnSync(psql[0], [...psql.slice(1), "-X", "-q", "-d", API_DB, "-f", `${ROOT}/supabase/tests/fixtures/legacy_shims.sql`], { encoding: "utf8" });
const P = "e2e00000-0000-4000-8000-000000000002", D = "e2e00000-0000-4000-8000-000000000001";
qq(`select set_config('request.jwt.claim.sub', '${P}', false), confirm_age(true, 'web')`);
const CLUB = q("select id from clubs where slug = 'batroun'");
const TZ = q(`select timezone from clubs where id = '${CLUB}'`);
const courts = q(`select string_agg(id::text, ' ' order by sort) from courts where club_id = '${CLUB}' and active`).split(" ");
const today = q(`select (now() at time zone '${TZ}')::date::text`);
const at = (d, hm) => `('${d} ${hm}'::timestamp at time zone '${TZ}')`;
const D3 = q(`select ((now() at time zone '${TZ}')::date + 3)::text`);
// a clean scratch scene: the desk member is the owner; earlier journeys' bookings and blocks on the first two courts,
// today and day +3, are removed (scratch API database only)
qq(`update club_staff set role = 'owner' where profile_id = '${D}' and club_id = '${CLUB}'`);
qq(`set session_replication_role = replica; delete from blocks where court_id in ('${courts[0]}', '${courts[1] ?? courts[0]}') and (start_at at time zone '${TZ}')::date in ('${today}', '${D3}')`);
qq(`update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club' where court_id in ('${courts[0]}', '${courts[1] ?? courts[0]}') and status in ('confirmed', 'pending') and (start_at at time zone '${TZ}')::date in ('${today}', '${D3}') and not (player_id = '${P}' and (start_at at time zone '${TZ}')::date = '${D3}' and court_id = '${courts[0]}')`);
// a player booking 3 days ahead (18:00–19:30) on court 1, made through the database's own booking path
let BK = qq(`select id from bookings where player_id = '${P}' and court_id = '${courts[0]}' and status = 'confirmed' and start_at = ${at(D3, "18:00")} limit 1`);
if (!BK) BK = qq(`select set_config('request.jwt.claim.sub', '${P}', false); select (t_book_at_desk('${courts[0]}', ${at(D3, "18:00")}, ${at(D3, "19:30")}, gen_random_uuid())).booking_id`);
// today: two desk bookings, a closure (block) and a payment, so the calendar, reception and money pages are populated
const hourNow = Number(q(`select extract(hour from now() at time zone '${TZ}')::int`));
const h = (n) => `${String(Math.min(21, Math.max(8, n))).padStart(2, "0")}:00`;
const W1 = asq(D, `select staff_book('${CLUB}', '${courts[0]}', ${at(today, h(hourNow + 1))}, ${at(today, h(hourNow + 3))}, 'Rana Khoury', '+96170111222')`);
const W2 = asq(D, `select staff_book('${CLUB}', '${courts[1] ?? courts[0]}', ${at(today, h(hourNow + 2))}, ${at(today, h(hourNow + 3))}, 'Samir Aoun', null)`);
asq(D, `select staff_block('${CLUB}', '${courts[1] ?? courts[0]}', ${at(today, h(hourNow + 4))}, ${at(today, h(hourNow + 6))}, 'Maintenance')`);
asq(D, `select staff_block('${CLUB}', '${courts[1] ?? courts[0]}', ${at(D3, "19:00")}, ${at(D3, "21:00")}, 'Event')`);
if (W1) {
  asq(D, `select add_booking_note('${W1}', 'Asked for the lights on; bringing 2 guests.', gen_random_uuid())`);
  asq(D, `select open_cash_session('${CLUB}', 2000)`);
  const owe = qq(`select outstanding_cents from booking_money('${W1}')`), v = q(`select count(*) from club_ledger where booking_id = '${W1}'`);
  if (owe) asq(D, `select entry_id from record_reception_payment('${W1}', 1500, 'cash', gen_random_uuid(), ${owe}, ${v})`);
}
// a proposal from the desk for the player's booking (court 2, 20:00–21:30)
if (BK) {
  qq(`update booking_proposals set status = 'withdrawn' where booking_id = '${BK}' and status = 'open'`);
  const price = asq(D, `select (quote_move('${BK}', '${courts[1] ?? courts[0]}', ${at(D3, "20:00")}, ${at(D3, "21:30")})->>'new')`);
  const seen = q(`select quote_literal(court_id) || ', ' || quote_literal(start_at) || ', ' || quote_literal(end_at) from bookings where id = '${BK}'`);
  if (price) asq(D, `select propose_reschedule('${BK}', '${courts[1] ?? courts[0]}', ${at(D3, "20:00")}, ${at(D3, "21:30")}, ${price}, ${seen}, null, gen_random_uuid())`);
}
async function cookies(sub) {
  const token = jwt({ sub, role: "authenticated", email: `${sub}@e2e.test`, amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: crypto.randomUUID() });
  const jar = []; const sb = createServerClient(API_URL, jwt({ role: "anon" }), { cookies: { getAll: () => jar, setAll: (cs) => { for (const c of cs) { const i = jar.findIndex((x) => x.name === c.name); if (i >= 0) jar.splice(i, 1); if (c.value) jar.push({ name: c.name, value: c.value }); } } } });
  await sb.auth.setSession({ access_token: token, refresh_token: "x" }); return jar.map((c) => ({ name: c.name, value: c.value, url: WEB }));
}
const O = process.env.SHOTS_OUT ?? "/home/claude/evidence/day15/png"; mkdirSync(O, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
async function shot(name, who, path, w, h, dsf, mobile, act, text = 1) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dsf, isMobile: mobile, hasTouch: mobile });
  if (text !== 1) await ctx.addInitScript((t) => document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = `${t * 100}%`; }), text);
  if (who) await ctx.addCookies(await cookies(who));
  const p = await ctx.newPage(); p.on("dialog", (d) => d.dismiss());
  try {
    await p.goto(`${WEB}${path}`, { waitUntil: "networkidle" }); await p.waitForTimeout(500);
    if (act) await act(p);
    const over = await p.evaluate(() => { const d = document.documentElement; const dlg = [...document.querySelectorAll('[role="dialog"]')].map((e) => e.scrollWidth - e.clientWidth); return { page: d.scrollWidth - innerWidth, dialog: Math.max(0, ...dlg) }; });
    if (over.page > 1 || over.dialog > 1) console.log(`OVERFLOW ${name}: page +${over.page}px, dialog +${over.dialog}px`);
    await p.screenshot({ path: `${O}/${name}.png`, fullPage: false });
    console.log(`shot ${name}`);
  } catch (e) { console.log(`shot ${name} failed: ${String(e).slice(0, 200)}`); }
  await ctx.close();
}
const openSheet = async (p) => { await p.getByRole("button", { name: /Rana Khoury/ }).first().click({ timeout: 8000 }); await p.waitForTimeout(1200);
  console.log("SHEET", await p.evaluate(() => { const d = document.querySelector("[role=dialog]"); if (!d) return "none"; const r = d.getBoundingClientRect();
    const wide = [...d.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 4).map((e) => `${e.tagName}.${String(e.className).slice(0, 50)} ${Math.round(e.getBoundingClientRect().right)}`);
    return `inner ${innerWidth} dialog ${Math.round(r.left)}..${Math.round(r.right)} | ${wide.join(" ; ")}`; })); };
const shorten = async (p) => { await openSheet(p); await p.getByRole("button", { name: "Shorten" }).click(); await p.waitForTimeout(400); await p.getByRole("radio").first().click(); await p.waitForTimeout(1200); };
const scrollTo = (re) => async (p) => { await p.getByText(re).first().scrollIntoViewIfNeeded({ timeout: 8000 }); await p.waitForTimeout(400); };
const pickSlot = async (p) => { await p.getByRole("button", { name: /, 1\d:\d\d, free$/ }).first().click({ timeout: 8000 }); await p.waitForTimeout(1500); };
for (const [dev, w, hh] of [["iphone11", 414, 896], ["a17", 412, 915]]) {
  await shot(`home-out__${dev}`, null, "/", w, hh, 2, true);
  await shot(`home-in__${dev}`, P, "/", w, hh, 2, true);
  await shot(`courts__${dev}`, P, `/courts?date=${D3}`, w, hh, 2, true);
  await shot(`club-grid__${dev}`, null, `/club/batroun?date=${D3}`, w, hh, 2, true, scrollTo(/Booked or unavailable/));
  await shot(`booking-panel__${dev}`, P, `/club/batroun?date=${D3}`, w, hh, 2, true, pickSlot);
  await shot(`me-proposal__${dev}`, P, "/me", w, hh, 2, true);
  await shot(`booking-proposal__${dev}`, P, `/bookings/${BK}`, w, hh, 2, true, scrollTo(/proposes another time/));
  await shot(`play__${dev}`, P, "/play", w, hh, 2, true);
  await shot(`coaches__${dev}`, P, "/club/batroun/coaches", w, hh, 2, true);
}
await shot("booking-proposal__a17-x135", P, `/bookings/${BK}`, 305, 678, 2.7, true, scrollTo(/proposes another time/));
await shot("club-grid__a17-x135", null, `/club/batroun?date=${D3}`, 305, 678, 2.7, true, scrollTo(/Booked or unavailable/));
await shot("me-proposal__390-text200", P, "/me", 390, 844, 2, true, null, 2);
await shot("staff-sheet-notes__390-text200", D, "/staff/batroun?view=list", 390, 844, 2, true, openSheet, 2);
await shot("staff-cal__iphone11", D, "/staff/batroun", 414, 896, 2, true);
await shot("staff-sheet-notes__iphone11", D, "/staff/batroun", 414, 896, 2, true, openSheet);
await shot("staff-shorten__iphone11", D, "/staff/batroun", 414, 896, 2, true, shorten);
await shot("staff-close__iphone11", D, "/staff/batroun/money", 414, 896, 2, true, scrollTo(/End of day: by staff member/));
await shot("courts__narrow320", null, `/courts?date=${D3}`, 320, 640, 2, true);
await shot("staff-cal__narrow768", D, "/staff/batroun", 768, 1024, 1, false);
for (const [n, who, path, act] of [["public-home", null, "/"], ["club", P, `/club/batroun?date=${D3}`], ["staff-overview", D, "/staff/batroun/overview"],
  ["staff-calendar", D, "/staff/batroun"], ["staff-sheet", D, "/staff/batroun", openSheet], ["staff-shorten", D, "/staff/batroun", shorten],
  ["staff-money", D, "/staff/batroun/money"], ["staff-close", D, "/staff/batroun/money", scrollTo(/End of day: by staff member/)],
  ["staff-bookings", D, "/staff/batroun/bookings"], ["staff-customers", D, "/staff/batroun/customers"], ["staff-team", D, "/staff/batroun/team"],
  ["booking-proposal", P, `/bookings/${BK}`], ["not-found", P, "/bookings/00000000-0000-4000-8000-000000000000"], ["no-games-empty", P, "/play?sport=squash"]])
  await shot(`web-${n}__desktop`, who, path, 1440, 900, 1, false, act);
await shot("web-staff-calendar__laptop1024", D, "/staff/batroun", 1024, 768, 1, false);
console.log("day15 shots done"); await b.close();
