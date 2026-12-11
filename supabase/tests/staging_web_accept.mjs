// Website acceptance for launch-1 (0078–0084) on STAGING, in a real browser (puppeteer) against this branch's website built
// against staging (the `web_accept` action builds it on http://localhost:3100). Disposable fixtures only:
//   accounts web-*@courtbook.test (one is a temporary admin), its OWN temporary club zz-web-acc-<time> (a demo club,
//   pay at the club, Beirut, with a court zz-web-1 and prices), a test club zz-web-<time> created through the admin page,
//   one test game with one message. No existing club, court, price, block, staff row, booking, payment, account or
//   setting is read for writing or changed (U1 proves it; review of #433, 11 Dec: the run used to add a court to the
//   Batroun demo club and switch its payment mode). Everything is removed at the end, on failure and on cancellation;
//   Z1 checks it. Neither feature switch is changed.
// Env: DB (staging connection string), STAGING_SUPABASE_URL, STAGING_ANON_KEY, STAGING_SERVICE_ROLE_KEY, EXPECTED_REF, APP_URL.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { finishRun } from "./web_accept_finish.mjs";
import { createServerClient } from "@supabase/ssr";

const DB = process.env.DB, URL_ = process.env.STAGING_SUPABASE_URL?.trim(), ANON = process.env.STAGING_ANON_KEY?.trim();
const SERVICE = process.env.STAGING_SERVICE_ROLE_KEY?.trim(), REF = process.env.EXPECTED_REF, APP = process.env.APP_URL ?? "http://localhost:3100";
if (!DB || !URL_ || !ANON || !SERVICE || !REF) { console.log("missing environment"); process.exit(2); }
if ([DB, URL_].some((v) => v.includes("lgujfbwunokobjxlvpuf"))) { console.log("refusing: LIVE project"); process.exit(2); }
if (new URL(URL_).host !== `${REF}.supabase.co`) { console.log("refusing: API URL is not the expected staging project"); process.exit(2); }
const puppeteer = createRequire("/tmp/tools/")("puppeteer");
const SHOTS = "/tmp/web-accept"; mkdirSync(SHOTS, { recursive: true });

const sql = (q) => execFileSync("psql", [DB, "-At", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
const results = [];
const record = (id, what, pass, detail = "") => { results.push({ id, pass }); console.log(`  ${pass ? "ok  " : "FAIL"}  ${id} ${what}${detail ? ` — ${String(detail).slice(0, 200)}` : ""}`); };
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(URL_, SERVICE, opts);
const PW = `T-${randomUUID()}`;
const STAMP = Date.now().toString(36);

const ACC = `zz-web-acc-${STAMP}`;   // this run's own club (covered by every zz-web-% clean-up below)
let CLUB = null;                     // its id, once created (after the first clean-up)
const U = "(select id from auth.users where email like 'web-%@courtbook.test')";
// any court named zz-web-* (older runs put one in the demo club; none is made there any more) and every court of a test club
const TESTCOURTS = "(select id from courts where name like 'zz-web-%' or club_id in (select id from clubs where slug like 'zz-web-%' or slug like 'zzz-web-%'))";
// (zzz-web-…: two hidden clubs left by the first runs of this test on 23 Nov, before the URL-name fix)
const TESTCLUBS = "(select id from clubs where slug like 'zz-web-%' or slug like 'zzz-web-%')";
const IDS = [];    // every account this run made, kept after one is deleted (its sign-in row and e-mail are gone)
const idList = () => (IDS.length ? IDS.map((i) => `'${i}'`).join(",") : "null");
const RUN = () => `(select id from auth.users where email like 'web-%@courtbook.test' union all select unnest(array[${IDS.length ? idList() : ""}]::uuid[]))`;
const inList = (a) => (a && a.length ? `(${a.map((x) => `'${x}'`).join(",")})` : "(null)");
/** The ids of every record this run made, read BEFORE clean-up (review of #183): the check after clean-up then counts
 *  these exact rows, instead of finding them through parent rows (accounts, courts, clubs) it has just deleted. */
function retain() {
  const ids = (q) => { const v = sql(`select coalesce(string_agg(x::text, ','), '') from (${q}) z(x)`); return v ? [...new Set(v.split(","))] : []; };
  const A = inList(ids(`select * from ${RUN()} a`));
  const K = { accounts: ids(`select * from ${RUN()} a`) };
  K.clubs = ids(`select id from clubs where slug like 'zz-web-%' or slug like 'zzz-web-%'`);
  K.courts = ids(`select id from courts where name like 'zz-web-%' or club_id in ${inList(K.clubs)}`);
  K.prices = ids(`select id from price_rules where club_id in ${inList(K.clubs)}`);
  K.staff = ids(`select club_id::text || ':' || profile_id::text from club_staff where profile_id in ${A} or club_id in ${inList(K.clubs)}`);
  K.bookings = ids(`select id from bookings where court_id in ${inList(K.courts)} or player_id in ${A} or created_by in ${A}`);
  K.payments = ids(`select id from payments where booking_id in ${inList(K.bookings)}`);
  K.games = ids(`select id from matches where organizer_id in ${A}`);
  K.players = ids(`select match_id::text || ':' || profile_id::text from match_players where profile_id in ${A} or match_id in ${inList(K.games)}`);
  K.messages = ids(`select id from match_messages where profile_id in ${A} or match_id in ${inList(K.games)}`);
  K.reports = ids(`select id from reports where reporter_id in ${A} or profile_id in ${A} or handled_by in ${A} or match_id in ${inList(K.games)}`);
  K.moderation_log = ids(`select id from moderation_log where admin_id in ${A} or profile_id in ${A} or report_id in ${inList(K.reports)}`);
  K.suspensions = ids(`select profile_id from account_suspensions where profile_id in ${A} or suspended_by in ${A}`);
  K.notifications = ids(`select id from notifications where profile_id in ${A} or actor_id in ${A} or match_id in ${inList(K.games)}`);
  K.deletion_records = ids(`select id from account_deletions where subject_id in ${A} or processed_by in ${A}`);
  return K;
}
/** How many of this run's records exist: the kept ids (if any) OR found through this run's accounts (by id, deleted
 *  account included, and by e-mail). Z0 before clean-up, Z1 after. */
function count(K = {}) {
  const L = inList([...new Set([...IDS, ...(K.accounts ?? [])])]), k = (n) => inList(K[n]);
  const q = {
    accounts: `select count(*) from auth.users where email like 'web-%@courtbook.test' or id in ${L}`,
    profiles: `select count(*) from profiles where id in ${L}`,
    clubs: `select count(*) from clubs where id in ${k("clubs")} or slug like 'zz-web-%' or slug like 'zzz-web-%'`,
    courts: `select count(*) from courts where id in ${k("courts")} or name like 'zz-web-%'`,
    prices: `select count(*) from price_rules where id in ${k("prices")}`,
    staff: `select count(*) from club_staff where club_id::text || ':' || profile_id::text in ${k("staff")} or profile_id in ${L}`,
    bookings: `select count(*) from bookings where id in ${k("bookings")} or player_id in ${L} or created_by in ${L}`,
    payments: `select count(*) from payments where id in ${k("payments")} or booking_id in ${k("bookings")}`,
    games: `select count(*) from matches where id in ${k("games")} or organizer_id in ${L}`,
    players: `select count(*) from match_players where match_id::text || ':' || profile_id::text in ${k("players")} or profile_id in ${L}`,
    messages: `select count(*) from match_messages where id in ${k("messages")} or profile_id in ${L}`,
    reports: `select count(*) from reports where id in ${k("reports")} or reporter_id in ${L} or profile_id in ${L} or handled_by in ${L}`,
    moderation_log: `select count(*) from moderation_log where id in ${k("moderation_log")} or admin_id in ${L} or profile_id in ${L}`,
    suspensions: `select count(*) from account_suspensions where profile_id in ${k("suspensions")} or profile_id in ${L} or suspended_by in ${L}`,
    notifications: `select count(*) from notifications where id in ${k("notifications")} or profile_id in ${L} or actor_id in ${L}`,
    deletion_records: `select count(*) from account_deletions where id in ${k("deletion_records")} or subject_id in ${L} or processed_by in ${L}`,
  };
  return Object.fromEntries(Object.entries(q).map(([n, x]) => [n, Number(sql(x))]));
}
const nonzero = (o) => Object.entries(o ?? {}).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(", ") || "none";
const SEEN = {};   // what this run reached, so Z0 knows which tables must show its records
function cleanup() {
  const U = RUN();   // this run's accounts, including any deleted through the website
  sql(`begin;
    alter table moderation_log disable trigger moderation_log_append_only;
    delete from moderation_log where admin_id in ${U} or profile_id in ${U} or report_id in (select id from reports where reporter_id in ${U} or profile_id in ${U});
    alter table moderation_log enable trigger moderation_log_append_only;
    delete from reports where reporter_id in ${U} or profile_id in ${U} or handled_by in ${U} or match_id in (select id from matches where organizer_id in ${U});
    delete from account_suspensions where profile_id in ${U} or suspended_by in ${U};
    delete from notifications where profile_id in ${U} or actor_id in ${U};
    delete from match_messages where profile_id in ${U} or match_id in (select id from matches where organizer_id in ${U});
    delete from match_players where profile_id in ${U} or match_id in (select id from matches where organizer_id in ${U});
    delete from matches where organizer_id in ${U};
    delete from payments where booking_id in (select id from bookings where court_id in ${TESTCOURTS} or court_id in (select id from courts where club_id in ${TESTCLUBS}) or player_id in ${U} or created_by in ${U});
    delete from bookings where court_id in ${TESTCOURTS} or court_id in (select id from courts where club_id in ${TESTCLUBS}) or player_id in ${U} or created_by in ${U};
    delete from courts where id in ${TESTCOURTS};
    delete from price_rules where club_id in ${TESTCLUBS};
    delete from courts where club_id in ${TESTCLUBS};
    delete from club_staff where profile_id in ${U} or club_id in ${TESTCLUBS};
    delete from clubs where id in ${TESTCLUBS};
    delete from account_deletions where subject_id in ${U} or processed_by in ${U} or summary::text like '%web-%@courtbook.test%';
    update profiles set roles = array_remove(roles, 'admin') where id in ${U};   -- an admin account cannot be deleted (profiles_delete_guard)
    delete from auth.users where email like 'web-%@courtbook.test';
    commit;`);
}
// U1: a fingerprint of every row this run must not touch: every club, court, price rule, block, staff row, booking and
// payment outside this run's clubs and accounts, the number of other accounts, and every setting
const UNRELATED = () => sql(`select md5(concat_ws('|',
  (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from clubs t where id not in ${TESTCLUBS}),
  (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from courts t where id not in ${TESTCOURTS}),
  (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from price_rules t where club_id not in ${TESTCLUBS}),
  (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from blocks t where club_id not in ${TESTCLUBS}),
  (select md5(coalesce(string_agg(t::text, ',' order by club_id, profile_id), '')) from club_staff t where club_id not in ${TESTCLUBS} and profile_id not in ${RUN()}),
  (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from bookings t where court_id not in ${TESTCOURTS} and (player_id is null or player_id not in ${RUN()}) and (created_by is null or created_by not in ${RUN()})),
  (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from payments t where booking_id is null or booking_id not in (select id from bookings where court_id in ${TESTCOURTS} or player_id in ${RUN()} or created_by in ${RUN()})),
  (select count(*)::text from auth.users where email not like 'web-%@courtbook.test' and id not in ${RUN()}),
  (select md5(coalesce(string_agg(t::text, ',' order by key), '')) from app_settings t)))`);
// The first clean-up removes what earlier runs left (by the same names). Review of #434 (11 Dec): positive ownership —
// every club it would remove must look like this test's own (a zz-web-… URL name AND a "ZZ Web…" name, demo or never
// published by anyone but this test); anything else stops the run before a single row is removed (U0o). And U0: the
// fingerprint of everything else is the same before and after that first clean-up.
const strangers = sql(`select coalesce(string_agg(slug || ' (' || name || ')', ', '), '') from clubs
  where id in ${TESTCLUBS} and not (slug ~ '^zzz?-web-[a-z0-9-]+$' and name ~* '^z+ ?web')`);
record("U0o", "the first clean-up removes only this test's own leftovers (every club it selects is a ZZ Web test club)", strangers === "", strangers);
if (strangers) { console.log("stopping before the first clean-up: a selected club is not this test's"); process.exit(1); }
const leftovers = sql(`select (select count(*) from clubs where id in ${TESTCLUBS}) || ' clubs, ' || (select count(*) from auth.users where email like 'web-%@courtbook.test') || ' accounts'`);
const UNRELATED_FIRST = UNRELATED();
cleanup();
const UNRELATED_BEFORE = UNRELATED();
record("U0", `the first clean-up (earlier runs' leftovers: ${leftovers}) changed nothing outside them`, UNRELATED_BEFORE === UNRELATED_FIRST, `${UNRELATED_FIRST} → ${UNRELATED_BEFORE}`);
let browser;
const bye = () => { try { cleanup(); } finally { process.exit(130); } };
process.on("SIGINT", bye); process.on("SIGTERM", bye);

async function person(tag, name) {
  const email = `web-${tag}-${STAMP}@courtbook.test`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: PW, email_confirm: true });
  if (error) throw new Error(`createUser: ${error.message}`);
  const id = data.user.id;
  IDS.push(id);
  sql(`update profiles set name = '${name}' where id = '${id}'`);
  // signed in exactly as the website does it (@supabase/ssr), so the browser carries the site's own cookies
  const jar = [];
  const ssr = createServerClient(URL_, ANON, { cookies: { getAll: () => jar, setAll: (cs) => { for (const c of cs) { const i = jar.findIndex((x) => x.name === c.name); if (i >= 0) jar.splice(i, 1); jar.push({ name: c.name, value: c.value }); } } } });
  const s = await ssr.auth.signInWithPassword({ email, password: PW });
  if (s.error) throw new Error(`signIn: ${s.error.message}`);
  const api = createClient(URL_, ANON, opts);
  await api.auth.signInWithPassword({ email, password: PW });
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  await page.setCookie(...jar.map((c) => ({ name: c.name, value: c.value, domain: "localhost", path: "/", sameSite: "Lax" })));
  return { id, email, name, api, page };
}
async function anonPage() { const ctx = await browser.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport({ width: 1280, height: 900 }); return p; }
const go = async (page, path) => { await page.goto(APP + path, { waitUntil: "networkidle0", timeout: 60000 }); return new URL(page.url()).pathname + new URL(page.url()).search; };
const text = (page) => page.evaluate(() => document.body.innerText);
const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }).catch(() => {});
// clicks the first visible button whose text is exactly `label` (inside `scope`, a CSS selector, if given)
async function click(page, label, scope = "body") {
  const ok = await page.evaluate((label, scope) => {
    const root = [...document.querySelectorAll(scope)].find(Boolean); if (!root) return false;
    const b = [...root.querySelectorAll("button")].find((x) => x.innerText.trim() === label && !x.disabled && x.offsetParent !== null);
    if (!b) return false; b.click(); return true;
  }, label, scope);
  if (!ok) throw new Error(`no enabled button "${label}" in ${scope}`);
}
const until = (page, fn, arg, ms = 20000) => page.waitForFunction(fn, { timeout: ms }, arg);
const hasText = (page, t, ms) => until(page, (t) => document.body.innerText.includes(t), t, ms).then(() => true, () => false);
const errOf = (r) => r.error ? (r.error.message ?? String(r.error)) : null;
// the club's local date (Beirut, daylight saving included), not the database session's date (UTC on Supabase): near
// midnight the two differ, and a "3 days ahead" booking moved a day (review of #430/#431, 11 Dec)
const at = (days, hhmm) => sql(`select ((((now() at time zone 'Asia/Beirut')::date + ${days}) + time '${hhmm}') at time zone 'Asia/Beirut')`);

let exitCode = 0;
try {
  browser = await puppeteer.launch({ args: ["--no-sandbox"] });
  console.log(`--- setup (stamp ${STAMP}): accounts web-*-${STAMP}@courtbook.test, court zz-web-1, club zz-web-${STAMP}`);
  const A = await person("admin", "zz web admin"), P = await person("p18", "zz web player"), Q = await person("q17", "zz web under");
  const D = await person("del", "zz web delete"), T = await person("rep", "zz web reporter"), X = await person("x", "zz web reported");
  sql(`update profiles set roles = array_append(roles, 'admin') where id = '${A.id}'`);
  for (const who of [A, D, T, X]) sql(`update profiles set age_confirmed_at = now(), age_confirmed_via = 'web' where id = '${who.id}'`);
  // this run's own club: a demo club (shown while hide_demo_clubs is off, S0), paying at the club, in Beirut, with the
  // demo club's rules (30-minute grid, 6 h cut-off, 08:00–23:00, 60–180 minutes) and its prices ($20 / $30 after 17:00)
  sql(`insert into clubs (name, slug, timezone, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes, is_demo, payment_mode, active)
              values ('ZZ web acceptance ${STAMP} (temporary)', '${ACC}', 'Asia/Beirut', 30, 6, '08:00', '23:00', 60, 180, true, 'at_desk', true)`);
  CLUB = sql(`select id from clubs where slug = '${ACC}'`);
  sql(`insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label)
       values ('${CLUB}', null, 127, '08:00', '17:00', 20, 'off-peak'), ('${CLUB}', null, 127, '17:00', '23:00', 30, 'peak')`);
  sql(`insert into courts (club_id, name, sport, surface, sort) values ('${CLUB}', 'zz-web-1', 'padel', 'test', 1)`);
  const COURT = sql(`select id from courts where club_id='${CLUB}' and name='zz-web-1'`);
  record("S0", "switches untouched: both off", sql("select count(*) from app_settings where key in ('hide_demo_clubs','require_age_confirmation') and value = 'true'") === "0");

  // ------------------------------------------------------------------ V. who can see admin pages and data
  console.log("--- V. signed-out visitors and ordinary players cannot reach admin-only information");
  const anon = await anonPage();
  for (const path of ["/admin", "/admin/reports", "/admin/deletions"]) {
    const end = await go(anon, path);
    record(`V1${path}`, `signed out: ${path} → sign-in page`, end.startsWith("/login"), end);
  }
  for (const path of ["/admin", "/admin/reports", "/admin/deletions"]) {
    await go(P.page, path);
    const t = await text(P.page);
    record(`V2${path}`, `ordinary player: ${path} → "Admins only." and no admin data`, t.includes("Admins only.") && !t.includes("Account deletion requests") && !t.includes("Mark handled"), t.slice(0, 80));
  }
  { await go(P.page, `/staff/${ACC}/settings`); const t = await text(P.page); record("V3", "ordinary player: a club's settings → not staff", t.includes("You are not staff at"), t.slice(0, 80)); }
  const anonApi = createClient(URL_, ANON, opts);
  for (const [who, c] of [["signed out", anonApi], ["player", P.api]]) {
    const r1 = await c.rpc("admin_reports", { p_status: "open" });
    const r2 = await c.rpc("admin_account_deletions");
    const r3 = await c.from("moderation_log").select("id").limit(1);
    const r4 = await c.from("account_deletions").select("id").limit(1);
    const r5 = await c.from("reports").select("id").limit(1);
    record(`V4 ${who}`, `${who}: admin functions refused; moderation log, deletion requests and reports unreadable`,
      !!r1.error && !!r2.error && (!!r3.error || r3.data.length === 0) && (!!r4.error || r4.data.length === 0) && (!!r5.error || r5.data.length === 0),
      [errOf(r1), errOf(r2), errOf(r3) ?? r3.data?.length, errOf(r4) ?? r4.data?.length, errOf(r5) ?? r5.data?.length].join(" | "));
  }
  // the admin deletion route since M2 (0086, 23 Nov): a JSON POST from a page of this site with { subject, action }
  // ("retry" | "release"); then sign-in (401), then admin (403). The checks call it as the page would.
  const post = (page, body) => page.evaluate(async (b) => (await fetch("/api/admin/delete-account", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })).status, body);
  { await go(anon, "/");
    const r = await post(anon, { subject: D.id, action: "retry" });
    record("V5a", "signed out, from the site's own page: the admin delete route refuses (401)", r === 401, r);
    const x = await fetch(`${APP}/api/admin/delete-account`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subject: D.id, action: "retry" }) });
    record("V5b", "a request not sent from the site's own pages is refused before anything else (403)", x.status === 403, x.status); }
  { const r = await post(P.page, { subject: D.id, action: "retry" });
    record("V6a", "ordinary player: the admin delete route refuses (403) and nothing happens", r === 403 && sql(`select count(*) from auth.users where id='${D.id}'`) === "1" && sql(`select count(*) from account_deletions where subject_id='${D.id}'`) === "0", r);
    const b = await post(P.page, { subject: D.id });
    record("V6b", "without an action the route refuses the request (400) and nothing happens", b === 400 && sql(`select count(*) from account_deletions where subject_id='${D.id}'`) === "0", b); }

  // ------------------------------------------------------------------ G. 18+
  console.log("--- G. 18+ question (website)");
  { const end = await go(P.page, "/courts"); record("G1", "a new account opening Courts is sent to the 18+ question", end.startsWith("/age"), end);
    record("G2", "the question is shown", await hasText(P.page, "Are you 18 or over?"));
    await click(P.page, "Yes, I am 18 or over");
    await until(P.page, () => !location.pathname.startsWith("/age"));
    record("G3", "after Yes: back to Courts", new URL(P.page.url()).pathname === "/courts", P.page.url());
    const again = await go(P.page, "/courts"); record("G4", "never asked again", again.startsWith("/courts"), again);
    record("G5", "the answer is stored (web, with time)", sql(`select (age_confirmed_at is not null and age_confirmed_via = 'web')::text from profiles where id='${P.id}'`) === "true"); }
  { await go(Q.page, "/courts"); await hasText(Q.page, "Are you 18 or over?");
    await click(Q.page, "No, I am under 18");
    record("G6", "after No: told the site is for 18+, with sign out", (await hasText(Q.page, "MatchSlot is for ages 18 and over", 5000)) || (await hasText(Q.page, "CourtBook is for ages 18 and over", 1000)));   // before and after the rebrand (#190)
    const end = await go(Q.page, "/courts"); record("G7", "an account that said No is still sent to the question", end.startsWith("/age"), end);
    record("G8", "nothing stored for No", sql(`select (age_confirmed_at is null)::text from profiles where id='${Q.id}'`) === "true");
    const r = await Q.api.from("profiles").update({ age_confirmed_at: new Date().toISOString(), age_confirmed_via: "web" }).eq("id", Q.id).select("id");
    record("G9", "a player cannot mark themselves confirmed by writing the profile directly", sql(`select (age_confirmed_at is null)::text from profiles where id='${Q.id}'`) === "true", errOf(r) ?? `${r.data?.length} row(s)`); }

  // ------------------------------------------------------------------ D. account deletion
  // M2 (0086, 23 Nov): one confirmation closes the account, signs it out everywhere and runs the deletion at once
  // (/api/account/close); if a step fails, the retry route or the admin page finishes it. Nothing waits for an admin.
  console.log("--- D. account deletion (M2): one confirmation closes the account; the deletion runs at once");
  // post-S1 (11 Dec): the 0.8.0 path, booking_quote → reserve_quoted, whatever the legacy doors say (book_at_desk is
  // closed after S1). Answers [{ booking_id }] or { error }, as the checks below read; price_changed is an error.
  const reserveApi = async (api, court, s0, s1, token) => {
    const q = await api.rpc("booking_quote", { p_court: court, p_start: s0, p_end: s1 });
    if (q.error) return q;
    const r = await api.rpc("reserve_quoted", { p_court: court, p_start: s0, p_end: s1, p_token: token, p_quote: q.data });
    if (r.error) return r;
    return r.data?.booking_id ? { data: [{ booking_id: r.data.booking_id }], error: null, status: r.status } : { data: null, error: { message: `price_changed` }, status: r.status };
  };
  const b1 = await reserveApi(D.api, COURT, at(3, "10:00"), at(3, "11:00"), randomUUID());
  const DB1 = (Array.isArray(b1.data) ? b1.data[0] : b1.data)?.booking_id;
  record("D0", "fixture: the account has a future booking", !!DB1, errOf(b1));
  { await go(D.page, "/profile");
    await click(D.page, "Delete my account…");
    await until(D.page, () => [...document.querySelectorAll("button")].some((b) => b.innerText.trim() === "Delete my account" && !b.disabled), null, 15000);
    await click(D.page, "Delete my account");
    const closed = await until(D.page, () => location.pathname === "/account-closed", null, 45000).then(() => true, () => false);
    await shot(D.page, "d1-closed");
    record("D1", "profile → Delete my account… → Delete my account: the account is closed and the page says so (/account-closed)", closed, new URL(D.page.url()).pathname);
    SEEN.deletion = true;
    record("D2", "recorded as a website request", sql(`select coalesce((select requested_via from account_deletions where subject_id='${D.id}' order by requested_at desc limit 1), 'none')`) === "web"); }
  { const status = () => sql(`select coalesce((select status from account_deletions where subject_id='${D.id}' order by requested_at desc limit 1), 'none')`);
    for (let i = 0; i < 120 && status() !== "done"; i++) await new Promise((r) => setTimeout(r, 500));
    record("D3", "the deletion finishes (done), without an admin", status() === "done", `${status()} ${sql(`select coalesce((select last_error from account_deletions where subject_id='${D.id}' order by requested_at desc limit 1), '')`)}`);
    record("D4", "the sign-in account is gone", sql(`select count(*) from auth.users where id='${D.id}'`) === "0");
    record("D5", "the future booking is cancelled and no longer linked to the person", sql(`select status || '/' || coalesce(player_id::text, 'none') from bookings where id='${DB1}'`) === "cancelled/none");
    // D6: the deleted account's still-unexpired token tries a free hour. The API checks only the token's signature, so
    // the refusal comes from the database: the account's profile row is gone (bookings.player_id must reference one;
    // 23503), or, if the deletion were still open, account_closed. Anything else (a refusal about the slot, or a
    // booking) fails. D6c books the SAME hour, with the same call, as a live player: so the hour was bookable and the
    // refusal was about the account.
    const S0 = at(3, "12:00"), S1 = at(3, "13:00");
    const onSlot = () => sql(`select count(*) from bookings where court_id='${COURT}' and start_at='${S0}' and status <> 'cancelled'`);
    const r = await reserveApi(D.api, COURT, S0, S1, randomUUID());
    const why = errOf(r) ?? "booked!";
    const gone = !!r.error && ((r.error.code === "23503" && /bookings_player_id_fkey/.test(why)) || why === "account_closed" || r.status === 401 || /^PGRST30[1-3]$/.test(r.error.code ?? ""));
    record("D6a", "the deleted account's old session is refused for the account itself (profile gone / account closed / token refused)", gone, `${r.error?.code ?? ""} ${why}`.trim());
    record("D6b", "and nothing was booked: no booking for the deleted account, the hour still free",
      sql(`select count(*) from bookings where player_id='${D.id}' or created_by='${D.id}'`) === "0" && onSlot() === "0", `slot ${onSlot()}`);
    const c = await reserveApi(P.api, COURT, S0, S1, randomUUID());
    const cid = (Array.isArray(c.data) ? c.data[0] : c.data)?.booking_id;
    record("D6c", "control: a live player books that same hour with the same call",
      !c.error && !!cid && sql(`select coalesce((select player_id::text from bookings where id='${cid}'), '')`) === P.id && onSlot() === "1", errOf(c)); }

  // ------------------------------------------------------------------ C. new club: hidden until complete and published
  console.log("--- C. new club setup and publishing");
  const SLUG = `zz-web-${STAMP}`;
  { await go(A.page, "/admin"); await click(A.page, "Add a club");
    await A.page.type('input[placeholder="Club name"]', `ZZ Web ${STAMP}`);
    const auto = await A.page.$eval('input[placeholder^="url-name"]', (i) => i.value);
    record("C0", "typing the club name fills the URL name from the whole name", auto === SLUG, auto);
    await click(A.page, "Create club");
    let row = "missing";
    for (let i = 0; i < 30 && row === "missing"; i++) { await new Promise((r) => setTimeout(r, 500)); row = sql(`select coalesce((select active::text from clubs where slug='${SLUG}'), 'missing')`); }
    await shot(A.page, "c1-created");
    const form = await A.page.evaluate(() => (document.querySelector("form")?.innerText ?? "").slice(0, 200));
    record("C1", "admin: Add a club → created, hidden (not published)", row === "false", row === "false" ? "" : `${row}; form says: ${form}`); }
  const NC = sql(`select coalesce((select id::text from clubs where slug='${SLUG}'), '')`);
  if (!NC) throw new Error("the test club was not created; section C stops here");
  { const r = await anonApi.from("clubs").select("id").eq("slug", SLUG);
    const d = await anonApi.rpc("club_discovery", {});
    const ds = await anonApi.rpc("club_day_slots", { p_date: sql("select (current_date + 1)::text") });
    const end = await go(anon, `/club/${SLUG}`); const t = await text(anon);
    record("C2", "signed out: the hidden club's page is not found, and it is in neither discovery nor the bookable slots",
      !t.includes(`ZZ Web ${STAMP}`) && !d.error && !(d.data ?? []).some((c) => c.slug === SLUG) && !ds.error && !(ds.data ?? []).some((c) => c.slug === SLUG),
      `page ${end}: ${t.slice(0, 60).replace(/\s+/g, " ")} | discovery ${errOf(d) ?? "ok"} | slots ${errOf(ds) ?? "ok"}`);
    // 0085: an unpublished club's row is unreadable through the API (no error, no row). Controls: the same anonymous
    // query reads this run's own published demo club now (C2b), and this club once published (C8).
    const pub = await anonApi.from("clubs").select("id").eq("id", CLUB);
    record("C2a", "signed out: the hidden club's own row is unreadable through the API (0085): no row, no error", !r.error && (r.data ?? []).length === 0, `${errOf(r) ?? "ok"}, ${(r.data ?? []).length} row`);
    record("C2b", "control: the same anonymous query reads a published club", !pub.error && (pub.data ?? []).length === 1, `${errOf(pub) ?? "ok"}, ${(pub.data ?? []).length} row`); }
  { await go(A.page, `/staff/${SLUG}/settings`);
    const t = await text(A.page);
    record("C3", "settings: the readiness checklist is shown and lists what is missing", t.includes("Ready for players?") && /add at least one court|choose the town|add a phone number/.test(t), t.match(/Ready for players\?[\s\S]{0,200}/)?.[0]);
    const btn = await A.page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.innerText.includes("Publish"))?.disabled);
    record("C4", "Publish is not available while incomplete", btn === true, `disabled=${btn}`);
    const r = await A.api.from("clubs").update({ active: true }).eq("id", NC).select("id");
    record("C5", "even directly, the database refuses to publish an incomplete club", !!r.error && sql(`select active::text from clubs where id='${NC}'`) === "false", errOf(r) ?? "published!"); }
  // complete the checklist (the forms for courts, hours and prices are unchanged by launch-1; set as data here);
  // since 0089 (24 Nov) the location item also needs the exact map point (lat/lng)
  sql(`update clubs set town_id = (select id from towns order by id limit 1), address = 'Test street', contact_phone = '+96170000000', lat = 34.2553, lng = 35.6581 where id = '${NC}';
       insert into courts (club_id, name, sport, surface, sort) values ('${NC}', 'Court 1', 'padel', 'test', 1);
       insert into price_rules (club_id, weekday_mask, start_time, end_time, price_usd) values ('${NC}', 127, '00:00', '23:59', 20);
       insert into club_staff (club_id, profile_id) values ('${NC}', '${A.id}');`);
  { await go(A.page, `/staff/${SLUG}/settings`);
    const ready = sql(`select bool_and(ok)::text from club_readiness_rows('${NC}')`);
    record("C6", "with everything filled in, the checklist is complete", ready === "true", sql(`select string_agg(item || ':' || ok, ' ') from club_readiness_rows('${NC}')`));
    await click(A.page, "Publish to players");
    const pub = await until(A.page, () => document.body.innerText.includes("Hide from players"), null, 20000).then(() => true, () => false);
    record("C7", "Publish to players → published", pub && sql(`select active::text from clubs where id='${NC}'`) === "true");
    const r = await anonApi.from("clubs").select("id").eq("slug", SLUG);
    await go(anon, `/club/${SLUG}`);
    record("C8", "signed out: the published club is readable through the same query (control for C2a) and its page shows it", (r.data ?? []).length === 1 && (await text(anon)).includes(`ZZ Web ${STAMP}`)); }

  // ------------------------------------------------------------------ M. moderation
  console.log("--- M. reports, admin actions, legal hold, permissions");
  const MATCH = sql(`insert into matches (club_id, sport, organizer_id, start_at, end_at, players_needed, status, join_mode) values ('${CLUB}', 'padel', '${X.id}', ${"(" + "(current_date + 5 + time '18:00') at time zone 'Asia/Beirut')"}, ${"(" + "(current_date + 5 + time '19:30') at time zone 'Asia/Beirut')"}, 3, 'open', 'open') returning id`).split("\n")[0];
  sql(`update profiles set rules_accepted_at = now() where id in ('${X.id}', '${T.id}')`);   // community rules (M3), needed to chat
  sql(`insert into match_players (match_id, profile_id, status) values ('${MATCH}', '${T.id}', 'accepted')`);
  const MSG = sql(`insert into match_messages (match_id, profile_id, body) values ('${MATCH}', '${X.id}', 'zz web test message ${STAMP}') returning id`).split("\n")[0];
  const rep = await T.api.rpc("report_content", { p_kind: "message", p_target: MSG, p_reason: "abuse", p_note: "web acceptance test" });
  record("M0", "fixture: a player reports a message in their game", !rep.error, errOf(rep));
  const REP = sql(`select id from reports where message_id='${MSG}'`);
  SEEN.games = true; SEEN.report = !!REP;
  const inCard = async (fn, ...args) => A.page.evaluate((stamp, fnSrc, args) => {
    const art = [...document.querySelectorAll('article[aria-label^="Report"]')].find((a) => a.innerText.includes(stamp)); if (!art) return "no card";
    return new Function("art", "args", fnSrc)(art, args);
  }, `zz web test message ${STAMP}`, fn, args);
  const press = async (label) => { const r = await inCard(`const b = [...art.querySelectorAll("button")].find((x) => x.innerText.trim() === args[0] && !x.disabled); if (!b) return "no " + args[0]; b.click(); return "ok";`, label); if (r !== "ok") throw new Error(r); };
  const reason = async (why) => { const r = await inCard(`const i = art.querySelector("label input") ?? [...art.querySelectorAll("input")].find((x) => !x.getAttribute("aria-label")); if (!i) return "no input"; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(i, args[0]); i.dispatchEvent(new Event("input", { bubbles: true })); return "ok";`, why); if (r !== "ok") throw new Error(r); await new Promise((res) => setTimeout(res, 400)); };
  const settle = () => new Promise((r) => setTimeout(r, 2500));
  const log = () => sql(`select string_agg(action, ',' order by at, id) from moderation_log where report_id='${REP}' or (profile_id='${X.id}' and admin_id='${A.id}')`);
  await go(A.page, "/admin/reports");
  record("M1", "admin: the report is on the board with the reported message", (await inCard("return 'ok'")) === "ok");
  await press("Put on legal hold"); await reason("acceptance test hold"); await press("Put on legal hold"); await settle();
  record("M2", "Put on legal hold (with a reason)", sql(`select legal_hold::text from reports where id='${REP}'`) === "true", log());
  await press("Hide message"); await settle();
  record("M3", "Hide message → the message is removed for everyone", sql(`select (deleted_at is not null and body = '')::text from match_messages where id='${MSG}'`) === "true");
  await press("Suspend account"); { const r = await A.page.evaluate(() => { const i = document.querySelector('input[id^="reason-"]'); if (!i) return "no input"; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(i, "acceptance test suspension"); i.dispatchEvent(new Event("input", { bubbles: true })); return "ok"; }); if (r !== "ok") throw new Error(r); await new Promise((res) => setTimeout(res, 400)); }
  await press("Suspend zz web reported"); await settle();
  record("M4", "Suspend account (with a reason)", sql(`select count(*) from account_suspensions where profile_id='${X.id}'`) === "1");
  { const r = await X.api.from("match_messages").insert({ match_id: MATCH, profile_id: X.id, body: "after suspension" }).select("id");
    const r2 = await X.api.rpc("post_match", { p_club: CLUB, p_sport: "padel", p_start: at(6, "18:00"), p_end: at(6, "19:30"), p_level_min: null, p_level_max: null, p_players_needed: 3, p_note: null, p_booking: null, p_join_mode: "open", p_token: randomUUID() });
    record("M5", "the suspended account cannot post a message or a game", [r, r2].every((x) => (errOf(x) ?? "").includes("account_suspended")), `${errOf(r)} | ${errOf(r2)}`); }
  await go(A.page, "/admin/reports");
  { const lbl = await inCard(`return [...art.querySelectorAll("button")].map((b) => b.innerText.trim()).filter((t) => t.startsWith("Lift")).join()`);
    await press("Lift suspension"); if ((await inCard(`return art.querySelector("label input") ? "reason" : "none"`)) === "reason") { await reason("acceptance test lift"); await press("Lift suspension"); }
    await settle();
    record("M6", "Lift suspension", sql(`select count(*) from account_suspensions where profile_id='${X.id}'`) === "0", lbl); }
  await go(A.page, "/admin/reports");
  await press("Mark handled"); await settle();
  record("M7", "Mark handled → closed as actioned", sql(`select status from reports where id='${REP}'`) === "actioned");
  await go(A.page, "/admin/reports?status=actioned");
  await press("Reopen"); await reason("acceptance test reopen"); await press("Reopen"); await settle();
  record("M8", "Reopen (with a reason) → open again", sql(`select status from reports where id='${REP}'`) === "open");
  await go(A.page, "/admin/reports");
  await press("Release legal hold"); await reason("acceptance test release"); await press("Release legal hold"); await settle();
  record("M9", "Release legal hold (with a reason)", sql(`select legal_hold::text from reports where id='${REP}'`) === "false");
  { const l = log();
    SEEN.log = true; record("M10", "every action is in the moderation log, in order", l === "legal_hold_on,hide_message,suspend,unsuspend,resolve,reopen,legal_hold_off", l); }
  { const r1 = await T.api.rpc("admin_resolve_report", { p_report: REP, p_status: "dismissed", p_action: "x" });
    const r2 = await T.api.rpc("admin_set_legal_hold", { p_report: REP, p_hold: true, p_note: "x" });
    const r3 = await T.api.from("moderation_log").select("id").limit(1);
    record("M11", "the reporter (a player) cannot resolve, hold or read the moderation log", !!r1.error && !!r2.error && (!!r3.error || r3.data.length === 0) && sql(`select status from reports where id='${REP}'`) === "open",
      `${errOf(r1)} | ${errOf(r2)} | ${errOf(r3) ?? r3.data?.length}`); }
  await shot(A.page, "m-final");
} catch (e) {
  record("X", "test run stopped", false, e.message);
} finally {
  try { await browser?.close(); } catch {}
  // Z0, clean-up, Z1: each step isolated (web_accept_finish.mjs); the clean-up is attempted whatever happens before it
  finishRun({
    retain, count, cleanup, record, nonzero,
    need: ["accounts", "courts", ...(SEEN.deletion ? ["deletion_records"] : []), ...(SEEN.games ? ["games", "players", "messages"] : []), ...(SEEN.report ? ["reports"] : []), ...(SEEN.log ? ["moderation_log"] : [])],
    extra: () => {
      const sw = sql("select count(*) from app_settings where key in ('hide_demo_clubs','require_age_confirmation') and value = 'true'");
      const after = UNRELATED();
      record("U1", "nothing outside this run's fixtures changed: every other club, court, price, block, staff row, booking, payment, account count and setting identical",
        after === UNRELATED_BEFORE, `${UNRELATED_BEFORE} → ${after}`);
      return [sw === "0", `switches on: ${sw}`];
    },
  });
}
const failed = results.filter((r) => !r.pass);
console.log(`\nchecks: ${results.length}, failures: ${failed.length}`);
if (failed.length) { console.log("FAILED: " + failed.map((f) => f.id).join(", ")); exitCode = 1; } else console.log("STAGING WEBSITE ACCEPTANCE OK");
process.exit(exitCode);
