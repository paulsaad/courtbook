// WS1 (review of #435, round 2): approval and publication against concurrent inserts, updates, deletes and role changes,
// many times over, on a scratch copy of club090. LOCAL ONLY (setup_stress.sh). Each round makes one new club (server
// work, unapproved, ready except for nothing) and then runs at once, each in its own session as PostgREST would:
//   A  a second admin: approve, publish, hide, publish (admin_approve_club, admin_set_club_published)
//   B  the admin's set-up writes: courts inserted, renamed, deleted; contact, hours, base prices, venue, the club row
//   C  the owner: courts and price rules inserted and deleted, base prices, settings, a member's role changed both ways
//   D  the 0.8.0 admin page: the direct update of active, both ways
// Pass: no deadlock (40P01), no serialization failure, no other unexpected error; and after every round
//   I1 a visible club is approved               I2 an approved club has its owner and one club_approved log row
//   I3 no set-up write of the admin COMMITTED after the approval committed (track_commit_timestamp: the commit order)
//   I4 every publication (club_published log row) committed after the approval
import { createRequire } from "node:module";
const { Client } = createRequire(import.meta.url)(`${process.env.PG_MODULE}/pg`);
const DB = process.env.STRESS_DB, ROUNDS = Number(process.env.ROUNDS ?? 40);
const ADM = "c9000000-0000-4000-8000-00000000a005", ADM2 = "c9000000-0000-4000-8000-00000000a0f2", NEWO = "c9000000-0000-4000-8000-00000000a0f3";
const REC = "c9000000-0000-4000-8000-00000000a003";
const EXPECTED = new Set(["forbidden", "club_not_ready", "club_not_approved", "not_found", "onboarding_record_read_only", "court_has_bookings",
  "prices_incomplete", "price_rule_overlap", "last_owner", "bad_value", "same_role", "no_change", "price_gap", "prices_not_covered"]);
const conn = async (sub) => { const c = new Client({ host: "/var/run/postgresql", database: DB, user: "postgres" }); await c.connect();
  if (sub) { await c.query("set role authenticated"); await c.query("select set_config('request.jwt.claim.sub', $1, false)", [sub]); } return c; };
const srv = await conn(null);
const one = async (q, a = []) => (await srv.query(q, a)).rows[0];
const stats = { ok: 0, refused: {}, unexpected: [], deadlocks: 0, rounds: 0, approved: 0, published: 0, violations: [] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), rnd = (n) => Math.floor(Math.random() * n);
async function run(c, op, q, a = []) {
  try { const r = await c.query(q, a); stats.ok++; return r; }
  catch (e) {
    if (e.code === "40P01") { stats.deadlocks++; stats.unexpected.push(`${op}: DEADLOCK ${e.message} | ${e.detail ?? ""} | ${e.where ?? ""}`.slice(0, 1200)); return null; }
    const code = (e.message ?? "").split(/[:\s]/)[0];
    if (EXPECTED.has(code) || /violates row-level security/.test(e.message)) { stats.refused[code] = (stats.refused[code] ?? 0) + 1; return null; }
    stats.unexpected.push(`${op}: ${e.code} ${e.message}`.slice(0, 200)); return null;
  }
}
const town = (await one("select id from towns limit 1")).id;
const [a, b, o, d] = [await conn(ADM2), await conn(ADM), await conn(NEWO), await conn(ADM)];
for (let i = 0; i < ROUNDS; i++) {
  const slug = `zz-stress-${i}`;
  const club = (await one(`insert into clubs (name, slug, is_demo, active, town_id, address, lat, lng, contact_phone, payment_mode)
      values ($1, $2, false, false, $3, 'Stress road', 34.1, 35.65, '+961 9 541 ' || lpad($4::text, 3, '0'), 'at_desk') returning id`, [`Stress ${i}`, slug, town, i])).id;
  await srv.query("update clubs set approved_at = null, approved_by = null, approval_reason = null, first_published_at = null where id = $1", [club]);
  await srv.query("insert into courts (club_id, name, sport, active, sort) values ($1, 'S1', 'padel', true, 1)", [club]);
  await srv.query("insert into price_rules (club_id, weekday_mask, start_time, end_time, price_usd) values ($1, 127, '00:00', '23:59:59', 20)", [club]);
  await srv.query("insert into club_staff (club_id, profile_id, role) values ($1, $2, 'owner'), ($1, $3, 'receptionist')", [club, NEWO, REC]);
  const A = async () => { await sleep(rnd(15));
    await run(a, "approve", "select admin_approve_club($1, 'stress')", [club]);
    await run(a, "publish", "select admin_set_club_published($1, true)", [club]);
    await run(a, "hide", "select admin_set_club_published($1, false, 'stress')", [club]);
    await run(a, "publish2", "select admin_set_club_published($1, true)", [club]); };
  const B = async () => { for (let k = 0; k < 4; k++) { await sleep(rnd(8));
    switch (rnd(7)) {
      case 0: await run(b, "b_court_ins", "insert into courts (club_id, name, sport, active, sort) values ($1, $2, 'padel', true, $3)", [club, `B${k}${rnd(1e6)}`, 10 + k]); break;
      case 1: await run(b, "b_court_upd", "update courts set name = name || 'x' where club_id = $1 and name like 'B%'", [club]); break;
      case 2: await run(b, "b_court_del", "delete from courts where club_id = $1 and name like 'B%'", [club]); break;
      case 3: await run(b, "b_contact", "select set_club_contact($1, '+961 9 542 ' || lpad($2::text, 3, '0'), null)", [club, rnd(999)]); break;
      case 4: await run(b, "b_settings", "select update_club_settings($1, '08:00', '22:00', 30, 60, 120, 6, 10, 14, null, $2, 34.1, 35.65)", [club, town]); break;
      case 5: await run(b, "b_prices", "select set_club_base_prices($1, $2, '[]'::jsonb, true)", [club, 20 + rnd(5)]); break;
      default: await run(b, "b_row", "update clubs set address = 'Stress road ' || $2 where id = $1", [club, k]); } } };
  const C = async () => { for (let k = 0; k < 4; k++) { await sleep(rnd(8));
    switch (rnd(7)) {
      case 0: await run(o, "o_court_ins", "insert into courts (club_id, name, sport, active, sort) values ($1, $2, 'padel', true, $3)", [club, `O${k}${rnd(1e6)}`, 20 + k]); break;
      case 1: await run(o, "o_court_del", "delete from courts where club_id = $1 and name like 'O%'", [club]); break;
      case 2: await run(o, "o_price_ins", "insert into price_rules (club_id, weekday_mask, start_time, end_time, price_usd) values ($1, 1, '18:00', '20:00', 30)", [club]); break;
      case 3: await run(o, "o_price_del", "delete from price_rules where club_id = $1 and price_usd = 30", [club]); break;
      case 4: await run(o, "o_prices", "select set_club_base_prices($1, $2, '[]'::jsonb, true)", [club, 20 + rnd(5)]); break;
      case 5: await run(o, "o_role", "select club_set_role($1, $2, $3)", [club, REC, k % 2 ? "receptionist" : "manager"]); break;
      default: await run(o, "o_settings", "select update_club_settings($1, '08:00', '22:00', 30, 60, 120, 6, 10, 14, null, $2, 34.1, 35.65)", [club, town]); } } };
  const D = async () => { await sleep(rnd(20));
    await run(d, "direct_on", "update clubs set active = true where id = $1", [club]); await sleep(rnd(5));
    await run(d, "direct_off", "update clubs set active = false where id = $1", [club]); };
  await Promise.all([A(), B(), C(), D()]);
  stats.rounds++;
  const s = await one(`select c.active, c.approved_at is not null approved,
      (select count(*)::int from club_staff where club_id = c.id and role = 'owner') owners,
      (select count(*)::int from club_access_log where club_id = c.id and action = 'club_approved') approvals,
      (select max(pg_xact_commit_timestamp(xmin)) from club_access_log where club_id = c.id and action = 'club_approved') appr_commit,
      (select count(*)::int from club_access_log l where l.club_id = c.id and l.actor = $2 and l.action = 'admin_access' and l.reason like 'onboarding:%'
         and pg_xact_commit_timestamp(l.xmin) > (select max(pg_xact_commit_timestamp(xmin)) from club_access_log where club_id = c.id and action = 'club_approved')) late_setup,
      (select count(*)::int from club_access_log l where l.club_id = c.id and l.action = 'club_published'
         and pg_xact_commit_timestamp(l.xmin) < coalesce((select min(pg_xact_commit_timestamp(xmin)) from club_access_log where club_id = c.id and action = 'club_approved'), 'infinity')) early_pub
    from clubs c where c.id = $1`, [club, ADM]);
  if (s.approved) stats.approved++; if (s.active) stats.published++;
  if (s.active && !s.approved) stats.violations.push(`I1 round ${i}: visible but not approved`);
  if (s.approved && (s.owners < 1 || s.approvals !== 1)) stats.violations.push(`I2 round ${i}: approved with ${s.owners} owners, ${s.approvals} approval rows`);
  if (s.late_setup > 0) stats.violations.push(`I3 round ${i}: ${s.late_setup} set-up writes committed after the approval`);
  if (s.early_pub > 0) stats.violations.push(`I4 round ${i}: ${s.early_pub} publications committed before the approval`);
}
for (const c of [a, b, o, d, srv]) await c.end();
console.log(JSON.stringify({ rounds: stats.rounds, ok: stats.ok, approved: stats.approved, published_at_end: stats.published, refused: stats.refused,
  deadlocks: stats.deadlocks, unexpected: stats.unexpected.slice(0, 20), unexpected_count: stats.unexpected.length, violations: stats.violations }, null, 1));
const pass = stats.deadlocks === 0 && stats.unexpected.length === 0 && stats.violations.length === 0 && stats.approved > 0;
console.log(pass ? "SETUP STRESS: PASS" : "SETUP STRESS: FAIL"); process.exit(pass ? 0 : 1);
