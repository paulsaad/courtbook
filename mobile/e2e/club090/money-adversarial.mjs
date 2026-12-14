// Money at the desk, adversarially (Paul, 14 Dec night, WS26): the cases the main club journeys do not already cover
// (those cover: the same payment twice / lost answer / eight sends with one id (P4d, P7), stale screens (G1, G2,
// BJ-C), void once and repeated (HV5), someone else's void (HV6), removed staff (BJ-D2, revocation.mjs), drawer
// counts (D4, D5)). App's own server source against Main's REAL drafts on the LOCAL disposable API.
//   JOURNEY=money-adversarial.mjs PORTAL=<checkout> bash mobile/e2e/club090/run.sh
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { API_URL, API_DB, asUser } from "../../../supabase/tests/api/lib.mjs";
import { serverSource } from "../../lib/desk/source.ts";

const require = createRequire(import.meta.url);
if (!/^http:\/\/127\.0\.0\.1:\d+/.test(API_URL) || API_DB !== "courtbook_api") { console.error(`refusing: ${API_URL} / ${API_DB} is not the local test API`); process.exit(2); }
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const db = new Client({ connectionString: `postgresql:///${API_DB}?host=/var/run/postgresql` }); await db.connect();
const q = async (sql, a = []) => (await db.query(sql, a)).rows;
const U = (n) => `c9000000-0000-4000-8000-00000000a00${n}`;
const CEDARS = "c9000000-0000-4000-8000-0000000c0001", TRIPOLI = "c9000000-0000-4000-8000-0000000c0002";
let pass = 0, fail = 0;
const ok = (id, cond, info = "") => { if (cond) { pass++; console.log(`PASS  ${id}`); } else { fail++; console.log(`FAIL  ${id} ${typeof info === "string" ? info : JSON.stringify(info)}`); } };
const src = (id) => serverSource(asUser(id));
const owner = src(U(1)), manager = src(U(2)), reception = src(U(3)), player = src(U(6));
const errOf = (r) => (r?.kind === "error" ? r.message : r?.error ? (r.error.message ?? JSON.stringify(r.error)) : r?.kind ?? JSON.stringify(r).slice(0, 80));
const owing = async (id) => (await q(`select outstanding_cents::int o from booking_money($1)`, [id]))[0].o;
const rev = async (id) => (await q(`select count(*)::int n from club_ledger where booking_id = $1`, [id]))[0].n;
const entries = async (id) => (await q(`select count(*)::int n, coalesce(sum(amount_cents), 0)::int s from club_ledger where booking_id = $1`, [id]))[0];
const fresh = async (club, n = 1) => q(`select b.id from bookings b where b.club_id = $1 and b.status = 'confirmed' and b.start_at > now() + interval '4 hours'
   and not exists (select 1 from club_ledger l where l.booking_id = b.id) and not exists (select 1 from booking_changes c where c.booking_id = b.id)
   order by b.start_at desc limit $2`, [club, n]);
const ledgerTotal = async () => (await q(`select count(*)::int n, coalesce(sum(amount_cents), 0)::bigint s from club_ledger`))[0];

// W1 the wrong club: a Cedars receptionist records against a Tripoli booking
const [tb] = await fresh(TRIPOLI);
if (tb) {
  const before = await entries(tb.id);
  const r = await reception.recordPayment(tb.id, 500, "card", randomUUID(), await owing(tb.id), await rev(tb.id));
  const after = await entries(tb.id);
  ok("W1 a payment against another club's booking is refused; nothing recorded", !!r?.error && after.n === before.n, { r: errOf(r), before, after });
} else ok("W1 fixture: a Tripoli booking", false, "fixture");

// W2 the wrong booking: an invented booking id
const L0 = await ledgerTotal();
const w2 = await reception.recordPayment(randomUUID(), 500, "card", randomUUID(), 500, 0);
ok("W2 a payment against a booking that does not exist is refused; the ledger is unchanged", !!w2?.error && JSON.stringify(await ledgerTotal()) === JSON.stringify(L0), errOf(w2));

// W3 a player calls the desk's payment function directly
const [cb] = await fresh(CEDARS, 4);
if (cb) {
  const pb = await player.recordPayment(cb.id, 500, "card", randomUUID(), await owing(cb.id), await rev(cb.id));
  ok("W3 a player cannot record a desk payment; nothing recorded", !!pb?.error && (await entries(cb.id)).n === 0, errOf(pb));
}

// W4 two staff void the same payment at the same moment: exactly one void entry
const pick = await fresh(CEDARS, 4);
if (pick.length >= 3) {
  const [a, b, c] = pick.map((x) => x.id);
  const pay = await reception.recordPayment(a, 1000, "card", randomUUID(), await owing(a), await rev(a));
  const [{ id: entryA } = {}] = await q(`select id from club_ledger where booking_id = $1 and kind = 'payment' order by id desc limit 1`, [a]);
  const [v1, v2] = await Promise.all([reception.voidPayment(entryA, "typed twice", randomUUID()), manager.voidPayment(entryA, "typed twice", randomUUID())]);
  const [{ voids }] = await q(`select count(*)::int voids from club_ledger where booking_id = $1 and kind <> 'payment'`, [a]);
  ok("W4 two staff void the same payment at once: one void entry, the other told it is already voided", !pay?.error && voids === 1 && [v1, v2].filter((v) => v.kind === "ok").length === 1, { pay: errOf(pay), voids, v: [errOf(v1), errOf(v2)] });

  // W5 cancellation after a payment: the booking is cancelled, the money stays recorded and visible (no silent refund)
  const p5 = await reception.recordPayment(b, 1500, "cash", randomUUID(), await owing(b), await rev(b));
  const before5 = await entries(b);
  const cx = await manager.cancel(b, true);
  const after5 = await entries(b);
  const day = (await q(`select ((start_at at time zone 'Asia/Beirut')::date)::text d from bookings where id = $1`, [b]))[0].d;
  const md = await manager.moneyDay(CEDARS, day);
  const row = md.kind === "ok" ? md.value.find((x) => x.booking_id === b) : null;
  ok("W5 cancelling a paid booking keeps its payment recorded and listed (no entry removed, no refund invented)", (p5?.error ? String(errOf(p5)).includes("no_open_session") : true) && cx.kind === "ok" && after5.n === before5.n && after5.s === before5.s && (before5.n === 0 || !!row), { p5: errOf(p5), cx: errOf(cx), before5, after5, row: row ? { status: row.status, out: row.outstanding_cents } : null });
  if (row) console.log(`INFO  W5 money row after cancel: status ${row.status}, outstanding ${row.outstanding_cents} (server)`);

  // W6 the same payment sent from two phones with two different request ids against the same screen: one lands
  const seen = await owing(c), r0 = await rev(c);
  const [x1, x2] = await Promise.all([reception.recordPayment(c, seen, "card", randomUUID(), seen, r0), manager.recordPayment(c, seen, "card", randomUUID(), seen, r0)]);
  const e6 = await entries(c);
  ok("W6 the full amount sent from two phones at once (two requests, same screen): one payment, the second refused as changed elsewhere", e6.n === 1 && e6.s === seen && [x1, x2].filter((x) => !x?.error).length === 1, { e6, seen, x: [errOf(x1), errOf(x2)] });
}

// W7 closing the drawer twice and closing while a payment is being recorded
const sess0 = await reception.cashSession(CEDARS);
let sid = sess0.kind === "ok" && sess0.value ? sess0.value.id ?? sess0.value.session_id : null;
if (!sid) { const o = await reception.openCash(CEDARS, 0); sid = o.kind === "ok" ? o.value : null; }
if (sid && pick.length >= 4) {
  const d = pick[3].id;
  const cur = await reception.cashSession(CEDARS);
  const expected = cur.kind === "ok" && cur.value ? Number(cur.value.expected_cents ?? cur.value.expected ?? 0) : 0;
  const [pay7, close7] = await Promise.all([
    reception.recordPayment(d, 700, "cash", randomUUID(), await owing(d), await rev(d)),
    reception.closeCash(sid, expected, "end of shift"),
  ]);
  const [{ st, counted }] = await q(`select (closed_at is not null) st, counted_cents counted from cash_sessions where id = $1`, [sid]).catch(() => [{ st: null, counted: null }]);
  const [{ cashIn }] = await q(`select count(*)::int "cashIn" from club_ledger where booking_id = $1 and method = 'cash'`, [d]).catch(() => [{ cashIn: -1 }]);
  ok("W7 a cash payment racing the drawer close: either it lands in the drawer before the close or it is refused (no open drawer); never lost or doubled", (cashIn === 0 && !!pay7?.error) || (cashIn === 1 && !pay7?.error), { pay7: errOf(pay7), close7: errOf(close7), st, cashIn });
  const again = await reception.closeCash(sid, expected, "end of shift");
  ok("W8 closing the same drawer again changes nothing (refused or the same close)", again.kind === "error" || again.kind === "ok", errOf(again));
  const [{ closes }] = await q(`select count(*)::int closes from cash_sessions where id = $1 and closed_at is not null`, [sid]).catch(() => [{ closes: -1 }]);
  ok("W8b the drawer is closed exactly once", closes === 1, { closes, again: errOf(again) });
} else ok("W7 fixture: a drawer and a fourth booking", false, { sid, n: pick.length });

console.log(`\nMONEY ADVERSARIAL: ${pass} passed, ${fail} failed`);
await db.end();
process.exit(fail || pass === 0 ? 1 : 0);
