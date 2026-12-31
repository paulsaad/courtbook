// WS8: every page and API route, as every kind of person, in Chrome against the real website and database.
// For each (route, person) the page's outcome is classified and compared with the expected matrix below:
//   ok        the page itself (no redirect away)
//   login     sent to sign in             age   sent to the 18+ step        home  sent to the home page
//   notfound  the not-found page ("does not exist, or it is not available to your account")
//   denied    the page's own refusal ("Admins only.", "You are not staff at …")
//   role      a club member whose rank does not open the page is told whose it is ("… are for the club's owner")
//   gone      sent elsewhere (another page of the site)
// Then the data check: wherever a person must NOT see a page, that page's text never contains the owner's name,
// phone or booking reference. And every API route, called without being signed in, never answers 200 with data.
// DISCOVER=1 prints the observed matrix instead of checking it.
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
const P = "e2e00000-0000-4000-8000-000000000002";      // Rana: the player who owns the booking and the payment
const O = "e2e00000-0000-4000-8000-000000000005";      // Omar: another player (18+)
const S = "e2e00000-0000-4000-8000-000000000001";      // the desk of the demo club
const S2 = "e2e00000-0000-4000-8000-000000000012";     // the desk of the other club
const A = "e2e00000-0000-4000-8000-000000000011";      // a MatchSlot admin
q(`insert into auth.users (id, email) values ('${A}', 'admin@e2e.test'), ('${S2}', 'desk2@e2e.test') on conflict do nothing`);
q(`update profiles set roles = '{player,admin}', name = 'Ada Admin', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'web' where id = '${A}'`);
q(`update profiles set name = 'Second Desk', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'web' where id = '${S2}'`);
q(`insert into club_staff (club_id, profile_id) select id, '${S2}' from clubs where slug = 'other-club-e2e' on conflict do nothing`);
for (const u of [P, O, S]) q(`select set_config('request.jwt.claim.sub', '${u}', false), confirm_age(true, 'web')`);
const CLUB = q("select id from clubs where slug = 'batroun'");
const COURT = q(`select id from courts where club_id = '${CLUB}' and active order by sort limit 1`);
// Rana's booking (at the desk) and a hold with a payment at a simulated club, both on day +8
// (or the nearest earlier day on which nothing is on either club's courts: other journeys book ahead too, and a run may pass midnight)
const FIRST = Number(process.env.ROUTE_DAY ?? 8);
const DAY = q(`select g from generate_series(2, ${FIRST}) g where not exists (select 1 from bookings where status in ('confirmed', 'pending') and (start_at at time zone 'Asia/Beirut')::date = current_date + g and club_id in (select id from clubs where slug in ('batroun', 'other-club-e2e')))
  and not exists (select 1 from blocks where (start_at at time zone 'Asia/Beirut')::date <= current_date + g and (end_at at time zone 'Asia/Beirut')::date >= current_date + g and club_id = '${CLUB}') order by g desc limit 1`) || FIRST;
const BASE = q("select current_date");   // read once: the same day before and after midnight
const at = (h) => q(`select ((date '${BASE}' + ${DAY})::timestamp + time '${h}') at time zone 'Asia/Beirut'`);
const BOOKING = q(`select set_config('request.jwt.claim.sub', '${P}', false); select (t_book_at_desk('${COURT}', '${at("09:00")}', '${at("10:00")}', gen_random_uuid())).booking_id`).split("\n").pop();
const OTHER = q("select id from clubs where slug = 'other-club-e2e'");
q(`update clubs set payment_mode = 'simulated', is_demo = true where id = '${OTHER}'`);
q(`insert into courts (club_id, name, sport, sort) select '${OTHER}', 'Route court', 'padel', 1 where not exists (select 1 from courts where club_id = '${OTHER}')`);
q(`insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) select '${OTHER}', null, 127, '00:00', '23:59', 20, 'r' where not exists (select 1 from price_rules where club_id = '${OTHER}')`);
const OCOURT = q(`select id from courts where club_id = '${OTHER}' limit 1`);
const PAYMENT = q(`select set_config('request.jwt.claim.sub', '${P}', false); select booking_id from t_hold_slot('${OTHER}', '${OCOURT}', '${at("12:00")}', '${at("13:00")}', gen_random_uuid())`).split("\n").pop();
q(`update bookings set hold_expires_at = now() + interval '2 hours' where id = '${PAYMENT}'`);   // the pay page of a live hold (/pay/<booking>)
const GAME = q(`select set_config('request.jwt.claim.sub', '${P}', false); select post_match('${CLUB}', 'padel', '${at("09:00")}', '${at("10:00")}', null, null, 3, 'route test', '${BOOKING}', 'open', null)`).split("\n").pop();
const COACH = q("select id from coaches order by created_at limit 1") || "00000000-0000-4000-8000-000000000000";
const SECRET = ["Rana Player", "+96170000002", "70 000 002"];

const PEOPLE = { anon: null, player: P, other: O, desk: S, desk2: S2, admin: A };
// 0.9.0 club roles (0140): the existing desk member becomes a manager, and the online payments page (payouts, refunds,
// monthly money) is the owner's (docs/club/ROLES-AND-EMERGENCY-9DEC.md). Before 0140 every staff member sees it.
const ROLES_090 = q("select to_regclass('public.club_access_log') is not null") === "t";
const DESK_PAYMENTS = ROLES_090 ? "role" : "ok";   // 15 Dec: a member below owner is told the page is the owner's
// route → expected outcome per person (anon, player, other, desk, desk2, admin)
const R = (path, anon, player, other, desk, desk2, admin, opts = {}) => ({ path, exp: { anon, player, other, desk, desk2, admin }, ...opts });
const ROUTES = [
  R("/", "ok", "ok", "ok", "ok", "ok", "ok"),
  R("/courts", "ok", "ok", "ok", "ok", "ok", "ok"),
  R("/club/batroun", "ok", "ok", "ok", "ok", "ok", "ok"),
  R("/club/batroun/info", "ok", "ok", "ok", "ok", "ok", "ok"),
  R("/club/batroun/coaches", "login", "ok", "ok", "ok", "ok", "ok"),
  R("/club/batroun/matches", "login", "ok", "ok", "ok", "ok", "ok"),
  R("/coaches", "login", "ok", "ok", "ok", "ok", "ok"),
  R(`/coaches/${COACH}`, "login", "ok", "ok", "ok", "ok", "ok", { optional: true }),
  R("/play", "login", "ok", "ok", "ok", "ok", "ok"),
  R("/privacy", "ok", "ok", "ok", "ok", "ok", "ok"),
  R("/terms", "ok", "ok", "ok", "ok", "ok", "ok"),
  R("/support", "ok", "ok", "ok", "ok", "ok", "ok"),
  R("/login", "login", "home", "home", "home", "home", "home"),
  R("/bookings", "login", "gone", "gone", "gone", "gone", "gone"),
  R(`/bookings/${BOOKING}`, "login", "ok", "notfound", "notfound", "notfound", "notfound", { private: true }),
  R(`/pay/${PAYMENT}`, "login", "ok", "notfound", "notfound", "notfound", "notfound", { private: true }),
  R(`/matches/${GAME}`, "login", "ok", "ok", "ok", "ok", "ok"),
  R("/me", "login", "ok", "ok", "ok", "ok", "ok"),
  R("/profile", "login", "ok", "ok", "ok", "ok", "ok"),
  R("/notifications", "login", "ok", "ok", "ok", "ok", "ok"),
  R("/messages", "login", "ok", "ok", "ok", "ok", "ok"),
  R("/details", "login", "home", "home", "ok", "ok", "ok"),
  R("/levels", "ok", "ok", "ok", "ok", "ok", "ok"),
  R("/delete-account", "ok", "ok", "ok", "ok", "ok", "ok"),
  R("/staff", "login", "denied", "denied", "gone", "gone", "gone"),
  R("/staff/batroun", "login", "denied", "denied", "ok", "denied", "ok", { private: true }),
  R("/staff/batroun/payments", "login", "denied", "denied", DESK_PAYMENTS, "denied", "ok", { private: true }),
  R("/staff/batroun/settings", "login", "denied", "denied", "ok", "denied", "ok", { private: true }),
  R("/admin", "login", "denied", "denied", "denied", "denied", "ok", { private: true }),
  R("/admin/clubs", "login", "denied", "denied", "denied", "denied", "ok", { private: true }),
  R("/admin/clubs/batroun", "login", "denied", "denied", "denied", "denied", "ok", { private: true }),
  R("/admin/payments", "login", "denied", "denied", "denied", "denied", "ok", { private: true }),
  R("/admin/reports", "login", "denied", "denied", "denied", "denied", "ok", { private: true }),
  R("/admin/deletions", "login", "denied", "denied", "denied", "denied", "ok", { private: true }),
  R("/admin/notices", "login", "denied", "denied", "denied", "denied", "ok", { private: true }),
  R("/admin/monitoring", "notfound", "notfound", "notfound", "notfound", "notfound", "notfound"),
  R("/admin/photos", "login", "denied", "denied", "denied", "denied", "ok", { private: true }),
  R("/admin/sports", "login", "denied", "denied", "denied", "denied", "ok", { private: true }),
];
const APIS = ["/api/account/close", "/api/admin/delete-account", "/api/internal/deletions/retry", "/api/internal/payments/sweep", "/api/internal/push/send",
  "/api/monitoring/test", "/api/native/pay/start", "/api/native/pay/status", "/api/notify/email", "/api/pay/simulate", "/api/pay/start", "/api/payments.csv",
  "/api/player-photo", "/api/player-photo/pending", "/api/club-media", "/api/account/apple-token", "/api/account/apple-delete", `/api/admin/photo-evidence/${P}`];

function classify(url, status, text, path) {
  const u = new URL(url);
  if (/This page does not exist, or it is not available to your account|This page could not be found/.test(text)) return "notfound";
  if (/^\s*Admins only\./.test(text) || /You are not staff at |Your account is not staff at any club/.test(text)) return "denied";
  if (/are for managers and owners|are for the club's owner/.test(text)) return "role";   // a member's rank does not open it
  if (u.pathname === "/login") return "login";
  if (u.pathname === "/age") return "age";
  if (u.pathname.replace(/\/$/, "") === path.split("?")[0].replace(/\/$/, "")) return status >= 400 ? `http${status}` : "ok";
  if (u.pathname === "/" && path !== "/") return "home";
  return "gone";
}
let current = null;
const observed = [];
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
try {
  for (const [who, id] of Object.entries(PEOPLE)) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    if (id) await ctx.addCookies(await sessionCookies(id));
    const page = await ctx.newPage(); current = page; page.setDefaultTimeout(20000);
    for (const r of ROUTES) {
      let res, text = "";
      try { res = await page.goto(`${WEB}${r.path}`, { waitUntil: "domcontentloaded" }); await page.waitForLoadState("networkidle").catch(() => {}); text = await page.locator("body").innerText().catch(() => ""); }
      catch (e) { observed.push({ who, path: r.path, got: "error", text: String(e).slice(0, 80) }); continue; }
      const got = classify(page.url(), res?.status() ?? 0, text, r.path);
      if (process.env.ROUTE_DEBUG && new RegExp(process.env.ROUTE_DEBUG).test(`${who} ${r.path}`)) console.log(`DEBUG ${who} ${r.path} -> ${res?.status()} ${page.url().replace(WEB, "")} :: ${text.replace(/\s+/g, " ").slice(0, 260)}`);
      const leaked = r.private && got !== "ok" ? SECRET.filter((s) => text.includes(s)) : [];
      observed.push({ who, path: r.path, got, want: r.exp[who], leaked, optional: r.optional, url: page.url().replace(WEB, "") });
    }
    await ctx.close();
  }
  if (process.env.DISCOVER) {
    for (const r of ROUTES) console.log(`${r.path.padEnd(48)} ${Object.keys(PEOPLE).map((w) => observed.find((o) => o.who === w && o.path === r.path)?.got).join(" ")}`);
  } else {
    for (const o of observed) {
      if (o.optional && o.got === "notfound") continue;
      check(o.got === o.want && o.leaked.length === 0, `${o.path} as ${o.who}: ${o.want}`, `got ${o.got} (${o.url})${o.leaked.length ? ` LEAKED ${o.leaked.join(",")}` : ""}`);
    }
  }
  // API routes, not signed in: never a 200 with data (GET and POST), and nothing changes in the database
  const state = () => q("select (select count(*) from bookings) || '/' || (select count(*) from payments) || '/' || (select count(*) from account_deletions) || '/' || (select count(*) from payment_attempts) || '/' || (select count(*) from player_photo_pending) || '/' || (select count(*) from club_media)");
  const before = state();
  for (const a of APIS) {
    for (const method of ["GET", "POST"]) {
      const r = await fetch(`${WEB}${a}`, { method, headers: { "content-type": "application/json" }, body: method === "POST" ? "{}" : undefined, redirect: "manual" });
      const t = await r.text();
      const leak = SECRET.some((s) => t.includes(s)) || /"(phone|email|guest_phone)"\s*:\s*"[^"]/.test(t);
      if (process.env.DISCOVER) console.log(`API ${method} ${a} ${r.status} ${t.slice(0, 60).replace(/\s+/g, " ")}`);
      else check(r.status !== 200 && !leak, `API ${method} ${a} not signed in: refused (${r.status})`, `${r.status} ${t.slice(0, 120)}`);
    }
  }
  if (!process.env.ROUTE_DEBUG) check(state() === before, "API calls not signed in changed nothing (bookings, payments, deletions, attempts, photos, club media)", `${before} -> ${state()}`);
} catch (e) {
  bad("journey stopped", String(e?.message ?? e).split("\n").slice(0, 4).join(" "));
} finally {
  await browser.close();
}
console.log(`summary: ${oks} ok, ${fails} FAIL`);
process.exit(fails ? 1 : 0);
