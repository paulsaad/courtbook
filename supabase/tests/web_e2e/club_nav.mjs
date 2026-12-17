// 0.9.0 acceptance blocker (Paul, 15 Dec): the staff top bar offered Overview, Bookings, Money and Reports to the
// platform admin, who is not a club member, and each answered "Not found". Unit tests and the route matrices checked
// doors one by one; nothing checked that every link a person is SHOWN opens for that person. This journey does, in
// Chrome, against the real website build and database (local only, like every journey here):
//   N1 direct access: each of the seven club sections, as every kind of person, gives the expected outcome
//      (anon, player, another club's staff, receptionist, manager, owner, platform admin);
//   N2 navigation: for every person, on every club page they can open, every club-section link shown in the club
//      navigation (the staff top bar and the workspace navigation) is clicked, and must open: never "not found", never
//      a refusal;
//   N3 nobody who is refused a section sees the club's customer data on that answer;
//   N4 (reviewer, 16 Dec) with the membership read (my_clubs) failing for every signed-in user — revoked in this scratch
//      database for the phase, restored after — every link the staff top bar shows is one that person may open (N1's
//      table), it opens, and the bar offers exactly the calendar to members and the desk pages to the platform admin.
// Desktop (1280 px: the top bar and the workspace rail) and phone (390 px: the workspace row and "More sections").
// DISCOVER=1 prints the observed matrix instead of checking it.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { jwt, API_URL, API_DB } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL;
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

// people (their own ids: this journey does not depend on another journey's fixtures)
const ID = (n) => `e2e00000-0000-4000-8000-0000000000${n}`;
const U = { player: ID("c1"), reception: ID("c2"), manager: ID("c3"), owner: ID("c4"), otherstaff: ID("c5"), admin: ID("c6") };
q(`insert into auth.users (id, email) values ${Object.entries(U).map(([k, id]) => `('${id}', 'nav-${k}@e2e.test')`).join(", ")} on conflict do nothing`);
for (const [k, id] of Object.entries(U)) q(`update profiles set name = 'Nav ${k}', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'web' where id = '${id}'`);
q(`update profiles set roles = '{player,admin}' where id = '${U.admin}'`);
const CLUB = q("select id from clubs where slug = 'batroun'");
const OTHER = q("select id from clubs where slug = 'other-club-e2e'");
for (const [k, role] of [["reception", "receptionist"], ["manager", "manager"], ["owner", "owner"]])
  q(`insert into club_staff (club_id, profile_id, role) values ('${CLUB}', '${U[k]}', '${role}') on conflict (club_id, profile_id) do update set role = excluded.role`);
q(`insert into club_staff (club_id, profile_id, role) values ('${OTHER}', '${U.otherstaff}', 'owner') on conflict (club_id, profile_id) do update set role = excluded.role`);
// a customer of the demo club, so a refused answer can be searched for the club's customer data (N3)
const COURT = q(`select id from courts where club_id = '${CLUB}' and active order by sort limit 1`);
const at = (h) => q(`select ((current_date + 11)::timestamp + time '${h}') at time zone 'Asia/Beirut'`);
q(`update profiles set phone = '+96170000777' where id = '${U.player}'`);
// one booking for this player (any free hour on day +11; earlier runs or journeys may hold some)
if (q(`select count(*) from bookings where player_id = '${U.player}' and status = 'confirmed'`) === "0") {
  let booked = false;
  for (const h of [9, 10, 11, 13, 14, 15, 16, 17, 18, 19, 20]) {
    try { q(`select set_config('request.jwt.claim.sub', '${U.player}', false); select t_book_at_desk('${COURT}', '${at(`${h}:00`)}', '${at(`${h + 1}:00`)}', gen_random_uuid())`); booked = true; break; }
    catch (e) { if (!/slot_taken|outside|closed/.test(String(e))) throw e; }
  }
  if (!booked) throw new Error("no free hour for the customer's booking");
}
const SECRET = ["Nav player", "+96170000777", "70 000 777"];

const S = (k, path) => ({ k, path: `/staff/batroun${path}` });
const SECTIONS = [S("overview", "/overview"), S("calendar", ""), S("bookings", "/bookings"), S("money", "/money"), S("payments", "/payments"), S("reports", "/reports"), S("settings", "/settings")];
const PEOPLE = { anon: null, ...U };
// The intended permissions (docs/club/090/SPEC-AND-ACCEPTANCE-DECISIONS-090.md D-A1, OD-3; PortalShell / can()):
//   members by rank: receptionist 1 (no reports, no online payments, no club settings), manager 2 (no online
//   payments), owner 3 (all); a section a member's rank does not open answers with its role ("… are for …");
//   the platform admin is not a member: the 0.8.0 desk pages only (calendar, payments, settings, each read recorded),
//   the member-only workspace pages answer "not found" (route_matrix I3);
//   players and another club's staff: refused; nobody signed in: sent to sign in.
const L = "login", D = "denied", N = "notfound", K = "ok", R = "role";
const EXP = {
  //           overview calendar bookings money payments reports settings
  anon:       [L, L, L, L, L, L, L],
  player:     [N, D, N, N, D, N, D],
  otherstaff: [N, D, N, N, D, N, D],
  reception:  [K, K, K, K, R, R, R],
  manager:    [K, K, K, K, R, K, K],
  owner:      [K, K, K, K, K, K, K],
  admin:      [N, K, N, N, K, N, K],
};
function classify(url, status, text, path) {
  const u = new URL(url);
  if (/This page does not exist, or it is not available to your account|This page could not be found/.test(text)) return N;
  // 16 Dec: the website's error page (a read the page needs failed) is never "opens"
  if (/Couldn.t load this page/.test(text)) return "error";
  if (/^\s*Admins only\./.test(text) || /You are not staff at |Your account is not staff at any club/.test(text)) return D;
  if (/are for managers and owners|are for the club's owner/.test(text)) return R;
  if (u.pathname === "/login") return L;
  if (u.pathname === "/age") return "age";
  if (u.pathname.replace(/\/$/, "") === path.split("?")[0].replace(/\/$/, "")) return status >= 400 ? `http${status}` : K;
  return "gone";
}
async function open(page, path) {
  const res = await page.goto(`${WEB}${path}`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle").catch(() => {});
  const text = await page.locator("body").innerText().catch(() => "");
  return { got: classify(page.url(), res?.status() ?? 0, text, path), text };
}
// the club-section links a person is shown on this page (both navigations; only links into this club's pages)
const NAVS = 'nav[aria-label="Club staff"] a, nav[aria-label="Club sections"] a';
async function shownLinks(page) {
  return page.$$eval(NAVS, (as) => as.filter((a) => {
    const r = a.getBoundingClientRect(); const s = getComputedStyle(a);
    const inClosedDetails = a.closest("details") && !a.closest("details").open;
    return (r.width > 0 && r.height > 0 && s.visibility !== "hidden") || inClosedDetails;
  }).map((a) => a.getAttribute("href")).filter((h) => h && /^\/staff\/batroun(\/|$|\?)/.test(h)));
}

const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
const observed = [];
try {
  for (const [who, id] of Object.entries(PEOPLE)) {
    for (const vp of [{ name: "desktop", width: 1280, height: 900 }, { name: "phone", width: 390, height: 844 }]) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      if (id) await ctx.addCookies(await sessionCookies(id));
      const page = await ctx.newPage(); page.setDefaultTimeout(20000);
      // N1, N3: direct access
      const opened = [];
      for (const [i, s] of SECTIONS.entries()) {
        const { got, text } = await open(page, s.path);
        const leaked = got !== K ? SECRET.filter((x) => text.includes(x)) : [];
        observed.push({ who, vp: vp.name, k: s.k, got, want: EXP[who][i] });
        if (!process.env.DISCOVER) {
          check(got === EXP[who][i], `N1 ${s.k} as ${who} (${vp.name}): ${EXP[who][i]}`, `got ${got} (${page.url().replace(WEB, "")})`);
          check(leaked.length === 0, `N3 ${s.k} as ${who} (${vp.name}): no customer data on a ${got} answer`, `LEAKED ${leaked.join(",")}`);
        }
        if (got === K) opened.push(s.path);
      }
      // N2: every shown club-section link opens, clicked as the person would
      for (const entry of opened) {
        await open(page, entry);
        const hrefs = [...new Set(await shownLinks(page))];
        for (const h of hrefs) {
          await open(page, entry);
          let link = page.locator(`nav[aria-label="Club staff"] a[href="${h}"], nav[aria-label="Club sections"] a[href="${h}"]`).locator("visible=true").first();
          if (!(await link.count())) {   // phone: inside "More sections"
            const more = page.locator('nav[aria-label="Club sections"] details > summary').locator("visible=true").first();
            if (await more.count()) await more.click();
            link = page.locator(`nav[aria-label="Club sections"] a[href="${h}"]`).locator("visible=true").first();
          }
          if (!(await link.count())) { bad(`N2 ${who} (${vp.name}) on ${entry}: the link to ${h} is listed but cannot be clicked`); continue; }
          await Promise.all([page.waitForURL((u) => new URL(u).pathname === h.split("?")[0] || new URL(u).pathname !== new URL(page.url()).pathname, { timeout: 20000 }).catch(() => {}), link.click()]);
          await page.waitForLoadState("networkidle").catch(() => {});
          const text = await page.locator("body").innerText().catch(() => "");
          const got = classify(page.url(), 200, text, h);
          if (process.env.DISCOVER) console.log(`NAV ${who} ${vp.name} ${entry} -> ${h}: ${got}`);
          else check(got === K, `N2 ${who} (${vp.name}) on ${entry}: the shown link ${h} opens`, `got ${got} (${page.url().replace(WEB, "")})`);
        }
      }
      await ctx.close();
    }
  }
  // N4: the membership read fails (desktop: the staff top bar is the desktop bar)
  const keyOf = (h) => SECTIONS.find((s) => s.path === h.split("?")[0].replace(/\/$/, "") || (s.k === "calendar" && h.split("?")[0].replace(/\/$/, "") === "/staff/batroun"))?.k;
  const WANT4 = { reception: ["calendar"], manager: ["calendar"], owner: ["calendar"], admin: ["calendar", "payments", "settings"] };
  if (!process.env.DISCOVER) {
    q("revoke execute on function public.my_clubs() from authenticated, public");
    try {
      for (const who of Object.keys(WANT4)) {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        await ctx.addCookies(await sessionCookies(U[who]));
        const page = await ctx.newPage(); page.setDefaultTimeout(20000);
        let bars = 0;
        for (const entry of ["", "/payments", "/settings"].map((x) => `/staff/batroun${x}`)) {
          const { got } = await open(page, entry);
          if (got !== K) continue;   // e.g. a manager's payments: "You are not staff" while the club list cannot be read
          const hrefs = [...new Set(await page.$$eval('nav[aria-label="Club staff"] a', (as) => as.filter((a) => a.getBoundingClientRect().width > 0)
            .map((a) => a.getAttribute("href")).filter((h) => h && /^\/staff\/batroun(\/|$|\?)/.test(h))))];
          if (!hrefs.length) continue;   // this page kept no staff top bar
          bars++;
          const keys = hrefs.map(keyOf);
          check(JSON.stringify(keys) === JSON.stringify(WANT4[who]), `N4 ${who} on ${entry}, club list unreadable: the bar offers ${WANT4[who].join(", ")}`, `offered ${keys.join(", ")}`);
          for (const [j, h] of hrefs.entries()) {
            const i = SECTIONS.findIndex((s) => s.k === keys[j]);
            check(i >= 0 && EXP[who][i] === K, `N4 ${who} on ${entry}: ${h} is a section ${who} may open`, `N1 says ${EXP[who][i]}`);
            await open(page, entry);
            const link = page.locator(`nav[aria-label="Club staff"] a[href="${h}"]`).locator("visible=true").first();
            await Promise.all([page.waitForURL((u) => new URL(u).pathname === h.split("?")[0] || new URL(u).pathname !== new URL(page.url()).pathname, { timeout: 20000 }).catch(() => {}), link.click()]);
            await page.waitForLoadState("networkidle").catch(() => {});
            const got2 = classify(page.url(), 200, await page.locator("body").innerText().catch(() => ""), h);
            check(got2 === K, `N4 ${who} on ${entry}, club list unreadable: the shown link ${h} opens`, `got ${got2}`);
          }
        }
        check(bars > 0, `N4 ${who}: at least one page drew the staff top bar while the club list was unreadable`, "no page to check");
        await ctx.close();
      }
    } finally {
      q("grant execute on function public.my_clubs() to authenticated");
    }
    check(q("select has_function_privilege('authenticated', 'public.my_clubs()', 'execute')") === "t", "N4 the membership read is restored after the phase");
  }
  if (process.env.DISCOVER) {
    for (const who of Object.keys(PEOPLE)) for (const vp of ["desktop", "phone"])
      console.log(`${who.padEnd(11)} ${vp.padEnd(8)} ${SECTIONS.map((s) => `${s.k}=${observed.find((o) => o.who === who && o.vp === vp && o.k === s.k)?.got}`).join(" ")}`);
  }
} catch (e) {
  bad("journey stopped", String(e?.message ?? e).split("\n").slice(0, 4).join(" "));
} finally {
  await browser.close();
}
console.log(`summary: ${oks} ok, ${fails} FAIL`);
process.exit(fails ? 1 : 0);
