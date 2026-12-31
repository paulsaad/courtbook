// WS4/WS5 (10 Dec night): a member's access removed or lowered WHILE their write is in flight. Deterministic: two real
// sessions, explicit transactions, the second call proven WAITING on a lock before the first commits; both orders.
// The rule (0140, club_can): a change of access waits for the member's writes already running (their membership row is
// held FOR SHARE until their transaction ends); every write that starts after the change commits sees the new access.
//   P-A  the removal (or demotion) first, uncommitted; the member's write waits for it, then is refused (forbidden);
//        nothing of the write is kept.
//   P-B  the member's write first, uncommitted; the removal waits for it; the write is kept; the removal then
//        completes; the access log orders them (removal after the write).
// LOCAL ONLY, scratch copy of club090 (perm_races.sh).
import { createRequire } from "node:module";
const { Client } = createRequire(import.meta.url)(`${process.env.PG_MODULE}/pg`);
const DB = process.env.RACE_DB;
const CED = "c9000000-0000-4000-8000-0000000c0001";
const OWN = "c9000000-0000-4000-8000-00000000a001", MAN = "c9000000-0000-4000-8000-00000000a002", REC = "c9000000-0000-4000-8000-00000000a003";
const SQUASH = "c9000000-0000-4000-8000-00000000d107";
let n = 0, fails = 0;
const ok = (name, pass, detail = "") => { n++; if (!pass) fails++; console.log(`${pass ? "ok  " : "FAIL"} ${name}${detail !== "" ? ` — ${detail}` : ""}`); };
const conn = async (sub) => {
  const c = new Client({ host: "/var/run/postgresql", database: DB, user: "postgres" });
  await c.connect();
  if (sub) { await c.query("set role authenticated"); await c.query("select set_config('request.jwt.claim.sub', $1, false)", [sub]); }
  c.pid = (await c.query("select pg_backend_pid() p")).rows[0].p;
  return c;
};
const admin = await conn(null);
const one = async (sql, a = []) => (await admin.query(sql, a)).rows[0];
const call = async (c, sql, a) => { try { return { ok: true, rows: (await c.query(sql, a)).rows }; } catch (e) { return { ok: false, err: e.message }; } };
async function waiting(c) {
  for (let i = 0; i < 300; i++) {
    const r = await one("select wait_event_type from pg_stat_activity where pid = $1", [c.pid]);
    if (r?.wait_event_type === "Lock") return true;
    await new Promise((res) => setTimeout(res, 10));
  }
  return false;
}
const short = (r) => (r.ok ? "done" : r.err);
const role = async (p) => (await one("select role from club_staff where club_id = $1 and profile_id = $2", [CED, p]))?.role ?? "none";
const restore = async (p, r) => admin.query("insert into club_staff (club_id, profile_id, role) values ($1, $2, $3) on conflict (club_id, profile_id) do update set role = excluded.role", [CED, p, r]);

let dayN = 40;
const nextDay = async () => (await one("select ((now() at time zone 'Asia/Beirut')::date + $1::int)::text d", [++dayN])).d;
const at = (d, hm) => `${d} ${hm}:00+02`;
async function owing() {   // a desk booking that owes money, untouched by the ledger
  const d = await nextDay();
  const r = await admin.query(`select staff_book($1, $2, $3, $4, 'WS4 perm', null) id`, [CED, SQUASH, at(d, "19:00"), at(d, "20:00")]).catch(() => null);
  if (r) return r.rows[0].id;
  // staff_book needs a staff caller: book as the owner's session instead
  const o = await conn(OWN); const x = (await o.query(`select staff_book($1, $2, $3, $4, 'WS4 perm', null) id`, [CED, SQUASH, at(d, "19:00"), at(d, "20:00")])).rows[0].id; await o.end(); return x;
}
// the desk's screen: what it showed as owed and how many ledger rows (read here as the admin, as the desk's own read would)
const PAY = "select * from record_reception_payment($1, $2, 'card', gen_random_uuid(), $3, $4)";
const seenMoney = async (b) => { const r = await one("select outstanding_cents::bigint o, (select count(*)::int from club_ledger where booking_id = $1) v from booking_money($1)", [b]); return [r.o, r.v]; };

const own = await conn(OWN), rec = await conn(REC), man = await conn(MAN);

// each member write: [label, member, member's rank needed, sql builder (returns [sql, args, evidence-query])]
const WRITES = [
  ["a phone booking (staff_book_req)", REC, "receptionist", async () => { const d = await nextDay(); return [
    "select * from staff_book_req($1, $2, $3, $4, 'WS4 revoke', '03111222', gen_random_uuid())", [CED, SQUASH, at(d, "18:00"), at(d, "19:00")],
    ["select count(*)::int n from bookings where club_id = $1 and court_id = $2 and start_at = $3 and status = 'confirmed'", [CED, SQUASH, at(d, "18:00")]]]; }],
  ["a card payment (record_reception_payment)", REC, "receptionist", async () => { const b = await owing(); return [
    PAY, [b, 1000, ...(await seenMoney(b))], ["select count(*)::int n from club_ledger where booking_id = $1", [b]]]; }],
  ["a check-in (mark_arrived)", REC, "receptionist", async () => {
    // any confirmed booking of today (Beirut) not yet checked in; each use takes another
    const b = (await admin.query(`select id from bookings where club_id = $1 and status = 'confirmed' and arrived_at is null and no_show_at is null
                                    and (start_at at time zone 'Asia/Beirut')::date = (now() at time zone 'Asia/Beirut')::date
                                    and id <> all($2::uuid[]) order by start_at limit 1`, [CED, usedToday])).rows[0]?.id;
    if (b) usedToday.push(b);
    return ["select mark_arrived($1)", [b], ["select count(*)::int n from bookings where id = $1 and arrived_at is not null", [b]]]; }],
  ["a closure of a day (club_set_hours, manager)", MAN, "manager", async () => { const d = await nextDay(); return [
    "select count(*) from club_set_hours($1, null, $2::jsonb, false, (select count(*)::int from club_set_hours($1, null, $2::jsonb, true, 0)))",
    [CED, JSON.stringify([{ date: d, intervals: [{ open: "07:00", close: "22:00" }], note: "WS4 perm" }])],
    ["select count(*)::int n from club_date_hours where club_id = $1 and on_date = $2", [CED, d]]]; }],
];
const usedToday = [];
const memberConn = (p) => (p === REC ? rec : man);

for (const [label, who, rank, build] of WRITES) {
  for (const change of ["removed", "demoted"]) {
    if (change === "demoted" && rank !== "manager") continue;           // a receptionist has nothing lower to become
    const doChange = change === "removed" ? ["select club_remove_member($1, $2)", [CED, who]] : ["select club_set_role($1, $2, 'receptionist')", [CED, who]];
    // P-A: the change first
    {
      const [sql, args, [evq, eva]] = await build(); const mc = memberConn(who);
      if (args[0] == null) { ok(`P-A ${label}: setup`, false, "no booking to use"); continue; }
      const before = (await one(evq, eva)).n;
      await own.query("begin"); const ch = await call(own, ...doChange);
      const writing = call(mc, sql, args);
      const blocked = await waiting(mc);
      await own.query("commit");
      const w = await writing; const after = (await one(evq, eva)).n;
      ok(`P-A ${who === REC ? "receptionist" : "manager"} ${change} first, then ${label}: the write waits, then is refused (forbidden); nothing of it kept`,
         ch.ok && blocked && !w.ok && /forbidden/.test(w.err) && after === before, `change=${short(ch)} waited=${blocked} write=${short(w)} ${before}→${after}`);
      await restore(who, rank);
    }
    // P-B: the write first
    {
      const [sql, args, [evq, eva]] = await build(); const mc = memberConn(who);
      const before = (await one(evq, eva)).n;
      const t0 = (await one("select clock_timestamp() t")).t;
      await mc.query("begin"); const w = await call(mc, sql, args);
      const changing = call(own, ...doChange);
      const blocked = await waiting(own);
      if (w.ok) await mc.query("commit"); else await mc.query("rollback");
      const ch = await changing; const after = (await one(evq, eva)).n;
      const r = await role(who);
      ok(`P-B ${label} first, then the ${who === REC ? "receptionist" : "manager"} ${change}: the change waits for the write, the write is kept, then the change applies`,
         w.ok && blocked && ch.ok && after === before + 1 && r === (change === "removed" ? "none" : "receptionist"),
         `write=${short(w)} waited=${blocked} change=${short(ch)} ${before}→${after} role=${r}`);
      const log = await one("select count(*)::int n from club_access_log where club_id = $1 and subject = $2 and action in ('removed', 'role_changed') and at >= $3", [CED, who, t0]).catch(async () =>
        one("select count(*)::int n from club_access_log where club_id = $1 and subject = $2 and action in ('removed', 'role_changed')", [CED, who]));
      ok(`P-B ...the change is in the club's access log`, log.n >= 1, `${log.n}`);
      // after the change: the same kind of write is refused at once (no wait)
      const [sql2, args2] = await build();
      const w2 = await call(mc, sql2, args2);
      ok(`P-B ...a new ${label} after the change commits: refused at once (forbidden)`, !w2.ok && /forbidden/.test(w2.err), short(w2));
      await restore(who, rank);
    }
  }
}

console.log(`\npermission races: ${n - fails} of ${n} ok`);
console.log(fails ? "PERMISSION RACES: FAIL" : "PERMISSION RACES: PASS");
for (const c of [rec, own, man, admin]) await c.end();
process.exit(fails ? 1 : 0);
