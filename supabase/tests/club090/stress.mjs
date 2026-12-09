// 0.9.0 club money under concurrency (C4): many real database sessions at once on a scratch copy of club090.
// LOCAL ONLY. Each session is a member of the club (set role authenticated + request.jwt.claim.sub), as PostgREST does.
//   node supabase/tests/club090/stress.mjs   (DB, PG_MODULE from stress.sh)
import { createRequire } from "node:module";
const { Client } = createRequire(import.meta.url)(`${process.env.PG_MODULE}/pg`);
const DB = process.env.STRESS_DB;
const CED = "c9000000-0000-4000-8000-0000000c0001";
const REC = "c9000000-0000-4000-8000-00000000a003", MAN = "c9000000-0000-4000-8000-00000000a002", OWN = "c9000000-0000-4000-8000-00000000a001";
let n = 0, fails = 0;
const ok = (name, pass, detail = "") => { n++; if (!pass) fails++; console.log(`${pass ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`); };
const conn = async (sub) => {
  const c = new Client({ host: "/var/run/postgresql", database: DB, user: "postgres" });
  await c.connect();
  if (sub) { await c.query("set role authenticated"); await c.query("select set_config('request.jwt.claim.sub', $1, false)", [sub]); }
  return c;
};
const admin = await conn(null);
const one = async (sql, args = []) => (await admin.query(sql, args)).rows[0];
const call = async (c, sql, args) => { try { return { ok: true, row: (await c.query(sql, args)).rows[0] }; } catch (e) { return { ok: false, err: e.message, code: e.code }; } };
const uuid = () => crypto.randomUUID();
// a booking that owes something and has no ledger rows: a fresh one per scenario
async function owingBooking() {
  return one(`select b.id, m.outstanding_cents from bookings b cross join lateral booking_money(b.id) m
               where b.club_id = $1 and m.outstanding_cents > 0 and m.paid_cents = 0 and not m.paid_online
                 and not exists (select 1 from club_ledger l where l.booking_id = b.id) order by b.start_at limit 1`, [CED]);
}
const ledger = async (booking) => one(`select count(*)::int n, coalesce(sum(amount_cents), 0)::int s from club_ledger where booking_id = $1 and kind = 'payment'`, [booking]);
const N = Number(process.env.N ?? 24);

// S1: the same request id from N sessions at once (a retry while the first is still running): ONE row; every answer
// is that row (replayed), none is an error
{
  const b = await owingBooking(); const req = uuid();
  const cs = await Promise.all(Array.from({ length: N }, () => conn(REC)));
  const rs = await Promise.all(cs.map((c) => call(c, "select * from record_reception_payment($1, $2, 'card', $3)", [b.id, b.outstanding_cents, req])));
  const l = await ledger(b.id);
  ok(`S1 ${N} sessions, one request id: one payment recorded`, l.n === 1 && l.s === Number(b.outstanding_cents), JSON.stringify(l));
  const errs = rs.filter((r) => !r.ok).map((r) => r.err);
  ok(`S1 ...every session gets an answer, none an error`, errs.length === 0, [...new Set(errs)].join(" | "));
  ok(`S1 ...exactly one first answer, the rest are replays of the same entry`,
     rs.filter((r) => r.ok && !r.row.replayed).length === 1 && new Set(rs.filter((r) => r.ok).map((r) => String(r.row.entry_id))).size === 1);
  await Promise.all(cs.map((c) => c.end()));
}
// S2: N different request ids, each for the full amount, at once: one succeeds, the rest are refused; never overpaid
{
  const b = await owingBooking();
  const cs = await Promise.all(Array.from({ length: N }, () => conn(REC)));
  const rs = await Promise.all(cs.map((c) => call(c, "select * from record_reception_payment($1, $2, 'card', $3)", [b.id, b.outstanding_cents, uuid()])));
  const l = await ledger(b.id);
  ok(`S2 ${N} desks, the full amount each: one payment, never more than owed`, l.n === 1 && l.s === Number(b.outstanding_cents), JSON.stringify(l));
  ok(`S2 ...the others are told more_than_owed`, rs.filter((r) => !r.ok && /more_than_owed/.test(r.err)).length === N - 1, [...new Set(rs.map((r) => r.ok ? "ok" : r.err))].join(" | "));
  await Promise.all(cs.map((c) => c.end()));
}
// S3: N partial payments of 1/4 each, at once: exactly 4 recorded, the sum is the amount owed
{
  const b = await owingBooking(); const part = Math.floor(b.outstanding_cents / 4);
  const due = await one(`select outstanding_cents from booking_money($1)`, [b.id]);
  const cs = await Promise.all(Array.from({ length: N }, () => conn(REC)));
  const rs = await Promise.all(cs.map((c) => call(c, "select * from record_reception_payment($1, $2, 'card', $3)", [b.id, part, uuid()])));
  const l = await ledger(b.id);
  ok(`S3 ${N} partial payments of a quarter at once: exactly ${Math.floor(due.outstanding_cents / part)} recorded, never above what is owed`,
     l.n === Math.floor(due.outstanding_cents / part) && l.s <= due.outstanding_cents, JSON.stringify(l) + ` due ${due.outstanding_cents}`);
  ok(`S3 ...the rest refused by name`, rs.filter((r) => !r.ok).every((r) => /more_than_owed/.test(r.err)), [...new Set(rs.filter((r) => !r.ok).map((r) => r.err))].join(" | "));
  await Promise.all(cs.map((c) => c.end()));
}
// S4: the same person opens a cash drawer from N sessions at once: one drawer
{
  await admin.query(`update cash_sessions set closed_at = now(), counted_cents = 0 where club_id = $1 and opened_by = $2 and closed_at is null`, [CED, MAN]);
  const cs = await Promise.all(Array.from({ length: N }, () => conn(MAN)));
  const rs = await Promise.all(cs.map((c) => call(c, "select open_cash_session($1, 0) id", [CED])));
  const open = await one(`select count(*)::int n from cash_sessions where club_id = $1 and opened_by = $2 and closed_at is null`, [CED, MAN]);
  ok(`S4 ${N} sessions open the same person's drawer at once: one drawer`, open.n === 1, JSON.stringify(open));
  ok(`S4 ...the others are told session_already_open`, rs.filter((r) => !r.ok && /session_already_open/.test(r.err)).length === N - 1,
     [...new Set(rs.map((r) => r.ok ? "ok" : r.err))].join(" | "));
  await Promise.all(cs.map((c) => c.end()));
}
// S5: the receptionist's role is removed while N payments are being recorded: every payment that commits was made
// while the role existed (its row was locked FOR SHARE), and every call after the removal is refused
{
  const b = await owingBooking(); const part = 100;
  const cs = await Promise.all(Array.from({ length: N }, () => conn(REC)));
  const own = await conn(OWN);
  const rs = cs.map((c, i) => new Promise((res) => setTimeout(() => call(c, "select * from record_reception_payment($1, $2, 'card', $3)", [b.id, part, uuid()]).then(res), i * 8)));
  const removal = new Promise((res) => setTimeout(() => call(own, "select club_remove_member($1, $2)", [CED, REC]).then(res), N * 4));
  const all = await Promise.all([...rs, removal]);
  const rm = all.pop();
  const after = await call(cs[0], "select * from record_reception_payment($1, 100, 'card', $2)", [b.id, uuid()]);
  ok("S5 the removal itself succeeds", rm.ok, rm.err);
  ok("S5 after the removal: the next call is refused (forbidden)", !after.ok && /forbidden/.test(after.err), after.err ?? "succeeded");
  const l = await ledger(b.id);
  const okCount = all.filter((r) => r.ok).length;
  ok("S5 every committed payment was answered as recorded, and nothing else was written", l.n === okCount, `${l.n} rows, ${okCount} ok answers`);
  ok("S5 the removal fell in the middle (some recorded before it, some refused after it)", okCount > 0 && okCount < N, `${okCount} of ${N}`);
  ok("S5 every refusal names the reason (forbidden), no other error", all.filter((r) => !r.ok).every((r) => /forbidden/.test(r.err)), [...new Set(all.filter((r) => !r.ok).map((r) => r.err))].join(" | "));
  await Promise.all([...cs, own].map((c) => c.end()));
}
// S6: reads under load: club_overview and club_money_day from N sessions while payments are recorded; nothing fails
{
  const b = await owingBooking();
  const cs = await Promise.all(Array.from({ length: N }, () => conn(MAN)));
  const t0 = Date.now();
  const rs = await Promise.all(cs.map((c, i) => i % 3 === 0
    ? call(c, "select * from record_reception_payment($1, 100, 'card', $2)", [b.id, uuid()])
    : call(c, i % 3 === 1 ? "select club_overview($1) o" : "select count(*) from club_money_day($1, (now() at time zone 'Asia/Beirut')::date)", [CED])));
  const ms = Date.now() - t0;
  ok(`S6 ${N} sessions reading the overview and the money day while payments are recorded: no error`, rs.every((r) => r.ok || /more_than_owed/.test(r.err)), [...new Set(rs.filter((r) => !r.ok).map((r) => r.err))].join(" | "));
  ok(`S6 ...all answered within 5 s (${ms} ms)`, ms < 5000);
  await Promise.all(cs.map((c) => c.end()));
}
// S7: the owner's waiver sent N times at once with one request id: one entry, every answer the same entry
{
  const b = await owingBooking(); const req = uuid();
  const cs = await Promise.all(Array.from({ length: N }, () => conn(OWN)));
  const rs = await Promise.all(cs.map((c) => call(c, "select owner_money_entry($1, 'waiver', 500, null, 'stress', $2) id", [b.id, req])));
  const w = await one("select count(*)::int n from club_ledger where booking_id = $1 and kind = 'waiver'", [b.id]);
  ok(`S7 ${N} sessions, one owner waiver request: one entry, every answer that entry`, w.n === 1 && rs.every((r) => r.ok)
     && new Set(rs.map((r) => String(r.row.id))).size === 1, `${w.n} entries; ${[...new Set(rs.map((r) => r.ok ? "ok" : r.err))].join(" | ")}`);
  await Promise.all(cs.map((c) => c.end()));
}
// S8: a receptionist's void sent N times at once with one request id: one void, every answer that void
{
  const b = await owingBooking(); const rec2 = "c9000000-0000-4000-8000-00000000a002";   // the manager (still a member)
  const m = await conn(rec2);
  const pay = await call(m, "select * from record_reception_payment($1, 300, 'card', $2)", [b.id, uuid()]);
  const req = uuid();
  const cs = await Promise.all(Array.from({ length: N }, () => conn(rec2)));
  const rs = await Promise.all(cs.map((c) => call(c, "select void_reception_payment($1, 'stress', $2) id", [pay.row.entry_id, req])));
  const v = await one("select count(*)::int n from club_ledger where voids_id = $1", [pay.row.entry_id]);
  ok(`S8 ${N} sessions, one void request: one void, every answer that void`, pay.ok && v.n === 1 && rs.every((r) => r.ok)
     && new Set(rs.map((r) => String(r.row.id))).size === 1, `${v.n} voids; ${[...new Set(rs.map((r) => r.ok ? "ok" : r.err))].join(" | ")}`);
  const again = await call(m, "select void_reception_payment($1, 'stress', $2) id", [pay.row.entry_id, uuid()]);
  ok("S8 ...a void with a NEW request id for the same payment is refused (already_voided)", !again.ok && /already_voided/.test(again.err), again.err);
  await Promise.all([m, ...cs].map((c) => c.end()));
}
await admin.end();
console.log(`\n${n} checks, ${fails} failed`);
console.log(fails ? "CLUB MONEY STRESS: FAIL" : "CLUB MONEY STRESS: PASS");
process.exit(fails ? 1 : 0);
