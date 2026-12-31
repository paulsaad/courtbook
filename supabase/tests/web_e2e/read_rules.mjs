// Read rules on the website (0.8.0 plan §2.2 and §2.4), driven in Chrome through the real website build and database API
// (see run.sh). Each step acts through the page and checks the database.
//   R0  the game page knows the organiser's unread join request (its row carries the "New" mark): the checks below are not vacuous
//   R1  opening the game page with that request row below the fold marks nothing, however long (W2 removed)
//   R2  scrolling the row into view marks exactly that version, with provenance web-game
//   R3  the Bell page marks only the rows that were on screen (W1 removed); scrolling marks the rest
//   R4  a notice refreshed in place after the page was shown is not marked by the old version's row (R1 of §2.3)
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { jwt, API_URL, API_DB } from "../api/lib.mjs";
import { createServerClient } from "@supabase/ssr";

const { chromium } = createRequire(import.meta.url)(`${process.env.PW_MODULE}/playwright-core`);
const WEB = process.env.WEB_URL;
const RO = "e2e00000-0000-4000-8000-000000000020", RJ = "e2e00000-0000-4000-8000-000000000021", RB = "e2e00000-0000-4000-8000-000000000022";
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
const settled = { waitUntil: "networkidle" };
let current = null;
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
async function as(sub, viewport) {
  const ctx = await browser.newContext({ viewport });
  await ctx.addCookies(await sessionCookies(sub));
  const p = await ctx.newPage(); p.setDefaultTimeout(15000); current = p;
  return p;
}

try {
  // fixtures: an organiser, a joiner and a Bell reader of their own (no other journey uses them)
  q(`insert into auth.users (id, email) values ('${RO}', 'rro@e2e.test'), ('${RJ}', 'rrj@e2e.test'), ('${RB}', 'rrb@e2e.test') on conflict do nothing`);
  q(`update profiles set name = 'Rita Organiser', phone = '+96171000020' where id = '${RO}';
     update profiles set name = 'Jo Joiner', phone = '+96171000021' where id = '${RJ}';
     update profiles set name = 'Bea Bell', phone = '+96171000022' where id = '${RB}';
     select set_config('request.jwt.claim.sub', id::text, false), confirm_age(true, 'web'), set_player_level('padel', 4)
       from unnest(array['${RO}', '${RJ}', '${RB}']::uuid[]) id;
     select set_config('request.jwt.claim.sub', '', false)`);
  const M = q(`insert into matches (club_id, sport, organizer_id, start_at, end_at, players_needed, status, join_mode, note)
    select id, 'padel', '${RO}', now() + interval '6 days', now() + interval '6 days 90 minutes', 3, 'open', 'approval', 'E2E read rules'
    from clubs where slug = 'batroun' returning id`).split("\n")[0];
  q(`select set_config('request.jwt.claim.sub', '${RJ}', false), join_match('${M}'); select set_config('request.jwt.claim.sub', '', false)`);
  const [JR, JRrev] = q(`select id || '|' || rev from notifications where profile_id = '${RO}' and match_id = '${M}' and kind = 'join_request' and actor_id = '${RJ}'`).split("|");
  if (!JR) throw new Error("fixture: the join request notice was not created");
  const readAt = (id) => q(`select coalesce(read_at::text, 'unread') from notifications where id = '${id}'`);

  // ---- R0–R2 game page --------------------------------------------------------------------------------------------
  const o = await as(RO, { width: 390, height: 420 });
  await o.goto(`${WEB}/matches/${M}`, settled);
  const row = o.locator(`[data-seen-zone="request:${RJ}"]`);
  await row.waitFor({ state: "attached" });
  check(await row.getAttribute("data-seen-new") === "true", "R0 the page shows the organiser's unread join request as New on its row");
  const top = await row.evaluate((el) => el.getBoundingClientRect().top);
  check(top > 420, "R0b the request row starts below the fold (the setup for R1)", `top ${top}`);
  await o.waitForTimeout(3000);
  check(readAt(JR) === "unread", "R1 opening the game page with the request row off screen marks nothing (3 s; W2 removed)");
  await row.scrollIntoViewIfNeeded();
  let marked = false;
  for (let i = 0; i < 20 && !marked; i++) { await o.waitForTimeout(250); marked = readAt(JR) !== "unread"; }
  check(marked, "R2 the row scrolled into view for about a second: the join request is marked read");
  check(q(`select rev from notifications where id = '${JR}'`) === JRrev, "R2b the version marked is the one shown");
  check(q(`select string_agg(via, ',') from notice_read_audit where notice_id = '${JR}'`) === "web-game", "R2c provenance recorded: web-game, once");

  // ---- R3 Bell page -----------------------------------------------------------------------------------------------
  q(`insert into notifications (profile_id, kind, body, created_at)
     select '${RB}', 'support', 'Bell notice ' || g, now() - (g || ' minutes')::interval from generate_series(1, 30) g`);
  const b = await as(RB, { width: 390, height: 700 });
  await b.goto(`${WEB}/notifications`, settled);
  await b.locator("[data-seen-zone]").first().waitFor({ state: "attached" });
  await b.waitForTimeout(2500);
  const onScreen = await b.evaluate(() => [...document.querySelectorAll("[data-seen-zone^='row:']")]
    .filter((el) => { const r = el.getBoundingClientRect(); const seen = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0); return seen >= r.height / 2; })
    .map((el) => el.getAttribute("data-seen-zone").slice(4)).sort());
  const readNow = q(`select coalesce(string_agg(id::text, ',' order by id), '') from notifications where profile_id = '${RB}' and read_at is not null`).split(",").filter(Boolean).sort();
  check(onScreen.length > 0 && onScreen.length < 30, "R3a only part of the 30 rows fits on screen (the setup)", `${onScreen.length} on screen`);
  check(JSON.stringify(readNow) === JSON.stringify(onScreen), "R3b opening the Bell marks exactly the rows on screen, none below the fold (W1 removed)",
    `${readNow.length} read, ${onScreen.length} on screen`);
  check(q(`select count(*) from notice_read_audit where profile_id = '${RB}' and via <> 'web-bell'`) === "0", "R3c every Bell mark is recorded as web-bell");
  for (let i = 0; i < 12; i++) { await b.mouse.wheel(0, 350); await b.waitForTimeout(1300); }
  check(q(`select count(*) from notifications where profile_id = '${RB}' and read_at is null`) === "0", "R3d scrolling through the list marks the rest, each once seen");

  // ---- R4 a refreshed version is not marked by the old row ------------------------------------------------------
  const OLD = q(`insert into notifications (profile_id, kind, body, created_at) values ('${RB}', 'support', 'Oldest notice', now() - interval '2 days') returning id`).split("\n")[0];
  await b.goto(`${WEB}/notifications`, settled);
  await b.locator(`[data-seen-zone="row:${OLD}"]`).waitFor({ state: "attached" });
  q(`update notifications set rev = rev + 1, body = 'Oldest notice (updated)' where id = '${OLD}'`);
  await b.locator(`[data-seen-zone="row:${OLD}"]`).scrollIntoViewIfNeeded();
  await b.waitForTimeout(2500);
  check(readAt(OLD) === "unread", "R4 the row showed version 1; version 2 arrived meanwhile: it stays unread (never cleared by the older version)");
  await b.reload(settled);
  await b.locator(`[data-seen-zone="row:${OLD}"]`).scrollIntoViewIfNeeded();
  let marked4 = false;
  for (let i = 0; i < 20 && !marked4; i++) { await b.waitForTimeout(250); marked4 = readAt(OLD) !== "unread"; }
  check(marked4, "R4b shown again with version 2, it is marked");
} catch (e) {
  bad("journey stopped", String(e?.message ?? e).split("\n").slice(0, 4).join(" "));
  const shot = process.env.E2E_SHOT ?? "/tmp/courtbook-api/e2e-failure.png";
  try { await current?.screenshot({ path: shot }); console.log(`     screenshot: ${shot}; url ${current?.url()}`); } catch { /* the page is gone */ }
} finally {
  await browser.close();
}
console.log(`summary: ${oks} ok, ${fails} FAIL`);
process.exit(fails ? 1 : 0);
