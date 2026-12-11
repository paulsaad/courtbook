// LOCAL rehearsal of staging_web_accept.mjs's fixture handling (review of #434, 11 Dec), without a browser or Supabase
// Auth: the script's OWN fixture SQL (read from the file, not copied) runs on a scratch copy of courtbook_test.
//   F1 the first clean-up removes an earlier run's leftovers and nothing else (U0: the fingerprint of everything else is
//      the same before and after it), and the ownership check (U0o) accepts them
//   F2 a club the names select that is not this test's (a stranger) stops the run before any row is removed (U0o)
//   F3 the run's own club is created as the script creates it, bookable through booking_quote → reserve_quoted, and the
//      final clean-up leaves the fingerprint identical (U1) and no function changed; a planted change is caught
//   node supabase/tests/web_accept_fixtures_local.mjs     (PSQL="sudo -u postgres psql"; needs courtbook_test: run.sh)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const P = (process.env.PSQL ?? "psql").split(" ");
const SCRATCH = "wa_fixtures_rehearsal";
const psql = (db, q) => execFileSync(P[0], [...P.slice(1), "-X", "-At", "-v", "ON_ERROR_STOP=1", "-d", db, "-c", q], { encoding: "utf8" }).trim();
psql("postgres", `drop database if exists ${SCRATCH}`); psql("postgres", `create database ${SCRATCH} template courtbook_test`);
const sql = (q) => psql(SCRATCH, q);
let n = 0, fails = 0;
const chk = (what, pass, detail = "") => { n++; if (!pass) fails++; console.log(`${pass ? "ok  " : "FAIL"} ${what}${detail && !pass ? ` — ${detail}` : ""}`); };
try {
  const src = readFileSync(new URL("./staging_web_accept.mjs", import.meta.url), "utf8");
  const grab = (re) => { const m = src.match(re); if (!m) throw new Error(`not found in the script: ${re}`); return m[0]; };
  const STAMP = "rehearse1", IDS = [];
  const ACC = `zz-web-acc-${STAMP}`; let CLUB = null;
  const TESTCLUBS = eval(grab(/const TESTCLUBS = ("[^\n]+");/).replace(/^const TESTCLUBS = /, "").replace(/;$/, ""));
  const TESTCOURTS = eval(grab(/const TESTCOURTS = ("[^\n]+");/).replace(/^const TESTCOURTS = /, "").replace(/;$/, ""));
  const RUN = () => `(select id from auth.users where email like 'web-%@courtbook.test' union all select unnest(array[${IDS.map((i) => `'${i}'`).join(",")}]::uuid[]))`;
  const UNRELATED = eval("() => sql(" + grab(/`select md5\(concat_ws\('\|',\n[\s\S]*?\)\)\)`/) + ")");
  const STRANGERS = eval("() => sql(" + grab(/`select coalesce\(string_agg\(slug \|\| ' \(' \|\| name[\s\S]*?\)`\)/).replace(/\)$/, "") + ")");
  const cleanup = () => { const U = RUN(); return eval(grab(/sql\(`begin;\n    alter table moderation_log[\s\S]*?commit;`\)/)); };
  const fns = () => sql("select md5(string_agg(p.oid::regprocedure::text || md5(p.prosrc), '|' order by 1)) from pg_proc p where pronamespace = 'public'::regnamespace");
  const town = sql("select id from towns limit 1");
  // an earlier run's leftovers (as an interrupted run leaves them): its admin-made club, a court, an account
  sql(`insert into clubs (name, slug, is_demo, active) values ('ZZ Web old1', 'zz-web-old1', false, false)`);
  sql(`insert into courts (club_id, name, sport, surface, sort) select id, 'Court 1', 'padel', 'test', 1 from clubs where slug = 'zz-web-old1'`);
  sql(`insert into auth.users (id, email) values (gen_random_uuid(), 'web-old-x@courtbook.test')`);
  // F1
  const first = UNRELATED(); const strangers = STRANGERS();
  chk("F1a the ownership check accepts an earlier run's ZZ Web club (U0o)", strangers === "", strangers);
  cleanup();
  chk("F1b the first clean-up removes the leftovers", sql("select (select count(*) from clubs where slug = 'zz-web-old1') + (select count(*) from auth.users where email like 'web-%@courtbook.test')") === "0");
  const before = UNRELATED();
  chk("F1c ...and nothing else: the fingerprint of everything else is the same before and after it (U0)", before === first, `${first} → ${before}`);
  // F2
  sql(`insert into clubs (name, slug, is_demo, active) values ('Real Padel Club', 'zz-web-real', false, true)`);
  const s2 = STRANGERS();
  chk("F2 a club the names select that is not this test's is named, and the run would stop before removing anything (U0o)", s2.includes("zz-web-real (Real Padel Club)"), s2);
  sql(`delete from clubs where slug = 'zz-web-real'`);
  // F3
  const f0 = fns();
  eval(grab(/  sql\(`insert into clubs \(name, slug, timezone[\s\S]*?const COURT = [^\n]+/).replace("const COURT", "globalThis.COURT").replace("CLUB = sql(", "CLUB = sql("));
  chk("F3a the run's own club: demo, active, pay at the club, Beirut", sql(`select is_demo || '/' || active || '/' || payment_mode || '/' || timezone from clubs where id = '${CLUB}'`) === "true/true/at_desk/Asia/Beirut");
  const P1 = "5a0e0009-0000-4000-8000-000000000001"; IDS.push(P1);
  sql(`insert into auth.users (id, email) values ('${P1}', 'web-p18-${STAMP}@courtbook.test')`);
  const at = (d, h) => sql(`select ((((now() at time zone 'Asia/Beirut')::date + ${d}) + time '${h}') at time zone 'Asia/Beirut')`);
  const s0 = at(3, "12:00"), s1 = at(3, "13:00");
  const r = sql(`begin; set local role authenticated; set local request.jwt.claim.sub = '${P1}'; select (reserve_quoted('${globalThis.COURT}', '${s0}', '${s1}', gen_random_uuid(), booking_quote('${globalThis.COURT}', '${s0}', '${s1}')))->>'result'; commit;`);
  chk("F3b a player books it through booking_quote → reserve_quoted", /booked/.test(r), r);
  chk("F3c during the run only the run's rows changed (U1)", UNRELATED() === before);
  sql("update clubs set name = name || ' x' where slug = 'batroun'"); const caught = UNRELATED() !== before; sql("update clubs set name = regexp_replace(name, ' x$', '') where slug = 'batroun'");
  chk("F3d control: a planted change to the demo club is caught by U1", caught);
  cleanup();
  chk("F3e after the final clean-up: nothing left, U1 identical, no function changed",
    sql(`select (select count(*) from clubs where slug like 'zz-web-%') + (select count(*) from courts where name like 'zz-web-%') + (select count(*) from auth.users where email like 'web-%@courtbook.test')`) === "0"
    && UNRELATED() === before && fns() === f0);
} finally { psql("postgres", `drop database if exists ${SCRATCH}`); }
console.log(`\n${n} checks, ${fails} failed`); console.log(fails ? "WEB_ACCEPT FIXTURES (local): FAIL" : "WEB_ACCEPT FIXTURES (local): PASS");
process.exit(fails ? 1 : 0);
