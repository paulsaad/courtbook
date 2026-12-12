// LOCAL rehearsal of staging_deployed_accept.mjs's clean-up (Campaign IV, WS5, 12 Dec), without a browser: the script's
// OWN clean-up code (read from the file, not copied: ownership, REAL_ROWS, cleanup) runs on a scratch copy of
// courtbook_test, with what one run makes (its club, court, two accounts, a booking, a game).
//   D1 a real person's row the clean-up (or a cascade) would reach stops it before anything is removed, named — a
//      booking at the run's court, a player in its game, a message, a notification, a pending notice, a hidden mark,
//      a favourite of its club, a staff row there; and a run account's staff row at a real club
//   D2 a look-alike the run's names reach but the run did not make: refused inside the transaction
//   D3 interrupted after its checks, while deleting (connection killed): nothing removed; the retry removes everything
//   D4 the clean-up of a clean run: everything it made is gone, nothing else changed
//   CONTROL=nocheck  the in-transaction real-person check removed → every D1 must FAIL
//   node supabase/tests/deployed_accept_cleanup_local.mjs     (PSQL="sudo -u postgres psql"; needs courtbook_test)
import { execFileSync, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { snapshot, collateralDiff, changedRows } from "./lib/cleanup_diff.mjs";
const P = (process.env.PSQL ?? "psql").split(" ");
const SCRATCH = "dep_cleanup_rehearsal";
const psql = (db, q) => execFileSync(P[0], [...P.slice(1), "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-d", db, "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
psql("postgres", `drop database if exists ${SCRATCH}`); psql("postgres", `create database ${SCRATCH} template ${process.env.TEMPLATE ?? "courtbook_test"}`);
const sql = (q) => psql(SCRATCH, q);
let n = 0, fails = 0;
const chk = (what, pass, detail = "") => { n++; if (!pass) fails++; console.log(`${pass ? "ok  " : "FAIL"} ${what}${detail && !pass ? ` — ${detail}` : ""}`); };
try {
  const src = readFileSync(new URL("./staging_deployed_accept.mjs", import.meta.url), "utf8");
  const grab = (re) => { const m = src.match(re); if (!m) throw new Error(`not found in the script: ${re}`); return m[0]; };
  const block = [grab(/const ids = \(a\) => [^\n]+/), grab(/const clubsSel = [\s\S]*?\nconst accountsSel = [^\n]+/),
    grab(/function ownership\(\) \{[\s\S]*?\n\}/), grab(/const REAL_ROWS = [\s\S]*?\nfunction cleanup\(\) \{[\s\S]*?\n\}/)].join("\n")
    // CONTROL=nocheck: the real-person check answers nothing (the 7eddb991 clean-up had none) → every D1 must FAIL
    .replace(/const REAL_ROWS = \(C, K, A\) => \{/, (m) => (process.env.CONTROL === "nocheck" ? `${m} return "select null::text p where false";` : m));
  const run = (tag) => {   // what one run makes, recorded in its MADE
    const STAMP = `rh${tag}`; const COURT_NAME = `zz-dep-${STAMP}`, CLUB_SLUG = `zz-dep-${STAMP}`, JSLUG = `zz-depj-${STAMP}`;
    const MADE = { clubs: [], courts: [], accounts: [] };
    const c = sql(`insert into clubs (name, slug, is_demo, active) values ('ZZ dep ${tag}', '${CLUB_SLUG}', true, true) returning id`); MADE.clubs.push(c);
    const k = sql(`insert into courts (club_id, name, sport, surface, sort) values ('${c}', '${COURT_NAME}', 'padel', 'test', 1) returning id`); MADE.courts.push(k);
    const a = sql(`insert into auth.users (id, email) values (gen_random_uuid(), 'dep-p-${STAMP}@courtbook.test') returning id`); MADE.accounts.push(a);
    const o = sql(`insert into auth.users (id, email) values (gen_random_uuid(), 'dep-o-${STAMP}@courtbook.test') returning id`); MADE.accounts.push(o);
    sql(`insert into club_staff (club_id, profile_id) values ('${c}', '${o}')`);
    const at = (d, h) => sql(`select ((((now() at time zone 'Asia/Beirut')::date + ${d}) + time '${h}') at time zone 'Asia/Beirut')`);
    sql(`set session_replication_role = replica; insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source) values ('${c}', '${k}', '${a}', '${at(4, "10:00")}', '${at(4, "11:00")}', 'confirmed', 'app')`);
    const g = sql(`set session_replication_role = replica; insert into matches (organizer_id, sport, start_at, status) values ('${a}', 'padel', '${at(5, "10:00")}', 'open') returning id`);
    const write = sql;
    // CONTROL=nocollateral: the catalogue check answers nothing → D5 must FAIL (a real row modified by SET NULL)
    const COLLATERAL_SQL = readFileSync(new URL("./lib/cleanup_collateral.sql", import.meta.url), "utf8")
      .replace("  return out;\nend $f$;", process.env.CONTROL === "nocollateral" ? "  return '';\nend $f$;" : "  return out;\nend $f$;");
    const F = new Function("sql", "write", "MADE", "STAMP", "COURT_NAME", "CLUB_SLUG", "JSLUG", "COLLATERAL_SQL", `${block}\nreturn { cleanup, ownership };`)(sql, write, MADE, STAMP, COURT_NAME, CLUB_SLUG, JSLUG, COLLATERAL_SQL);
    return { ...F, c, k, a, o, g, at, STAMP };
  };
  const REAL = sql("insert into auth.users (id, email) values (gen_random_uuid(), 'real.person@example.org') returning id");
  const BAT = sql("select id from clubs where slug = 'batroun'");
  const all = () => sql("select md5(concat_ws('|', (select count(*) from clubs), (select count(*) from courts), (select count(*) from bookings), (select count(*) from auth.users), (select count(*) from club_staff), (select count(*) from matches), (select count(*) from notifications)))");
  const gone = (R) => sql(`select (select count(*) from clubs where id = '${R.c}') + (select count(*) from courts where id = '${R.k}') + (select count(*) from auth.users where id in ('${R.a}', '${R.o}')) + (select count(*) from matches where id = '${R.g}')`);
  const fp = () => sql(`select md5(concat_ws('|', (select md5(string_agg(t::text, ',' order by id)) from clubs t where slug not like 'zz-dep%'),
    (select md5(string_agg(t::text, ',' order by id)) from bookings t where court_id not in (select id from courts where name like 'zz-dep-%')),
    (select count(*) from auth.users where email not like 'dep-%')))`);
  const R = run("1"); const B = sql(`select id from bookings where player_id = '${R.a}'`);
  const real = [
    ["a real person's booking at the run's court", `insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source) values ('${R.c}', '${R.k}', '${REAL}', '${R.at(6, "10:00")}', '${R.at(6, "11:00")}', 'confirmed', 'app')`, `delete from bookings where player_id = '${REAL}'`, "is a real person's"],
    ["a real person in the run's game", `insert into match_players (match_id, profile_id) values ('${R.g}', '${REAL}')`, `delete from match_players where profile_id = '${REAL}'`, "plays in the run's game"],
    ["a real person's message in the run's game", `insert into match_messages (match_id, profile_id, body, seq) values ('${R.g}', '${REAL}', 'hi', 1)`, `delete from match_messages where profile_id = '${REAL}'`, "message in the run's game"],
    ["a notification to a real person about the run's booking", `insert into notifications (profile_id, kind, booking_id, body) values ('${REAL}', 'booking', '${B}', 'x')`, `delete from notifications where profile_id = '${REAL}'`, "a notification to a real person"],
    ["a pending notice to a real person about the run's game", `insert into notice_outbox (source, profile_id, match_id, kind, body) values ('notice', '${REAL}', '${R.g}', 'x', 'x')`, `delete from notice_outbox where profile_id = '${REAL}'`, "a pending notice to a real person"],
    ["a real person's hidden mark on the run's game", `insert into match_hidden (profile_id, match_id) values ('${REAL}', '${R.g}')`, `delete from match_hidden where profile_id = '${REAL}'`, "hidden or read mark"],
    ["a real person's favourite of the run's club", `insert into club_favourites (profile_id, club_id) values ('${REAL}', '${R.c}')`, `delete from club_favourites where profile_id = '${REAL}'`, "favourite of the run's club"],
    ["a real person on the run's club staff", `insert into club_staff (club_id, profile_id) values ('${R.c}', '${REAL}')`, `delete from club_staff where profile_id = '${REAL}'`, "a real person is staff at the run's club"],
    // review of #440 (12 Dec): the protections web_accept had and deployed_accept lacked, each planted
    ["a real person's coaching link to the run's club", `with c as (insert into coaches (profile_id) values ('${REAL}') returning id) insert into coach_clubs (coach_id, club_id) select id, '${R.c}' from c`,
      `delete from coach_clubs where club_id = '${R.c}'; delete from coaches where profile_id = '${REAL}'`, "coaching link"],
    ["a real person's desk request at the run's club", `insert into staff_book_requests (club_id, request_id, created_by, payload_sha256, requested_start) values ('${R.c}', gen_random_uuid(), '${REAL}', decode(repeat('00', 32), 'hex'), now())`,
      `delete from staff_book_requests where created_by = '${REAL}'`, "desk request"],
    ["a real person's report about the run's game", `insert into reports (reporter_id, target_kind, match_id, target_key, reason) values ('${REAL}', 'game', '${R.g}', '${R.g}', 'spam')`,
      `delete from reports where reporter_id = '${REAL}'`, "report by or handled by a real person"],
    ["a real person's game attached to the run's booking", `insert into matches (organizer_id, sport, start_at, status, booking_id) values ('${REAL}', 'padel', '${R.at(6, "10:00")}', 'open', '${B}')`,
      `delete from matches where organizer_id = '${REAL}'`, "game is attached to the run's booking"],
    ["a run account on a real club's staff", `insert into club_staff (club_id, profile_id) values ('${BAT}', '${R.o}')`, `delete from club_staff where club_id = '${BAT}' and profile_id = '${R.o}'`, "a run account is staff at a real club"],
  ];
  for (const [what, plant, unplant, expect] of real) {
    sql(`set session_replication_role = replica; ${plant}`); const nb = all();
    let thrown = ""; try { R.cleanup(); } catch (e) { thrown = String(e.stderr ?? e.message); }
    chk(`D1 ${what}: the clean-up refuses inside its transaction, named; nothing removed`, thrown.includes("cleanup_ownership") && thrown.includes(expect) && all() === nb && gone(R) === "5", thrown.slice(0, 200));
    sql(`set session_replication_role = replica; ${unplant}`);
  }
  { sql(`insert into clubs (name, slug, is_demo, active) values ('Real club', 'zz-depj-${R.STAMP}', false, true)`); const nb = all();
    let thrown = ""; try { R.cleanup(); } catch (e) { thrown = String(e.stderr ?? e.message); }
    chk("D2 a club the run's names reach but the run did not make: refused inside the transaction; nothing removed", /no longer select exactly what it made/.test(thrown) && all() === nb, thrown.slice(0, 200));
    sql(`delete from clubs where slug = 'zz-depj-${R.STAMP}'`); }
  { const nb = all();
    const blocker = spawn(P[0], [...P.slice(1), "-X", "-q", "-At", "-d", SCRATCH, "-c", `begin; lock table courts in share mode;
      do $$ declare w int; begin for i in 1..200 loop
        select pid into w from pg_locks where relation = 'courts'::regclass and not granted and pid <> pg_backend_pid() limit 1;
        if w is not null then perform pg_sleep(0.3); perform pg_terminate_backend(w); raise notice 'killed at courts'; return; end if;
        perform pg_sleep(0.05); end loop; end $$; commit;`], { stdio: ["ignore", "pipe", "pipe"] });
    let err = ""; blocker.stderr.on("data", (d) => (err += d));
    for (let i = 0; i < 100 && sql("select count(*) from pg_locks where relation = 'courts'::regclass and mode = 'ShareLock' and granted") === "0"; i++) await new Promise((r) => setTimeout(r, 100));
    let thrown = ""; try { R.cleanup(); } catch (e) { thrown = String(e.stderr ?? e.message); }
    await new Promise((r) => blocker.on("close", r));
    chk("D3a interrupted after its checks, while deleting: nothing removed", /killed at courts/.test(err) && /terminat|closed|connection/i.test(thrown) && all() === nb && gone(R) === "5", `${err.slice(0, 60)} | ${thrown.slice(0, 120)}`); }
  // D5 (review of #440): a row the database would MODIFY (ON DELETE SET NULL) and that names a real person: refused by
  // the catalogue check (lib/cleanup_collateral.sql); no hand-written rule covers it
  { sql(`insert into credit_transactions (profile_id, delta, kind, created_by) values ('${REAL}', 1, 'admin_adjust', '${R.o}')`); const nb = all();
    let thrown = ""; try { R.cleanup(); } catch (e) { thrown = String(e.stderr ?? e.message); }
    chk("D5 a real person's credit entry recorded by a run account (would be modified: created_by → null): refused inside the transaction, named; nothing removed",
      thrown.includes("cleanup_collateral") && /MODIFIED row\(s\) of credit_transactions/.test(thrown) && all() === nb && gone(R) === "5", thrown.slice(0, 220));
    sql(`delete from credit_transactions where profile_id = '${REAL}'`); }
  { const before = fp(); snapshot(sql, "zz_snap_a"); R.cleanup(); snapshot(sql, "zz_snap_b");
    chk("D3b/D4 the retry removes everything the run made, and nothing else changed", gone(R) === "0" && fp() === before);
    const bad = collateralDiff(sql, "zz_snap_a", "zz_snap_b", [R.a, R.o], [R.c]);
    chk("D6 independent proof: every row of every table compared before and after; none removed, changed or added names a real account or club",
      bad === "" && changedRows(sql, "zz_snap_a", "zz_snap_b") !== "0 0", `${bad} (rows removed/added: ${changedRows(sql, "zz_snap_a", "zz_snap_b")})`); }
} finally { psql("postgres", `drop database if exists ${SCRATCH}`); }
console.log(`\n${n} checks, ${fails} failed`); console.log(fails ? "DEPLOYED_ACCEPT CLEAN-UP (local): FAIL" : "DEPLOYED_ACCEPT CLEAN-UP (local): PASS");
process.exit(fails ? 1 : 0);
