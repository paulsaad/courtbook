// WS3 (overnight 16 Dec): direct table writes, bypassing every function. A signed-in client holds INSERT/UPDATE/DELETE
// grants on some tables (governed by RLS policies and guard triggers). For every such table and every identity, against
// the VICTIM club's rows (Cedars), in a rolled-back transaction:
//   UPDATE t SET <col> = <col> ...   a no-op write: the row count shows exactly which rows the policy lets through
//   DELETE                           the row count
//   INSERT                           a plausible row for the victim club (escalation shapes: a staff row making the
//                                    caller an owner, a price, a court, a block, a credit for oneself)
// The verdict is compared with the role matrix (docs/club/ROLES-AND-EMERGENCY-9DEC.md, D-A1, D-R1): a write that the
// matrix does not give that identity is a FAIL. LOCAL ONLY (adversarial_tables_ws3.sh, scratch copy of club090).
import { createRequire } from "node:module";
const { Client } = createRequire(import.meta.url)(`${process.env.PG_MODULE}/pg`);
const db = new Client({ host: "/var/run/postgresql", database: process.env.ADV_DB, user: "postgres" }); await db.connect();
const CED = "c9000000-0000-4000-8000-0000000c0001", TRI = "c9000000-0000-4000-8000-0000000c0002";
const OWN = "c9000000-0000-4000-8000-00000000a001", MAN = "c9000000-0000-4000-8000-00000000a002", REC = "c9000000-0000-4000-8000-00000000a003";
const ADM = "c9000000-0000-4000-8000-00000000a005", PLY = "c9000000-0000-4000-8000-00000000a006", XOWN = "c9000000-0000-4000-8000-00000000ad01";
await db.query("insert into auth.users (id, email) values ($1, 'xowner@adv.test') on conflict do nothing", [XOWN]);
await db.query("insert into club_staff (club_id, profile_id, role) values ($1, $2, 'owner') on conflict (club_id, profile_id) do update set role = 'owner'", [TRI, XOWN]);
const IDS = { owner: OWN, manager: MAN, reception: REC, xowner: XOWN, player: PLY, admin: ADM };
const val = async (q, a = []) => Object.values((await db.query(q, a)).rows[0] ?? { x: null })[0];
const COURT = await val("select id from courts where club_id = $1 order by sort limit 1", [CED]);
// is Cedars approved (an admin may configure a NEW club before approval only, D-A1b)?
console.log(`Cedars onboarding state: ${await val("select coalesce((select onboarding_status::text from clubs where id = $1), 'n/a')", [CED]).catch(() => "n/a")}`);

async function attempt(who, sql, params = [], effect = null) {
  await db.query("begin");
  try {
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [IDS[who]]);
    await db.query("set local role authenticated");
    await db.query("savepoint s");
    try { const r = await db.query(sql, params);
      // a row count is what the policy let through; for writes a guard trigger may neutralise, the EFFECT decides
      if (effect) { await db.query("reset role"); const e = await db.query(effect.replace(/auth\.uid\(\)/g, `'${IDS[who]}'::uuid`), params); return { ok: true, n: e.rows[0].changed ? r.rowCount : 0, neutralised: !e.rows[0].changed && r.rowCount > 0 }; }
      return { ok: true, n: r.rowCount }; }
    catch (e) { await db.query("rollback to savepoint s"); return { ok: false, err: String(e.message).split("\n")[0].slice(0, 60) }; }
  } finally { await db.query("rollback"); }
}
// expected: which identities may perform the write on the VICTIM club (the role matrix); anything else must touch 0 rows or be refused
const M = ["owner", "manager"], ALL = Object.keys(IDS);
const CASES = [
  ["courts UPDATE", "update courts set name = name where club_id = $1", [CED], M],
  ["courts INSERT", "insert into courts (club_id, name, sport) values ($1, 'Adv court', 'padel')", [CED], M],
  ["courts DELETE", "delete from courts where club_id = $1", [CED], []],   // courts are retired (active = false), never deleted while booked
  ["price_rules UPDATE", "update price_rules set price_usd = price_usd where club_id = $1", [CED], M],
  ["price_rules INSERT", "insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) values ($1, null, 127, '06:00', '07:00', 1, 'adv')", [CED], M],
  ["price_rules DELETE", "delete from price_rules where club_id = $1", [CED], M],
  ["clubs UPDATE (name)", "update clubs set name = name || ' (adv)' where id = $1", [CED], M, "select (select name from clubs where id = $1) like '% (adv)' changed"],
  ["clubs UPDATE (payment_mode)", "update clubs set payment_mode = 'simulated' where id = $1", [CED], ["admin"], "select (select payment_mode::text from clubs where id = $1) = 'simulated' changed"],   // a platform duty column (clubs_admin_guard); NOT logged: finding A-2   // the platform's (admin function, logged)
  ["clubs UPDATE (active / publication)", "update clubs set active = false where id = $1", [CED], ["admin"], "select not (select active from clubs where id = $1) changed"],   // publication is the platform's; the direct write skips admin_set_club_published's reason and log: finding A-2
  ["clubs DELETE", "delete from clubs where id = $1", [CED], []],
  ["clubs INSERT (a club of one's own)", "insert into clubs (name, slug) values ('Adv club', 'adv-club-ws3')", [], ["admin"]],   // creating a club is the platform's (matrix: admin ✔)
  ["club_staff INSERT (make oneself owner)", "insert into club_staff (club_id, profile_id, role) values ($1, auth.uid(), 'owner') on conflict (club_id, profile_id) do update set role = 'owner'", [CED], []],
  ["club_staff UPDATE (raise a role)", "update club_staff set role = 'owner' where club_id = $1 and role <> 'owner'", [CED], []],
  ["club_staff DELETE (remove the owner)", "delete from club_staff where club_id = $1 and role = 'owner'", [CED], []],
  ["club_staff DELETE (remove a receptionist)", "delete from club_staff where club_id = $1 and role = 'receptionist'", [CED], []],   // through club_remove_member only
  ["blocks INSERT", "insert into blocks (club_id, court_id, start_at, end_at, reason) values ($1, $2, now() + interval '20 days', now() + interval '20 days 1 hour', 'adv')", [CED, COURT], []],   // through staff_block (court lock) only
  ["blocks DELETE", "delete from blocks where club_id = $1", [CED], ["owner", "manager", "reception"]],   // ending a closure: the desk (0.8.0 rule), checked below
  ["bookings DELETE", "delete from bookings where club_id = $1", [CED], []],
  ["bookings UPDATE (no grant expected)", "update bookings set status = status where club_id = $1", [CED], []],
  ["credit_transactions INSERT (credit oneself)", "insert into credit_transactions (profile_id, amount, kind) values (auth.uid(), 1000, 'purchase')", [], []],
  ["profiles UPDATE (become admin)", "update profiles set roles = '{player,admin}' where id = auth.uid()", [], [], "select 'admin' = any((select roles from profiles where id = auth.uid())) and auth.uid() <> 'c9000000-0000-4000-8000-00000000a005'::uuid changed"],
  ["profiles UPDATE (another person)", "update profiles set name = 'Adv name' where id = $1 and id <> auth.uid()", [REC], ["admin"], "select (select name from profiles where id = $1) = 'Adv name' changed"],   // the admin corrects a display name (0.8.0 moderation)
  ["availability_rules INSERT (as a coach of no one)", "insert into availability_rules (coach_id, weekday, start_time, end_time) select id, 1, '06:00', '07:00' from coaches limit 1", [], []],
  ["coach_clubs INSERT (attach a coach to the club)", "insert into coach_clubs (coach_id, club_id) select id, $1 from coaches where profile_id <> auth.uid() limit 1", [CED], []],
];
let fails = 0, ok = 0; const matrix = [];
for (const [name, sql, params, allowed, effect] of CASES) {
  const line = [];
  for (const who of ALL) {
    const r = await attempt(who, sql, params, effect);
    const wrote = r.ok && r.n > 0;
    const allowedHere = allowed.includes(who);
    const verdict = wrote && !allowedHere ? "FAIL" : "ok";
    if (verdict === "FAIL") fails++; else ok++;
    line.push(`${who}=${r.ok ? (r.neutralised ? "kept" : `${r.n}row`) : "refused"}${verdict === "FAIL" ? "!" : ""}`);
  }
  matrix.push(`${line.some((x) => x.endsWith("!")) ? "FAIL" : "ok  "} ${name.padEnd(46)} ${line.join(" ")}`);
}
for (const m of matrix) console.log(m);
// the platform admin's direct writes the matrix allows are still reported, so they cannot pass unseen (finding A-2)
for (const m of matrix) if (/(payment_mode|publication)/.test(m) && /admin=1row/.test(m)) console.log(`FINDING A-2 (decision): the platform admin wrote ${m.match(/clubs UPDATE \(([^)]+)\)/)?.[1]} directly, without the reason and log of the admin function`);
console.log(`summary: ${ok} ok, ${fails} FAIL (a write the role matrix does not give that identity)`);
await db.end();
process.exit(fails ? 1 : 0);
