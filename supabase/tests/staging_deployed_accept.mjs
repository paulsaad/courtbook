// Acceptance of the website ACTUALLY DEPLOYED on staging (the courtbook-staging project's staging-web address), in a real
// browser. web_accept tests this branch's website built inside the runner; this tests what Vercel serves.
//   D0  identity: staging-web is at EXPECTED_SHA; Vercel built that commit for courtbook-staging ("Deployment has
//       completed", not skipped by the ignore rule); the address serves the new build (a response only it gives)
//   D1  /api/health answers 200 {"ok":true} (the deployed server reaches its database)
//   D1c the deletion worker route answers an unsigned call with 401 (live, CRON_SECRET set); the worker's heartbeat
//       itself is checked by the workflow's m86_worker_check step with worker_expected, before this script
//   D2  a signed-out visitor sees the demo club's page
//   S*  the staff calendar on a temporary court of the demo club (zz-dep-<run>): sign-in redirect, the day's grid, a walk-in,
//       a player taking an hour while the desk's form is open (refused, told), a move, a block added and removed, a
//       cancellation (gone from the grid, in the List view's cancelled bookings), another club refused, a phone-sized
//       screen
//   P*  a new player's first booking on the same temporary court: signed-out Reserve asks to sign in; 18+ asked once;
//       name and phone asked at the first Reserve (a phone already on another account refused with its reason, P3e);
//       Reserve books it (at the desk) or opens payment (other modes); at the desk, the player cancels it
//   G*  finding players: post a match (approval needed), ask to join (pending), accept (seat + notification), chat (the
//       rules asked once, the message stored once, seen by the organiser), an outsider sees no chat, leave, cancel
//   A*  boundaries: signed out → sign-in for admin pages; a player gets "Admins only." and "You are not staff …"
// KNOWN_GAPS (workflow input known_gaps): names of checks the deployed release is known not to have yet, e.g.
//   "phone_in_use" for 1ae0559 (the phone message comes with the website batch #178). A known gap is reported as KNOWN, not
//   as a pass, and only the named check is excused.
// ORDER (review of #176, 2 Dec): D0–D1 are a PREFLIGHT that reads only. Nothing is written to the staging database before
// every preflight check has passed; a failed preflight stops the run at once, with 0 writes (counted: every write goes
// through write() or account(), and the count is printed and asserted).
// Fixtures belong to THIS run only: accounts dep-<tag>-<run>@courtbook.test (real Supabase Auth accounts, password
// sign-in through @supabase/ssr exactly as web_accept does), the run's OWN visible demo club zz-depj-<run> (pay at the
// club, Beirut, the demo club's rules and prices) with the temporary court zz-dep-<run>, and a hidden club
// zz-dep-<run>, where <run> is unique to the run. Review of #434 (11 Dec): no existing club is written any more (the run
// used to add its court and desk account to the Batroun demo club); every fixture's id is recorded when it is made, the
// clean-up deletes by those ids only, and Z0 first checks that what the run's names select is exactly what it made.
// U1 compares a fingerprint of everything else (clubs, courts, prices, blocks, staff, bookings, payments, accounts,
// settings) taken before the first write with the same after the clean-up. Cleanup selects exactly those names, so it can never touch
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
import { mkdirSync, readFileSync } from "node:fs";
// review of #440 (12 Dec): what the clean-up would remove or modify, from the foreign keys themselves
const COLLATERAL_SQL = readFileSync(new URL("./lib/cleanup_collateral.sql", import.meta.url), "utf8");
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
const COURT_NAME = `zz-dep-${STAMP}`, CLUB_SLUG = `zz-dep-${STAMP}`, JSLUG = `zz-depj-${STAMP}`;
let writes = 0;   // every write to the staging database or its Auth goes through write() or account()
function write(q) { writes++; return sql(q); }
const PW = `T-${randomUUID()}`;
const U = `(select id from auth.users where email like 'dep-%-${STAMP}@courtbook.test')`;   // this run's accounts only
let CLUB = null;                     // the run's own club (made after the preflight)
const TZ = "Asia/Beirut";
// what this run made, by id, recorded as it is made: the clean-up deletes these and what hangs off them, nothing else
const MADE = { clubs: [], courts: [], accounts: [] };
// (an empty list is a uuid nothing has: "x not in (null)" would be null, which filters EVERY row out of a fingerprint)
const ids = (a) => `(${(a.length ? a : ["00000000-0000-0000-0000-000000000000"]).map((x) => `'${x}'`).join(",")})`;
const clubsSel = () => `(select id from clubs where id in ${ids(MADE.clubs)})`;
const courtsSel = () => `(select id from courts where id in ${ids(MADE.courts)} or club_id in ${ids(MADE.clubs)})`;
const accountsSel = () => `(select id from auth.users where id in ${ids(MADE.accounts)})`;
// Z0, before the clean-up: the run's names select exactly what the run recorded (a row the names reach that the run did
// not make, or a made row the names miss, stops the clean-up for review instead of deleting it)
function ownership() {
  const diff = (byName, made) => sql(`select count(*) from (${byName}) n full join (select unnest(array[${made.map((x) => `'${x}'`).join(",")}]::uuid[]) id) m using (id) where n.id is null or m.id is null`);
  return {
    clubs: diff(`select id from clubs where slug in ('${CLUB_SLUG}', '${JSLUG}')`, MADE.clubs),
    courts: diff(`select id from courts where name = '${COURT_NAME}' or club_id in ${ids(MADE.clubs)}`, MADE.courts),
    accounts: diff(`select id from auth.users where email like 'dep-%-${STAMP}@courtbook.test'`, MADE.accounts),
  };
}
// U1: everything this run must not touch
const UNRELATED = () => sql(`select md5(concat_ws('|',
  (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from clubs t where id not in ${ids(MADE.clubs)}),
  (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from courts t where id not in ${ids(MADE.courts)}),
  (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from price_rules t where club_id not in ${ids(MADE.clubs)}),
  (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from blocks t where court_id not in ${ids(MADE.courts)}),
  (select md5(coalesce(string_agg(t::text, ',' order by club_id, profile_id), '')) from club_staff t where club_id not in ${ids(MADE.clubs)} and profile_id not in ${ids(MADE.accounts)}),
  (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from bookings t where court_id not in ${ids(MADE.courts)} and (player_id is null or player_id not in ${ids(MADE.accounts)}) and (created_by is null or created_by not in ${ids(MADE.accounts)})),
  (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from payments t where booking_id is null or booking_id not in (select id from bookings where court_id in ${ids(MADE.courts)} or player_id in ${ids(MADE.accounts)} or created_by in ${ids(MADE.accounts)})),
  (select count(*)::text from auth.users where id not in ${ids(MADE.accounts)}),
  (select md5(coalesce(string_agg(t::text, ',' order by key), '')) from app_settings t)))`);
let UNRELATED_BEFORE = null;
// Campaign IV (WS5, 12 Dec): the ownership check runs AGAIN inside the clean-up's own transaction, after the run's
// clubs, courts, profiles and accounts are locked (a new row pointing at one of them waits), together with a check that
// nothing the deletions or their cascades would reach is a real person's. A failed check raises: nothing is removed.
const REAL_ROWS = (C, K, A) => {
  const G = `(select id from matches where organizer_id in ${A})`, B = `(select id from bookings where court_id in ${K} or club_id in ${C} or player_id in ${A} or created_by in ${A})`;
  return `
      select 'booking ' || b.id || ' at the run''s court or club is a real person''s' p from bookings b where (b.court_id in ${K} or b.club_id in ${C})
        and ((b.player_id is not null and b.player_id not in ${A}) or (b.created_by is not null and b.created_by not in ${A}))
    union all select 'a run account''s booking ' || b.id || ' is at a real court' from bookings b where (b.player_id in ${A} or b.created_by in ${A}) and b.court_id not in ${K}
    union all select 'a real person plays in the run''s game ' || x.match_id from match_players x where x.match_id in ${G} and x.profile_id not in ${A}
    union all select 'a real person''s message in the run''s game ' || x.match_id from match_messages x where x.match_id in ${G} and x.profile_id not in ${A}
    union all select 'a notification to a real person about the run' from notifications x where (x.match_id in ${G} or x.booking_id in ${B} or x.actor_id in ${A}) and x.profile_id not in ${A}
    union all select 'a pending notice to a real person about the run' from notice_outbox x where (x.match_id in ${G} or x.booking_id in ${B}) and x.profile_id not in ${A}
    union all select 'a real person''s hidden or read mark on the run''s game' from (select profile_id, match_id from match_hidden union all select profile_id, match_id from conversation_reads) x
        where x.match_id in ${G} and x.profile_id not in ${A}
    union all select 'a real person''s favourite of the run''s club' from club_favourites x where x.club_id in ${C} and x.profile_id not in ${A}
    union all select 'a real person is staff at the run''s club' from club_staff x where x.club_id in ${C} and x.profile_id not in ${A}
    union all select 'a run account is staff at a real club' from club_staff x where x.profile_id in ${A} and x.club_id not in ${C}
    union all select 'a payment ' || x.id || ' of a real person on the run''s bookings' from payments x where x.booking_id in ${B} and x.profile_id is not null and x.profile_id not in ${A}
    -- review of #440 (12 Dec): reconciled with staging_web_accept.mjs and the foreign-key catalogue (lib/cleanup_collateral.sql
    -- then checks every row the database itself would remove or modify)
    union all select 'a real person''s coaching link to the run''s club' from coach_clubs x where x.club_id in ${C} and x.coach_id not in (select id from coaches where profile_id in ${A})
    union all select 'a desk request at the run''s club or booking was made by a real person' from staff_book_requests x
        where (x.club_id in ${C} or x.booking_id in ${B}) and x.created_by not in ${A}
    union all select 'a report by or handled by a real person about the run' from reports x
        where (x.match_id in ${G} or x.profile_id in ${A} or x.message_id in (select id from match_messages where profile_id in ${A} or match_id in ${G}))
          and ((x.reporter_id is not null and x.reporter_id not in ${A}) or (x.handled_by is not null and x.handled_by not in ${A}))
    union all select 'a real person''s game is attached to the run''s booking' from matches x where x.booking_id in ${B} and x.organizer_id not in ${A}`;
};
function cleanup() {
  const U = accountsSel(), COURTS = courtsSel(), TESTCLUBS = clubsSel();
  const diff = (byName, made) => `(select count(*) from (${byName}) n full join (select unnest(array[${made.map((x) => `'${x}'`).join(",")}]::uuid[]) id) m using (id) where n.id is null or m.id is null)`;
  write(`begin;
    set local lock_timeout = '20s';
    select 1 from clubs where id in ${ids(MADE.clubs)} order by id for update;
    select 1 from courts where id in ${ids(MADE.courts)} order by id for update;
    -- final review (12 Dec): every table deleted from that the database cascades from is locked before the check, so no
    -- real person's row (a notice about the run's booking or game) can be added under it and then deleted by cascade.
    -- The clubs, courts and accounts above are locked first: no new booking or game can reference them meanwhile.
    select 1 from bookings where court_id in ${ids(MADE.courts)} or player_id in ${ids(MADE.accounts)} or created_by in ${ids(MADE.accounts)} order by id for update;
    select 1 from payments where booking_id in (select id from bookings where court_id in ${ids(MADE.courts)} or player_id in ${ids(MADE.accounts)} or created_by in ${ids(MADE.accounts)}) order by id for update;
    select 1 from profiles where id in ${ids(MADE.accounts)} order by id for update;
    select 1 from auth.users where id in ${ids(MADE.accounts)} order by id for update;
    select 1 from matches where organizer_id in ${ids(MADE.accounts)} order by id for update;
    select 1 from match_messages where profile_id in ${ids(MADE.accounts)} or match_id in (select id from matches where organizer_id in ${ids(MADE.accounts)}) order by id for update;
    do $do$ declare why text; begin
      if ${diff(`select id from clubs where slug in ('${CLUB_SLUG}', '${JSLUG}')`, MADE.clubs)} + ${diff(`select id from courts where name = '${COURT_NAME}' or club_id in ${ids(MADE.clubs)}`, MADE.courts)}
         + ${diff(`select id from auth.users where email like 'dep-%-${STAMP}@courtbook.test'`, MADE.accounts)} <> 0 then
        raise exception 'cleanup_ownership: the run''s names no longer select exactly what it made';
      end if;
      select coalesce(string_agg(p, '; '), '') into why from (${REAL_ROWS(ids(MADE.clubs), ids(MADE.courts), ids(MADE.accounts))}) z;
      if why <> '' then raise exception 'cleanup_ownership: %', why; end if;
    end $do$;
    ${COLLATERAL_SQL}
    do $cc$ declare why text; g uuid[] := array(select id from matches where organizer_id in ${U}); bk uuid[]; seeds jsonb; begin
      bk := array(select id from bookings where court_id in ${COURTS} or player_id in ${U} or created_by in ${U});
      -- the rows the deletions below remove explicitly (the same conditions), as primary-key row text
      seeds := jsonb_build_object(
        'notifications', (select coalesce(jsonb_agg(id::text), '[]') from notifications where profile_id in ${U} or actor_id in ${U}),
        'match_messages', (select coalesce(jsonb_agg(id::text), '[]') from match_messages where profile_id in ${U} or match_id = any(g)),
        'match_players', (select coalesce(jsonb_agg(format('(%s,%s)', match_id, profile_id)), '[]') from match_players where profile_id in ${U} or match_id = any(g)),
        'matches', (select coalesce(jsonb_agg(x::text), '[]') from unnest(g) x),
        'player_levels', (select coalesce(jsonb_agg(format('(%s,%s)', profile_id, sport)), '[]') from player_levels where profile_id in ${U}),
        'payments', (select coalesce(jsonb_agg(id::text), '[]') from payments where booking_id = any(bk)),
        'bookings', (select coalesce(jsonb_agg(x::text), '[]') from unnest(bk) x),
        'blocks', (select coalesce(jsonb_agg(id::text), '[]') from blocks where court_id in ${COURTS}),
        'courts', (select coalesce(jsonb_agg(id::text), '[]') from courts where id in ${COURTS} or club_id in ${TESTCLUBS}),
        'price_rules', (select coalesce(jsonb_agg(id::text), '[]') from price_rules where club_id in ${TESTCLUBS}),
        'club_staff', (select coalesce(jsonb_agg(format('(%s,%s)', club_id, profile_id)), '[]') from club_staff where profile_id in ${U} or club_id in ${TESTCLUBS}),
        'clubs', (select coalesce(jsonb_agg(id::text), '[]') from clubs where id in ${TESTCLUBS}),
        'auth.users', (select coalesce(jsonb_agg(id::text), '[]') from auth.users where id in ${ids(MADE.accounts)}),
        'profiles', (select coalesce(jsonb_agg(id::text), '[]') from profiles where id in ${ids(MADE.accounts)}));
      why := pg_temp.cleanup_collateral(seeds, array(select id from auth.users where id in ${ids(MADE.accounts)}), array(select id from clubs where id in ${ids(MADE.clubs)}));
      if why <> '' then raise exception 'cleanup_collateral: %', why; end if;
    end $cc$;
    delete from notifications where profile_id in ${U} or actor_id in ${U};
    delete from match_messages where profile_id in ${U} or match_id in (select id from matches where organizer_id in ${U});
    delete from match_players where profile_id in ${U} or match_id in (select id from matches where organizer_id in ${U});
    delete from matches where organizer_id in ${U};
    delete from player_levels where profile_id in ${U};
    delete from payments where booking_id in (select id from bookings where court_id in ${COURTS} or player_id in ${U} or created_by in ${U});
    delete from bookings where court_id in ${COURTS} or player_id in ${U} or created_by in ${U};
    delete from blocks where court_id in ${COURTS};
    delete from courts where id in ${COURTS};
    delete from price_rules where club_id in ${TESTCLUBS};
    delete from courts where club_id in ${TESTCLUBS};
    delete from club_staff where profile_id in ${U} or club_id in ${TESTCLUBS};
    delete from clubs where id in ${TESTCLUBS};
    delete from auth.users where id in ${ids(MADE.accounts)};
    commit;`);
}
const results = [];
const record = (id, what, pass, detail = "") => { results.push({ id, pass }); console.log(`  ${pass ? "ok  " : "FAIL"}  ${id} ${what}${detail && !pass ? ` — ${String(detail).slice(0, 200)}` : ""}`); };
const KNOWN = new Set((process.env.KNOWN_GAPS ?? "").split(/[ ,]+/).filter(Boolean));
/** A check the deployed release is declared not to have yet: KNOWN when it fails, a pass when it passes. */
const recordGap = (gap, id, what, pass, detail = "") => {
  if (!pass && KNOWN.has(gap)) { results.push({ id, pass: true }); console.log(`  KNOWN ${id} ${what} — declared known gap "${gap}"`); }
  else record(id, what, pass, detail);
};
const withBypass = (h = {}) => (BYPASS ? { ...h, "x-vercel-protection-bypass": BYPASS } : h);

// ---- sessions ------------------------------------------------------------------------------------------------------
async function account(tag, name, o = {}) {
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
  MADE.accounts.push(id);
  if (o.fresh) return { id, email };   // a brand-new player: no name, phone or 18+ answer yet
  write(`update profiles set name = '${name}', age_confirmed_at = now(), age_confirmed_via = 'web'${o.phone ? `, phone = '${o.phone}'` : ""}${o.rules ? ", rules_accepted_at = now()" : ""} where id = '${id}'`);
  if (o.level) write(`insert into player_levels (profile_id, sport, level) values ('${id}', 'padel', ${o.level}) on conflict do nothing`);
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

const bye = () => { try { if (writes && Object.values(ownership()).every((n) => n === "0")) cleanup(); } finally { process.exit(130); } };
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
  // D1c (5 Dec, G2 reopened): the deletion-retry route is live on this deployment and has its secret. An unsigned GET is
  // refused before anything runs (401); 503 not_configured means scheduled runs would do nothing. Reads only.
  const retry = await fetch(`${WEB}/api/internal/deletions/retry`, { headers: withBypass(), redirect: "manual" });
  const rb = await retry.json().catch(() => null);
  record("D1c", "the deletion worker route refuses an unsigned call with 401 (route live, secret set)", retry.status === 401 && rb?.error === "unauthorized", `HTTP ${retry.status} ${JSON.stringify(rb)}`);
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
  // fixtures: first the fingerprint of everything else, then the run's own visible demo club (shown while
  // hide_demo_clubs is off, as on staging), with its court and prices, and its desk account
  UNRELATED_BEFORE = UNRELATED();
  write(`insert into clubs (name, slug, timezone, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes, is_demo, payment_mode, active)
       values ('ZZ dep club ${STAMP} (temporary)', '${JSLUG}', '${TZ}', 30, 6, '08:00', '23:00', 60, 180, true, 'at_desk', true)`);
  CLUB = sql(`select id from clubs where slug = '${JSLUG}'`); MADE.clubs.push(CLUB);
  write(`insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label)
       values ('${CLUB}', null, 127, '08:00', '17:00', 20, 'off-peak'), ('${CLUB}', null, 127, '17:00', '23:00', 30, 'peak')`);
  write(`insert into courts (club_id, name, sport, surface, sort) values ('${CLUB}', '${COURT_NAME}', 'padel', 'test', 1)`);
  const COURT = sql(`select id from courts where club_id = '${CLUB}' and name = '${COURT_NAME}'`); MADE.courts.push(COURT);
  write(`insert into clubs (name, slug, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes)
       values ('zz dep other ${STAMP}', '${CLUB_SLUG}', 30, 6, '08:00', '23:00', 60, 120)`);
  MADE.clubs.push(sql(`select id from clubs where slug = '${CLUB_SLUG}'`));
  await anon.page.goto(`${WEB}/club/${JSLUG}`, settled);
  const clubName = sql(`select name from clubs where id = '${CLUB}'`);
  record("D2", "signed out: the run's demo club's page is served", await anon.page.getByText(clubName).first().isVisible().catch(() => false));
  const staff = await account("desk", "zz dep desk"), player = await account("player", "zz dep player");
  write(`insert into club_staff (club_id, profile_id) values ('${CLUB}', '${staff.id}')`);
  // LOCAL rehearsal controls only (staging_deployed_local.sh): a planted defect the end checks must catch
  if (MODE === "local" && process.env.DEP_PLANT === "stray")   // a row the run's names reach but the run did not make → Z0
    sql(`insert into courts (club_id, name, sport, surface, sort) select id, '${COURT_NAME}', 'padel', 'test', 999 from clubs where slug = 'batroun'`);
  if (MODE === "local" && process.env.DEP_PLANT === "touch")   // a change to an existing club during the run → U1
    sql(`update clubs set name = name || ' (touched)' where slug = 'batroun'`);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + 5 * 86400e3));
  const cal = `${WEB}/staff/${JSLUG}?date=${day}`;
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
  const waitFor = async (fn, ms = 15000) => { for (let i = 0; i < ms / 250 && !fn(); i++) await new Promise((r) => setTimeout(r, 250)); return fn(); };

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
  await page.getByRole("button", { name: new RegExp(`^zz dep walk-in, .*, ${COURT_NAME}$`) }).first().click();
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
  await page.getByRole("button", { name: new RegExp(`^zz dep repair, .*, ${COURT_NAME}, blocked$`) }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove block" }).click();
  record("S5b", "removing it deletes it", await waitFor(() => blocks() === "0"));
  // S6 cancel
  await page.goto(cal, settled); await grid.waitFor();
  await page.getByRole("button", { name: new RegExp(`^zz dep walk-in, .*, ${COURT_NAME}$`) }).first().click();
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

  // ---- P: a new player's first booking (on this run's court; a day later, so the staff windows do not matter) -------
  const rnd = () => String(100000 + Math.floor(Math.random() * 899999));
  const deskPhone = `+96176${rnd()}`, ownPhone = `+96178${rnd()}`;
  write(`update profiles set phone = '${deskPhone}' where id = '${staff.id}'`);   // a number already on another account
  const fresh = await account("new", "", { fresh: true });
  const pday = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + 6 * 86400e3));
  const clubDay = `${WEB}/club/${JSLUG}?date=${pday}`;
  const anon2 = await context({ width: 1280, height: 900 });
  await anon2.page.goto(clubDay, settled);
  const freeP = await anon2.page.getByRole("button", { name: new RegExp(`^${COURT_NAME}, \\d\\d:\\d\\d, free$`) }).evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  const pickL = freeP.find((l) => / (1[0-6]):\d\d, free$/.test(l)) ?? freeP[0];
  if (!pickL) throw new Error("no free time on the temporary court for the player");
  const pickT = /, (\d\d:\d\d), free$/.exec(pickL)[1];
  async function sheetFor(p) {
    const cell = p.getByRole("button", { name: pickL });
    for (let i = 0; i < 4; i++) { await cell.click(); if (await p.getByRole("dialog", { name: "Book this time" }).waitFor({ timeout: 3000 }).then(() => true, () => false)) return p.getByRole("dialog", { name: "Book this time" }); }
    throw new Error("the booking sheet did not open");
  }
  await (await sheetFor(anon2.page)).getByRole("button", { name: "Sign in to reserve" }).click();
  await anon2.page.waitForURL((u) => u.pathname === "/login", { timeout: 20000 }).catch(() => {});
  record("P1", "signed out: Reserve asks to sign in and will come back to that time",
    new URL(anon2.page.url()).pathname === "/login" && (new URL(anon2.page.url()).searchParams.get("next") ?? "").startsWith(`/club/${JSLUG}?at=`), anon2.page.url());
  await anon2.ctx.close();
  const pl = await context({ width: 1280, height: 900 }, fresh);
  const pp = pl.page;
  await pp.goto(clubDay, settled);
  await pp.waitForURL((u) => u.pathname === "/age", { timeout: 20000 }).catch(() => {});
  record("P2a", "a new player is asked to confirm 18+ first", new URL(pp.url()).pathname === "/age", pp.url());
  await pp.getByRole("button", { name: "Yes, I am 18 or over" }).click();
  await pp.waitForURL((u) => u.pathname === `/club/${JSLUG}`, { timeout: 20000 }).catch(() => {});
  record("P2b", "the answer is stored (web) and the player returns to the club",
    sql(`select age_confirmed_via from profiles where id = '${fresh.id}'`) === "web" && new URL(pp.url()).pathname === `/club/${JSLUG}`);
  await pp.goto(clubDay, settled);
  const reserveBtn = (sh) => sh.getByRole("button", { name: /^Reserve/ });
  await reserveBtn(await sheetFor(pp)).click();
  await pp.waitForURL((u) => u.pathname === "/details", { timeout: 20000 }).catch(() => {});
  record("P3a", "the first Reserve asks for a name and contact phone; nothing booked yet",
    new URL(pp.url()).pathname === "/details" && sql(`select count(*) from bookings where player_id = '${fresh.id}'`) === "0", pp.url());
  await pp.getByLabel("Name").fill("zz dep new player");
  await pp.getByLabel("Contact phone").fill(deskPhone);
  await pp.getByRole("button", { name: "Save and continue" }).click();
  const inUse = await pp.getByText(/^This phone number is already on another (?:MatchSlot|CourtBook) account\. Enter a different number\.$/).waitFor({ timeout: 15000 }).then(() => true, () => false);
  recordGap("phone_in_use", "P3e", "a phone already on another account is refused with its reason", inUse);
  record("P3f", "and nothing is saved", sql(`select coalesce(phone, '-') from profiles where id = '${fresh.id}'`) === "-");
  await pp.getByLabel("Contact phone").fill(ownPhone);
  await pp.getByRole("button", { name: "Save and continue" }).click();
  await pp.waitForURL((u) => u.pathname === `/club/${JSLUG}`, { timeout: 20000 }).catch(() => {});
  record("P3c", "the player's own number is saved and they return to the club", sql(`select phone from profiles where id = '${fresh.id}'`) === ownPhone, sql(`select coalesce(phone, '-') from profiles where id = '${fresh.id}'`));
  const sh = pp.getByRole("dialog", { name: "Book this time" });
  if (!(await sh.waitFor({ timeout: 10000 }).then(() => true, () => false))) await sheetFor(pp);
  await reserveBtn(pp.getByRole("dialog", { name: "Book this time" })).click();
  await pp.waitForURL((u) => /^\/(bookings|pay)\/[0-9a-f-]{36}$/.test(u.pathname), { timeout: 20000 }).catch(() => {});
  const m = /^\/(bookings|pay)\/([0-9a-f-]{36})$/.exec(new URL(pp.url()).pathname);
  const row = sql(`select coalesce(string_agg(status::text, ','), '-') from bookings where player_id = '${fresh.id}' and court_id = '${COURT}' and start_at = '${sql(`select ((date '${pday}' + time '${pickT}') at time zone '${TZ}')::text`)}'`);
  record("P4", `Reserve books ${pickT} on the temporary court (${m?.[1] === "pay" ? "payment opened; the hold is pending" : "at the desk: confirmed"})`,
    !!m && ((m[1] === "bookings" && row === "confirmed") || (m[1] === "pay" && row === "pending")), `${pp.url()} ${row}`);
  if (m?.[1] === "bookings") {
    await pp.goto(`${WEB}/bookings/${m[2]}`, settled);
    await pp.getByRole("button", { name: "Cancel booking" }).click();
    await pp.getByRole("button", { name: "Yes, cancel" }).click();
    record("P5", "the player cancels it", await waitFor(() => sql(`select status from bookings where id = '${m[2]}'`) === "cancelled"));
  }
  // ---- A: boundaries ---------------------------------------------------------------------------------------------
  await pp.goto(`${WEB}/staff/${JSLUG}`, settled);
  record("A1", "a player opening the staff calendar: \"You are not staff …\"", await pp.getByText(/You are not staff at /).count() > 0);
  await pp.goto(`${WEB}/admin`, settled);
  record("A2", "a player opening /admin: \"Admins only.\"", await pp.getByText("Admins only.").count() > 0);
  await pl.ctx.close();
  const anon3 = await context({ width: 1280, height: 900 });
  await anon3.page.goto(`${WEB}/admin`, settled);
  await anon3.page.waitForURL((u) => u.pathname === "/login", { timeout: 20000 }).catch(() => {});
  record("A3", "signed out: /admin sends to sign in", new URL(anon3.page.url()).pathname === "/login", anon3.page.url());
  await anon3.ctx.close();

  // ---- G: finding players and chat -------------------------------------------------------------------------------
  const org = await account("org", "zz dep organiser", { rules: true, level: 4 });
  const joiner = await account("join", "zz dep joiner", { level: 4 });
  const outsider = await account("out", "zz dep outsider", { level: 4 });
  const gday = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + 7 * 86400e3));
  const note = `zz dep ${STAMP}`;
  const o = await context({ width: 1280, height: 900 }, org);
  await o.page.goto(`${WEB}/club/${JSLUG}/matches`, settled);
  for (let i = 0; i < 4 && !(await o.page.locator("form").count()); i++) { await o.page.getByRole("button", { name: /^Post a (game|match)$/ }).click(); await o.page.waitForTimeout(500); }
  const form = o.page.locator("form");
  await form.getByRole("button", { name: "Padel" }).click();
  await form.getByLabel("Date").fill(gday);
  await form.getByLabel("Start time").fill("18:00");
  await form.getByRole("button", { name: "I approve each player" }).click();
  await form.getByPlaceholder(/Note \(optional\)/).fill(note);
  await form.getByRole("button", { name: "Post" }).click();
  await o.page.waitForURL((u) => /^\/matches\/[0-9a-f-]{36}$/.test(u.pathname), { timeout: 20000 }).catch(() => {});
  const M = /^\/matches\/([0-9a-f-]{36})$/.exec(new URL(o.page.url()).pathname)?.[1];
  record("G1", "an organiser posts a match (approval needed)", !!M && sql(`select join_mode || ' ' || status from matches where id = '${M}' and organizer_id = '${org.id}'`) === "approval open");
  if (!M) throw new Error("no match posted");
  const seat = () => sql(`select coalesce((select status::text from match_players where match_id = '${M}' and profile_id = '${joiner.id}'), '-')`);
  const clickUntil = async (pg, loc, done) => { for (let i = 0; i < 4; i++) { await loc.click(); for (let j = 0; j < 12; j++) { if (done()) return true; await pg.waitForTimeout(250); } } return false; };
  const j = await context({ width: 1280, height: 900 }, joiner);
  await j.page.goto(`${WEB}/matches/${M}`, settled);
  await clickUntil(j.page, j.page.getByRole("button", { name: "Ask to join" }), () => seat() !== "-");
  record("G2", "another player asks to join: a pending request, not a seat", seat() === "pending", seat());
  await o.page.goto(`${WEB}/matches/${M}`, settled);
  await clickUntil(o.page, o.page.getByRole("button", { name: "Accept" }), () => seat() === "accepted");
  record("G3", "the organiser accepts: a seat, and the player is told",
    seat() === "accepted" && sql(`select count(*) from notifications where profile_id = '${joiner.id}' and match_id = '${M}' and kind = 'join_accepted'`) === "1");
  const text = `zz dep chat ${STAMP}`;
  await j.page.goto(`${WEB}/matches/${M}`, settled);
  await j.page.getByLabel("Message", { exact: true }).fill(text);
  await j.page.getByRole("button", { name: "Send" }).click();
  const rulesAgree = j.page.getByRole("button", { name: "I agree" });
  const asked = await rulesAgree.waitFor({ timeout: 8000 }).then(() => true, () => false);
  if (asked) await rulesAgree.click();
  const sent = () => sql(`select count(*) from match_messages where match_id = '${M}' and profile_id = '${joiner.id}' and body = '${text}'`);
  record("G4", "the first message asks for the community rules once, then is stored once", asked && (await waitFor(() => sent() === "1")));
  await o.page.goto(`${WEB}/matches/${M}`, settled);
  record("G5", "the organiser sees it", await o.page.getByText(text).count() > 0);
  const x = await context({ width: 1280, height: 900 }, outsider);
  await x.page.goto(`${WEB}/matches/${M}`, settled);
  record("G6", "a player outside the match sees no chat text and has no message box",
    await x.page.getByText(text).count() === 0 && await x.page.getByLabel("Message", { exact: true }).count() === 0);
  await x.ctx.close();
  await j.page.goto(`${WEB}/matches/${M}`, settled);
  await clickUntil(j.page, j.page.getByRole("button", { name: "Leave" }), () => seat() !== "accepted");
  record("G7", "the player leaves", seat() !== "accepted");
  await j.ctx.close();
  await o.page.goto(`${WEB}/matches/${M}`, settled);
  const manage = o.page.getByRole("button", { name: /^Manage (game|match) ▾$/ });
  if (await manage.count()) await manage.click();
  o.page.once("dialog", (d) => d.accept());
  await clickUntil(o.page, o.page.getByRole("button", { name: /^Cancel the (game|match)$/ }).first(), () => sql(`select status from matches where id = '${M}'`) === "cancelled");
  record("G8", "the organiser cancels the match", sql(`select status from matches where id = '${M}'`) === "cancelled");
  await o.ctx.close();
} catch (e) {
  record("X", "the acceptance stopped", false, String(e?.message ?? e).split("\n")[0]);
  try { await current?.screenshot({ path: `${SHOTS}/stopped.png` }); } catch { /* gone */ }
} finally {
  try { await browser?.close(); } catch { /* closed */ }
  try {
    if (writes) {
      const own = ownership();
      record("Z0", "before the clean-up: the run's names select exactly the clubs, courts and accounts it recorded making",
        Object.values(own).every((n) => n === "0"), JSON.stringify(own));
      if (Object.values(own).every((n) => n === "0")) cleanup();
      if (UNRELATED_BEFORE) { const after = UNRELATED(); record("U1", "nothing outside this run's fixtures changed (every other club, court, price, block, staff row, booking, payment, account count, setting)", after === UNRELATED_BEFORE, `${UNRELATED_BEFORE} → ${after}`); }
    }
    const left = sql(`select (select count(*) from auth.users where email like 'dep-%-${STAMP}@courtbook.test') + (select count(*) from courts where name = '${COURT_NAME}') + (select count(*) from clubs where slug in ('${CLUB_SLUG}', '${JSLUG}')) + (select count(*) from matches where note = 'zz dep ${STAMP}')`);
    record("Z1", "every fixture is removed", left === "0", left);
  } catch (e) { record("Z1", "every fixture is removed", false, String(e.message)); }
}
const failed = results.filter((r) => !r.pass);
console.log(`summary: ${results.length - failed.length} ok, ${failed.length} FAIL`);
console.log(failed.length ? `DEPLOYED ACCEPTANCE: FAIL (${failed.map((r) => r.id).join(" ")})` : "DEPLOYED ACCEPTANCE: PASS");
process.exit(failed.length ? 1 : 0);
