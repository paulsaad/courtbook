// LOCAL rehearsal of staging_web_accept.mjs's fixture handling (review of #434, rounds 1 and 2, 11 Dec), without a
// browser or Supabase Auth: the script's OWN fixture code (read from the file, not copied: selection, ownership check,
// removal by ids, fingerprint) runs on a scratch copy of courtbook_test.
//   F1 an earlier run's leftovers (club, court, price, account, its booking and game): accepted, removed, nothing else
//      changed (U0)                                       F2 a club the names select that is not this test's: stops
//   F3 the run's own club as the script creates it; booked; U1 identical; a planted change caught; final clean-up
//   F4 unexpected rows stop the clean-up before anything is removed, each named: a "zz-web-*" court at a real club, a
//      look-alike account outside the pattern, a test account's staff row and booking at a real club, a real person's
//      booking at a test club, a real person in a test game; and the fingerprint covers the real club's court
//   F5 an interrupted run (killed before its clean-up): the next run's first clean-up removes its rows, U0 holds
//   F6 a clean-up that fails part way: nothing at all removed (one transaction), the error surfaces; the retry succeeds
//   F7 a test account deleted through the website: its deletion record is recognised by its e-mail and removed
//   Campaign IV (WS5): the check and the deletion are ONE transaction
//   F8 every other category (messages, notifications, reports, moderation, suspensions, deletion records) and every row
//      the database would remove on its own by cascade (favourites, hidden/read marks, pending notices): a real
//      person's row stops the clean-up before anything is removed, named
//   F9 a real person's row appearing AFTER the check and before the deletion (joins the test game, books at the test
//      club, is notified about the test booking): the deletion refuses (selection changed), nothing removed, the real
//      row kept. F9c shows the hazard: a by-id deletion without that in-transaction check takes the real row with it
//   F10 a clean-up interrupted after its checks, while deleting (its connection killed): nothing removed; the retry
//      removes everything
//   node supabase/tests/web_accept_fixtures_local.mjs     (PSQL="sudo -u postgres psql"; needs courtbook_test: run.sh)
import { execFileSync, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { snapshot, collateralDiff, changedRows } from "./lib/cleanup_diff.mjs";
const P = (process.env.PSQL ?? "psql").split(" ");
const SCRATCH = "wa_fixtures_rehearsal";
process.env.ORPHAN_SETTLE_MS ??= "0";   // the rehearsal checks the second scan directly (F11f); no waiting
const psql = (db, q) => execFileSync(P[0], [...P.slice(1), "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-d", db, "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
psql("postgres", `drop database if exists ${SCRATCH}`); psql("postgres", `create database ${SCRATCH} template ${process.env.TEMPLATE ?? "courtbook_test"}`);
const sql = (q) => psql(SCRATCH, q);
let n = 0, fails = 0;
const chk = (what, pass, detail = "") => { n++; if (!pass) fails++; console.log(`${pass ? "ok  " : "FAIL"} ${what}${detail && !pass ? ` — ${detail}` : ""}`); };
try {
  const src = readFileSync(new URL("./staging_web_accept.mjs", import.meta.url), "utf8");
  const grab = (re) => { const m = src.match(re); if (!m) throw new Error(`not found in the script: ${re}`); return m[0]; };
  // the script's fixture block, from OWNED_CLUB to the UNRELATED fingerprint, run with this scratch database
  const block = grab(/const OWNED_CLUB = [\s\S]*?\n\/\/ The first clean-up removes what earlier runs left/).replace(/\n\/\/ The first clean-up removes what earlier runs left$/, "");
  // CONTROL=nocollateral: the catalogue check answers nothing → F11e must FAIL
  const COLLATERAL_SQL = readFileSync(new URL("./lib/cleanup_collateral.sql", import.meta.url), "utf8")
    .replace("  return out;\nend $f$;", process.env.CONTROL === "nocollateral" ? "  return '';\nend $f$;" : "  return out;\nend $f$;");
  const F = new Function("sql", "COLLATERAL_SQL", `${block}\nreturn { selection, ownershipProblems, removeIds, cleanup, UNRELATED, IDS, count, lockParents, orphans, lateOrphans };`)(sql, COLLATERAL_SQL);
  const STAMP = "rehearse1";
  const ACC = `zz-web-acc-${STAMP}`; let CLUB = null;
  const fns = () => sql("select md5(string_agg(p.oid::regprocedure::text || md5(p.prosrc), '|' order by 1)) from pg_proc p where pronamespace = 'public'::regnamespace");
  const BAT = sql("select id from clubs where slug = 'batroun'"), BATC = sql(`select id from courts where club_id = '${BAT}' order by sort limit 1`);
  const at = (d, h) => sql(`select ((((now() at time zone 'Asia/Beirut')::date + ${d}) + time '${h}') at time zone 'Asia/Beirut')`);
  const REAL = sql("insert into auth.users (id, email) values (gen_random_uuid(), 'real.person@example.org') returning id");   // a real person (not a test account)
  const user = (email) => sql(`insert into auth.users (id, email) values (gen_random_uuid(), '${email}') returning id`);
  const leftovers = (tag) => {  // what an interrupted run leaves: its club (court, price), account, a booking there, a game
    const c = sql(`insert into clubs (name, slug, is_demo, active) values ('ZZ Web ${tag}', 'zz-web-${tag}', true, false) returning id`);
    const k = sql(`insert into courts (club_id, name, sport, surface, sort) values ('${c}', 'zz-web-1', 'padel', 'test', 1) returning id`);
    sql(`insert into price_rules (club_id, weekday_mask, start_time, end_time, price_usd) values ('${c}', 127, '08:00', '23:00', 20)`);
    const a = user(`web-p18-${tag}@courtbook.test`);
    sql(`set session_replication_role = replica; insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source)
         values ('${c}', '${k}', '${a}', '${at(4, "10:00")}', '${at(4, "11:00")}', 'confirmed', 'app')`);
    sql(`insert into matches (organizer_id, sport, start_at, status) select '${a}', 'padel', '${at(5, "10:00")}', 'open' where exists (select 1 from information_schema.columns where table_name = 'matches' and column_name = 'organizer_id')`);
    return { c, k, a };
  };
  const all = () => sql("select (select count(*) from clubs) || '/' || (select count(*) from courts) || '/' || (select count(*) from bookings) || '/' || (select count(*) from auth.users) || '/' || (select count(*) from club_staff)");

  // F1
  const L1 = leftovers("old1");
  const S1 = F.selection(), p1 = F.ownershipProblems(S1);
  chk("F1a an earlier run's leftovers are all this test's (club, court, price, account, its booking, its game): no problem", p1 === "", p1);
  const u1 = F.UNRELATED(S1); F.removeIds(S1);
  chk("F1b removed by their ids", sql(`select (select count(*) from clubs where id = '${L1.c}') + (select count(*) from courts where id = '${L1.k}') + (select count(*) from auth.users where id = '${L1.a}') + (select count(*) from bookings where player_id = '${L1.a}')`) === "0");
  const before = F.UNRELATED(S1);
  chk("F1c nothing else changed: the fingerprint outside those ids is identical (U0)", before === u1, `${u1} → ${before}`);
  // F2
  sql(`insert into clubs (name, slug, is_demo, active) values ('Real Padel Club', 'zz-web-real', false, true)`);
  const n2 = all(); const p2 = F.ownershipProblems(F.selection()); let thrown2 = ""; try { F.cleanup(); } catch (e) { thrown2 = e.message; }
  chk("F2 a club the names select that is not this test's: named, the clean-up withheld, nothing removed", p2.includes("zz-web-real (Real Padel Club)") && thrown2.includes("withheld") && all() === n2, p2);
  sql(`delete from clubs where slug = 'zz-web-real'`);
  // F4 unexpected rows (each alone: named, clean-up withheld, nothing removed)
  const L4 = leftovers("old4");
  const unexpected = [
    ["a 'zz-web-*' court at a real club (Batroun)", `insert into courts (club_id, name, sport, surface, sort) values ('${BAT}', 'zz-web-legacy', 'padel', 'test', 99)`, "delete from courts where name = 'zz-web-legacy'", "court zz-web-legacy at batroun"],
    ["a look-alike account outside the pattern", "insert into auth.users (id, email) values (gen_random_uuid(), 'web-admin@courtbook.test')", "delete from auth.users where email = 'web-admin@courtbook.test'", "web-admin@courtbook.test is not a test account"],
    ["a test account's staff row at a real club", `insert into club_staff (club_id, profile_id, role) values ('${BAT}', '${L4.a}', 'manager')`, `delete from club_staff where club_id = '${BAT}' and profile_id = '${L4.a}'`, "a test account is staff at batroun"],
    ["a test account's booking at a real club", `set session_replication_role = replica; insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source) values ('${BAT}', '${BATC}', '${L4.a}', '${at(6, "07:00")}', '${at(6, "08:00")}', 'confirmed', 'app')`, `delete from bookings where club_id = '${BAT}' and player_id = '${L4.a}'`, "of a test account at batroun"],
    ["a real person in a test account's game", `insert into match_players (match_id, profile_id) select id, '${REAL}' from matches where organizer_id = '${L4.a}'`, `delete from match_players where profile_id = '${REAL}'`, "a real person plays in the test game"],
    ["a real person's booking at a test club", `set session_replication_role = replica; insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source) values ('${L4.c}', '${L4.k}', '${REAL}', '${at(7, "10:00")}', '${at(7, "11:00")}', 'confirmed', 'app')`, `delete from bookings where club_id = '${L4.c}' and player_id = '${REAL}'`, "is a real person's"],
  ];
  for (const [what, plant, unplant, expect] of unexpected) {
    sql(plant); const nb = all(); const p = F.ownershipProblems(F.selection()); let thrown = ""; try { F.cleanup(); } catch (e) { thrown = e.message; }
    chk(`F4 ${what}: named, the clean-up withheld, nothing removed`, p.includes(expect) && thrown.includes("withheld") && all() === nb, p || "no problem found");
    sql(unplant);
  }
  { sql(`insert into courts (club_id, name, sport, surface, sort) values ('${BAT}', 'zz-web-legacy', 'padel', 'test', 99)`);
    const S = F.selection(), fp = F.UNRELATED(S); sql("delete from courts where name = 'zz-web-legacy'");
    chk("F4b the fingerprint covers such a court (it is not excluded by its name): removing it would be caught", F.UNRELATED(S) !== fp); }
  // F5 the interrupted run's rows (L4) are taken by the next first clean-up
  { const S = F.selection(); const p = F.ownershipProblems(S); const u = F.UNRELATED(S); F.removeIds(S);
    chk("F5 an interrupted run's rows: accepted and removed by the next run's first clean-up; nothing else changed (U0)",
      p === "" && sql(`select count(*) from clubs where id = '${L4.c}'`) === "0" && F.UNRELATED(S) === u, p); }
  // F6 a clean-up that fails part way: one transaction, so nothing at all is removed; the retry succeeds
  { const L6 = leftovers("old6");
    sql(`create or replace function pg_temp_refuse() returns trigger language plpgsql as $$ begin raise exception 'planted_failure'; end $$;
         create trigger zz_refuse before delete on clubs for each row execute function pg_temp_refuse();`);
    const nb = all(); let thrown = ""; try { F.cleanup(); } catch (e) { thrown = String(e.stderr ?? e.message); }
    chk("F6a a clean-up failing at its last step (the clubs): the error surfaces and nothing at all was removed (court, booking, account still there)",
      /planted_failure/.test(thrown) && all() === nb && sql(`select count(*) from bookings where player_id = '${L6.a}'`) === "1", thrown.slice(0, 200));
    sql("drop trigger zz_refuse on clubs; drop function pg_temp_refuse()");
    F.cleanup();
    chk("F6b the retry removes them", sql(`select (select count(*) from clubs where id = '${L6.c}') + (select count(*) from auth.users where id = '${L6.a}')`) === "0"); }
  // F7 a deleted test account's deletion record (its account row is gone; the e-mail in the summary identifies it)
  { sql(`insert into account_deletions (subject_id, requested_via, status, summary) values (gen_random_uuid(), 'web', 'data_removed', '{"email": "web-del-old7@courtbook.test"}')`);
    const S = F.selection(); F.removeIds(S);
    chk("F7 a deleted test account's deletion record: selected by its e-mail and removed", S.deletion_records.length === 1 && sql("select count(*) from account_deletions where summary::text like '%web-del-old7%'") === "0"); }
  // F8 every other category, and the cascades
  { const L = leftovers("old8"); const G = sql(`select id from matches where organizer_id = '${L.a}'`); const B = sql(`select id from bookings where player_id = '${L.a}'`);
    const unexpected8 = [
      ["a real person's message in the test game", `insert into match_messages (match_id, profile_id, body, seq) values ('${G}', '${REAL}', 'hi', 1)`, `delete from match_messages where profile_id = '${REAL}'`, "in a test game is a real person's"],
      ["a notification to a real person about the test booking", `insert into notifications (profile_id, kind, booking_id, body) values ('${REAL}', 'booking', '${B}', 'x')`, `delete from notifications where profile_id = '${REAL}'`, "is addressed to a real person"],
      ["a real person's report about the test account", `insert into reports (reporter_id, target_kind, profile_id, target_key, reason) values ('${REAL}', 'player', '${L.a}', '${L.a}', 'spam')`, `delete from reports where reporter_id = '${REAL}'`, "was made or handled by a real person"],
      ["a real admin's moderation entry about the test account", `set session_replication_role = replica; insert into moderation_log (admin_id, action, profile_id) values ('${REAL}', 'suspend', '${L.a}')`, `set session_replication_role = replica; delete from moderation_log where admin_id = '${REAL}'`, "was written by a real admin"],
      ["a suspension of the test account set by a real admin", `insert into account_suspensions (profile_id, reason, suspended_by) values ('${L.a}', 'x', '${REAL}')`, `delete from account_suspensions where profile_id = '${L.a}'`, "or was set by a real admin"],
      ["a real account's deletion record processed by the test account", `insert into account_deletions (subject_id, requested_via, status, processed_by) values ('${REAL}', 'web', 'closing', '${L.a}')`, `delete from account_deletions where subject_id = '${REAL}'`, "is a real account's"],
      ["a real person's favourite of the test club (cascade)", `insert into club_favourites (profile_id, club_id) values ('${REAL}', '${L.c}')`, `delete from club_favourites where profile_id = '${REAL}'`, "favourite of the test club"],
      ["a real person's hidden mark on the test game (cascade)", `insert into match_hidden (profile_id, match_id) values ('${REAL}', '${G}')`, `delete from match_hidden where profile_id = '${REAL}'`, "hidden or read mark on the test game"],
      ["a pending notice to a real person about the test game (cascade)", `insert into notice_outbox (source, profile_id, match_id, kind, body) values ('notice', '${REAL}', '${G}', 'x', 'x')`, `delete from notice_outbox where profile_id = '${REAL}'`, "pending notice to a real person"],
    ];
    for (const [what, plant, unplant, expect] of unexpected8) {
      sql(`set session_replication_role = replica; ${plant}`);   /* planted past the app's own rules */ const nb = all(); const p = F.ownershipProblems(F.selection()); let thrown = ""; try { F.cleanup(); } catch (e) { thrown = e.message; }
      chk(`F8 ${what}: named, the clean-up withheld, nothing removed`, p.includes(expect) && thrown.includes("withheld") && all() === nb, p || "no problem found");
      sql(unplant);
    }
    F.cleanup(); chk("F8z with the real rows gone, the same leftovers are accepted and removed", sql(`select count(*) from clubs where id = '${L.c}'`) === "0"); }
  // F9 a real person's row appears after the check, before the deletion
  { const late = [
      ["joins the test game", (L, G) => `insert into match_players (match_id, profile_id) values ('${G}', '${REAL}')`, (L, G) => `select count(*) from match_players where match_id = '${G}' and profile_id = '${REAL}'`],
      ["books at the test club", (L) => `set session_replication_role = replica; insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source) values ('${L.c}', '${L.k}', '${REAL}', '${at(8, "10:00")}', '${at(8, "11:00")}', 'confirmed', 'app')`, (L) => `select count(*) from bookings where club_id = '${L.c}' and player_id = '${REAL}'`],
      ["is notified about the test booking", (L) => `insert into notifications (profile_id, kind, booking_id, body) select '${REAL}', 'booking', id, 'x' from bookings where player_id = '${L.a}'`, () => `select count(*) from notifications where profile_id = '${REAL}'`],
    ];
    for (const [what, plant, kept] of late) {
      const L = leftovers(`old9${what.length}`); const G = sql(`select id from matches where organizer_id = '${L.a}'`);
      const S = F.selection(); const p = F.ownershipProblems(S);   // checked: clean
      sql(`set session_replication_role = replica; ${plant(L, G)}`); const nb = all();
      let thrown = ""; try { F.removeIds(S); } catch (e) { thrown = String(e.stderr ?? e.message); }
      chk(`F9 a real person ${what} after the check: the deletion refuses (selection changed), nothing removed, the real row kept`,
        p === "" && /cleanup_selection_changed/.test(thrown) && all() === nb && sql(kept(L, G)) === "1", `${p} | ${thrown.slice(0, 160)}`);
      if (what === "joins the test game")
        chk("F9c the hazard it closes: a by-id deletion of that game without the in-transaction check removes the real person's row (cascade; rolled back here)",
          sql(`begin; delete from matches where id = '${G}'; select count(*) from match_players where profile_id = '${REAL}'; rollback;`) === "0");
      sql(`set session_replication_role = replica; delete from match_players where profile_id = '${REAL}'; delete from notifications where profile_id = '${REAL}'; set session_replication_role = replica; delete from bookings where player_id = '${REAL}'`);
      F.cleanup();
    }
  }
  // F10 interrupted after the checks, while deleting: another session holds the courts table, the clean-up waits at its
  // court deletion (every check already passed, every earlier deletion done), and its connection is killed
  { const L = leftovers("old10"); const nb = all();
    const blocker = spawn(P[0], [...P.slice(1), "-X", "-q", "-At", "-d", SCRATCH, "-c", `begin; lock table courts in share mode;
      do $$ declare w int; begin for i in 1..200 loop
        select pid into w from pg_locks where relation = 'courts'::regclass and not granted and pid <> pg_backend_pid() limit 1;
        if w is not null then perform pg_sleep(0.3); perform pg_terminate_backend(w); raise notice 'killed at courts'; return; end if;
        perform pg_sleep(0.05); end loop; end $$; commit;`], { stdio: ["ignore", "pipe", "pipe"] });
    let err = ""; blocker.stderr.on("data", (d) => (err += d));
    for (let i = 0; i < 100 && sql("select count(*) from pg_locks where relation = 'courts'::regclass and mode = 'ShareLock' and granted") === "0"; i++) await new Promise((r) => setTimeout(r, 100));
    let thrown = ""; try { F.cleanup(); } catch (e) { thrown = String(e.stderr ?? e.message); }
    await new Promise((r) => blocker.on("close", r));
    chk("F10a a clean-up killed while deleting (after every check): the connection dropped, nothing at all removed",
      /killed at courts/.test(err) && /terminat|server closed|connection/i.test(thrown) && all() === nb && sql(`select count(*) from clubs where id = '${L.c}'`) === "1", `${err.slice(0, 80)} | ${thrown.slice(0, 120)}`);
    F.cleanup();
    chk("F10b the retry removes it", sql(`select (select count(*) from clubs where id = '${L.c}') + (select count(*) from auth.users where id = '${L.a}')`) === "0"); }
  // F11 (final review, 12 Dec): cascade parents locked; rows without a foreign key reported
  { const L = leftovers("old11"); const S = F.selection(); const B = S.bookings[0];
    const holder = spawn(P[0], [...P.slice(1), "-X", "-q", "-At", "-d", SCRATCH, "-c", `begin; ${F.lockParents(S)} select pg_sleep(4); rollback;`], { stdio: ["ignore", "pipe", "pipe"] });
    for (let i = 0; i < 100 && sql(`select count(*) from pg_locks l join pg_class c on c.oid = l.relation where c.relname = 'bookings' and l.mode = 'RowShareLock' and l.granted and l.pid <> pg_backend_pid()`) === "0"; i++) await new Promise((r) => setTimeout(r, 50));
    let late = ""; try { sql(`set lock_timeout = '1s'; insert into notifications (profile_id, kind, booking_id, body) values ('${REAL}', 'booking', '${B}', 'x')`); } catch (e) { late = String(e.stderr ?? e.message); }
    await new Promise((r) => holder.on("close", r));
    chk("F11a with the clean-up's locks held, a real person's notice about the test booking cannot be added (it waits on the booking: lock timeout here)",
      /lock timeout/i.test(late) && sql(`select count(*) from notifications where profile_id = '${REAL}'`) === "0", late.slice(0, 160));
    const before = sql(`select count(*) from bookings where id = '${B}'`);
    const holder2 = spawn(P[0], [...P.slice(1), "-X", "-q", "-At", "-d", SCRATCH, "-c", `begin; ${F.lockParents(S).replace(/select 1 from bookings[^;]*;/, "")} select pg_sleep(3); rollback;`], { stdio: ["ignore", "pipe", "pipe"] });
    await new Promise((r) => setTimeout(r, 700));
    let late2 = "ok"; try { sql(`set lock_timeout = '1s'; begin; insert into notifications (profile_id, kind, booking_id, body) values ('${REAL}', 'booking', '${B}', 'x'); rollback;`); } catch (e) { late2 = String(e.stderr ?? e.message); }
    await new Promise((r) => holder2.on("close", r));
    chk("F11b control: without the booking lock (the earlier lock list), the same notice is added at once — the row a cascade would then have deleted", late2 === "ok" && before === "1", late2.slice(0, 160));
    sql(`insert into apple_tokens (profile_id, apple_sub, ciphertext, nonce, key_id) values ('${L.a}', 'zz', decode(repeat('00', 17), 'hex'), decode(repeat('00', 12), 'hex'), 'k')`);
    let left = ""; const log = console.log; console.log = () => {}; try { left = F.cleanup(); } finally { console.log = log; }
    chk("F11c rows without a foreign key that still name a removed account are listed after the clean-up (catalogue-driven), not deleted",
      /public\.apple_tokens\.profile_id 1/.test(left) && sql(`select count(*) from apple_tokens where profile_id = '${L.a}'`) === "1", left);
    sql(`delete from apple_tokens where profile_id = '${L.a}'`);
    chk("F11d a desk request at a test club made by a real person stops the clean-up, named",
      (() => { const M = leftovers("old11d"); sql(`insert into staff_book_requests (club_id, request_id, created_by, payload_sha256, requested_start) values ('${M.c}', gen_random_uuid(), '${REAL}', decode(repeat('00', 32), 'hex'), now())`);
               const p = F.ownershipProblems(F.selection()); sql(`delete from staff_book_requests where created_by = '${REAL}'`); F.cleanup(); return p.includes("desk request at the test club was made by a real person"); })()); }
  // F11e (review of #440): a row the database would MODIFY by ON DELETE SET NULL and that names a real person
  { const L = leftovers("old11e"); sql(`insert into credit_transactions (profile_id, delta, kind, created_by) values ('${REAL}', 1, 'admin_adjust', '${L.a}')`);
    const nb = all(); let thrown = ""; try { F.cleanup(); } catch (e) { thrown = String(e.stderr ?? e.message); }
    chk("F11e a real person's credit entry recorded by a test account (would be modified: created_by → null): refused inside the transaction by the catalogue check, named; nothing removed",
      thrown.includes("cleanup_collateral") && /MODIFIED row\(s\) of credit_transactions/.test(thrown) && all() === nb, thrown.slice(0, 200));
    sql(`delete from credit_transactions where profile_id = '${REAL}'`); F.cleanup(); }
  // F12 (review of #440): an independent proof over every row of every table
  { const L = leftovers("old12"); const S = F.selection(); snapshot(sql, "zz_snap_a"); F.cleanup(); snapshot(sql, "zz_snap_b");
    const bad = collateralDiff(sql, "zz_snap_a", "zz_snap_b", S.accounts, S.clubs);
    chk("F12 every row of every table compared before and after a clean-up: none removed, changed or added names a real account or club",
      bad === "" && changedRows(sql, "zz_snap_a", "zz_snap_b") !== "0 0" && sql(`select count(*) from clubs where id = '${L.c}'`) === "0", bad);
    // F12b the proof itself sees collateral: a real person's row removed by hand between the two copies is named
    snapshot(sql, "zz_snap_c"); sql(`insert into notifications (profile_id, kind, body) values ('${REAL}', 'booking', 'x')`); snapshot(sql, "zz_snap_d");
    chk("F12b control of the proof: a real person's row that changed between the two copies is named", /public\.notifications/.test(collateralDiff(sql, "zz_snap_c", "zz_snap_d", S.accounts, S.clubs)));
    sql(`delete from notifications where profile_id = '${REAL}'; drop table zz_snap_a; drop table zz_snap_b; drop table zz_snap_c; drop table zz_snap_d`);
    // F11f rows arriving AFTER the orphan scan: the second scan reports them as such
    const L2 = leftovers("old12f"); const S2 = F.selection(); const log = console.log; console.log = () => {}; let first = "";
    try { first = F.cleanup(); } finally { console.log = log; }
    sql(`insert into apple_tokens (profile_id, apple_sub, ciphertext, nonce, key_id) values ('${L2.a}', 'zz', decode(repeat('00', 17), 'hex'), decode(repeat('00', 12), 'hex'), 'k')`);
    const second = F.orphans(S2); const late = F.lateOrphans(first, second); if (process.env.DBG) console.log(JSON.stringify({ first, second, late, a: L2.a, inS: S2.accounts.includes(L2.a) }));
    chk("F11f a row written after the clean-up's scan that names a removed account is reported by the second scan as having appeared after, and kept",
      late === "public.apple_tokens.profile_id +1" && sql(`select count(*) from apple_tokens where profile_id = '${L2.a}'`) === "1", late);
    sql(`delete from apple_tokens where profile_id = '${L2.a}'`); }
  // F3 the run's own club, as the script makes it
  const f0 = fns(); const base = F.UNRELATED(F.selection());
  eval(grab(/  sql\(`insert into clubs \(name, slug, timezone[\s\S]*?const COURT = [^\n]+/).replace("const COURT", "globalThis.COURT"));
  chk("F3a the run's own club: demo, active, pay at the club, Beirut", sql(`select is_demo || '/' || active || '/' || payment_mode || '/' || timezone from clubs where id = '${CLUB}'`) === "true/true/at_desk/Asia/Beirut");
  const P1 = "5a0e0009-0000-4000-8000-000000000001"; F.IDS.push(P1);
  sql(`insert into auth.users (id, email) values ('${P1}', 'web-p18-${STAMP}@courtbook.test')`);
  const s0 = at(3, "12:00"), s1 = at(3, "13:00");
  const r = sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${P1}'; select (reserve_quoted('${globalThis.COURT}', '${s0}', '${s1}', gen_random_uuid(), booking_quote('${globalThis.COURT}', '${s0}', '${s1}')))->>'result'; commit;`);
  chk("F3b a player books it through booking_quote → reserve_quoted", /booked/.test(r), r);
  const S3 = F.selection();
  chk("F3c during the run only the run's rows changed (U1, by exact ids)", F.UNRELATED(S3) === base);
  sql("update clubs set name = name || ' x' where slug = 'batroun'"); const caught = F.UNRELATED(S3) !== base; sql("update clubs set name = regexp_replace(name, ' x$', '') where slug = 'batroun'");
  chk("F3d control: a planted change to the demo club is caught by U1", caught);
  chk("F3e the run's own rows are all provably its own", F.ownershipProblems(S3) === "");
  F.cleanup();
  chk("F3f after the final clean-up: nothing of this run left, U1 identical, no function changed",
    sql(`select (select count(*) from clubs where slug like 'zz-web-%') + (select count(*) from auth.users where email like 'web-%@courtbook.test') + (select count(*) from bookings where player_id = '${P1}')`) === "0"
    && F.UNRELATED(S3) === base && fns() === f0);
} finally { psql("postgres", `drop database if exists ${SCRATCH}`); }
console.log(`\n${n} checks, ${fails} failed`); console.log(fails ? "WEB_ACCEPT FIXTURES (local): FAIL" : "WEB_ACCEPT FIXTURES (local): PASS");
process.exit(fails ? 1 : 0);
