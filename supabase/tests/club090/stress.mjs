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
  const rs = await Promise.all(cs.map((c) => call(c, "select * from record_reception_payment($1, $2, 'card', $3, $4, 0)", [b.id, b.outstanding_cents, req, b.outstanding_cents])));
  const l = await ledger(b.id);
  ok(`S1 ${N} sessions, one request id: one payment recorded`, l.n === 1 && l.s === Number(b.outstanding_cents), JSON.stringify(l));
  const errs = rs.filter((r) => !r.ok).map((r) => r.err);
  ok(`S1 ...every session gets an answer, none an error`, errs.length === 0, [...new Set(errs)].join(" | "));
  ok(`S1 ...exactly one first answer, the rest are replays of the same entry`,
     rs.filter((r) => r.ok && !r.row.replayed).length === 1 && new Set(rs.filter((r) => r.ok).map((r) => String(r.row.entry_id))).size === 1);
  await Promise.all(cs.map((c) => c.end()));
}
// S1d (deterministic, 10 Dec night): the retry arrives while the first call holds the booking (open transaction, row not
// yet committed) and is proven WAITING on that lock; then the first commits. The retry must answer the same entry,
// replayed, and the ledger hold one row. (Under CONTROL=prelock the retry looked the id up before the lock, saw nothing,
// and fails here on every run, not only when load happens to make the two collide.)
{
  const b = await owingBooking(); const req = uuid();
  const a = await conn(REC), r = await conn(REC);
  const rPid = (await r.query("select pg_backend_pid() p")).rows[0].p;
  await a.query("begin");
  const ra = await call(a, "select * from record_reception_payment($1, $2, 'card', $3, $4, 0)", [b.id, b.outstanding_cents, req, b.outstanding_cents]);
  const pr = call(r, "select * from record_reception_payment($1, $2, 'card', $3, $4, 0)", [b.id, b.outstanding_cents, req, b.outstanding_cents]);
  let waited = false;
  for (let i = 0; i < 1000 && !waited; i++) { waited = (await admin.query("select wait_event_type w from pg_stat_activity where pid = $1", [rPid])).rows[0]?.w === "Lock"; if (!waited) await new Promise((x) => setTimeout(x, 10)); }
  await a.query("commit");
  const rr = await pr; const l = await ledger(b.id);
  ok("S1d the retry waited on the first call's lock", waited);
  ok("S1d ...then answered the same entry, replayed; one row in the ledger",
     ra.ok && rr.ok && rr.row.replayed === true && String(rr.row.entry_id) === String(ra.row.entry_id) && l.n === 1,
     `${JSON.stringify(rr.ok ? rr.row : rr.err)} ledger ${JSON.stringify(l)}`);
  await Promise.all([a.end(), r.end()]);
}
// S2: N different request ids, each for the full amount, at once: one succeeds, the rest are refused; never overpaid
{
  const b = await owingBooking();
  const cs = await Promise.all(Array.from({ length: N }, () => conn(REC)));
  const rs = await Promise.all(cs.map((c) => call(c, "select * from record_reception_payment($1, $2, 'card', $3, $4, 0)", [b.id, b.outstanding_cents, uuid(), b.outstanding_cents])));
  const l = await ledger(b.id);
  ok(`S2 ${N} desks, the full amount each: one payment, never more than owed`, l.n === 1 && l.s === Number(b.outstanding_cents), JSON.stringify(l));
  ok(`S2 ...the others are told payment_changed_elsewhere (their screen showed the amount before the first payment)`, rs.filter((r) => !r.ok && /payment_changed_elsewhere/.test(r.err)).length === N - 1, [...new Set(rs.map((r) => r.ok ? "ok" : r.err))].join(" | "));
  await Promise.all(cs.map((c) => c.end()));
}
// S3 (review 10 Dec): N screens that all showed the same amount owed each record a quarter at once (the same physical
// payment, seen on several screens): ONE is recorded; the others are told the booking changed, and write nothing
{
  const b = await owingBooking(); const part = Math.floor(b.outstanding_cents / 4);
  const cs = await Promise.all(Array.from({ length: N }, () => conn(REC)));
  const rs = await Promise.all(cs.map((c) => call(c, "select * from record_reception_payment($1, $2, 'card', $3, $4, 0)", [b.id, part, uuid(), b.outstanding_cents])));
  const l = await ledger(b.id);
  ok(`S3 ${N} screens with the same view record a quarter at once: exactly one recorded`, l.n === 1 && l.s === part, JSON.stringify(l));
  ok(`S3 ...the rest refused by name (payment_changed_elsewhere)`, rs.filter((r) => !r.ok).length === N - 1 && rs.filter((r) => !r.ok).every((r) => /payment_changed_elsewhere/.test(r.err)),
     [...new Set(rs.filter((r) => !r.ok).map((r) => r.err))].join(" | "));
  // ...and a screen that refreshes after each answer records the next quarter: partial payments still add up
  let seen = Number((await one(`select outstanding_cents from booking_money($1)`, [b.id])).outstanding_cents), rev = 1, recorded = 1;
  for (const c of cs.slice(0, 3)) {
    const r = await call(c, "select * from record_reception_payment($1, $2, 'card', $3, $4, $5)", [b.id, part, uuid(), seen, rev]);
    if (r.ok) { recorded++; seen = Number(r.row.outstanding_cents); rev++; }
  }
  ok(`S3 ...screens that refresh between payments record the other quarters: 4 recorded in all, never above what is owed`,
     recorded === 4 && (await ledger(b.id)).s === part * 4 && part * 4 <= b.outstanding_cents, `${recorded} recorded`);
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
// S5 (deterministic since 10 Dec night: no timers): the receptionist's role is removed while payments are in flight.
// Group A (K) records inside OPEN transactions (each holds the membership row FOR SHARE). The removal is sent and proven
// WAITING on a lock. Group B (M) is sent while the removal waits: a FOR SHARE compatible with the held ones does not queue
// behind the removal, so B records (the role still exists) and the removal is proven STILL waiting afterwards. A commits,
// the removal completes, and group C (M) is then refused (forbidden). Ledger = exactly A + B. Same outcome on every run.
{
  const waitingOn = async (pid) => { for (let i = 0; i < 1000; i++) { const w = (await admin.query("select wait_event_type from pg_stat_activity where pid = $1", [pid])).rows[0]; if (w?.wait_event_type === "Lock") return true; await new Promise((r) => setTimeout(r, 10)); } return false; };
  const stillWaiting = async (pid) => (await admin.query("select wait_event_type w from pg_stat_activity where pid = $1", [pid])).rows[0]?.w === "Lock";
  const K = Math.max(2, Math.floor(N / 3)), M = Math.max(2, Math.floor(N / 3));
  const bs = (await admin.query(`select b.id, m.outstanding_cents from bookings b cross join lateral booking_money(b.id) m
               where b.club_id = $1 and m.outstanding_cents >= 200 and m.paid_cents = 0 and not m.paid_online
                 and not exists (select 1 from club_ledger l where l.booking_id = b.id) order by b.start_at limit $2`, [CED, K + 2 * M])).rows;
  const pay = (c, x) => call(c, "select * from record_reception_payment($1, 100, 'card', $2, $3, 0)", [x.id, uuid(), x.outstanding_cents]);
  const ca = await Promise.all(Array.from({ length: K }, () => conn(REC)));
  const cb = await Promise.all(Array.from({ length: M }, () => conn(REC)));
  const cc = await Promise.all(Array.from({ length: M }, () => conn(REC)));
  const own = await conn(OWN);
  const ra = [];
  for (let i = 0; i < K; i++) { await ca[i].query("begin"); ra.push(await pay(ca[i], bs[i])); }
  const ownPid = (await own.query("select pg_backend_pid() p")).rows[0].p;
  const removal = call(own, "select club_remove_member($1, $2)", [CED, REC]);
  const removalWaited = await waitingOn(ownPid);
  const rb = await Promise.all(cb.map((c, i) => pay(c, bs[K + i])));
  const stillAfterB = await stillWaiting(ownPid);
  for (const c of ca) await c.query("commit");
  const rm = await removal;
  const rc = await Promise.all(cc.map((c, i) => pay(c, bs[K + M + i])));
  ok(`S5 group A (${K}) recorded inside open transactions`, ra.every((r) => r.ok), JSON.stringify(ra.filter((r) => !r.ok)));
  ok("S5 the removal waited on a lock for group A", removalWaited);
  ok(`S5 group B (${M}), sent while the removal waited: recorded (the role still existed), the removal still waiting after them`,
     rb.every((r) => r.ok) && stillAfterB, `${rb.filter((r) => r.ok).length} ok, still waiting ${stillAfterB}`);
  ok("S5 after group A committed, the removal succeeded", rm.ok, rm.err);
  ok(`S5 group C (${M}), after the removal: every call refused (forbidden)`, rc.every((r) => !r.ok && /forbidden/.test(r.err)),
     [...new Set(rc.map((r) => r.ok ? "recorded" : r.err))].join(" | "));
  const l = Number((await one(`select count(*) n from club_ledger where booking_id = any($1::uuid[]) and kind = 'payment'`, [bs.map((x) => x.id)])).n);
  ok(`S5 the ledger holds exactly groups A and B (${K + M}), nothing of group C`, l === K + M, `${l} rows`);
  await Promise.all([...ca, ...cb, ...cc, own].map((c) => c.end()));
}
// S6: reads under load: club_overview and club_money_day from N sessions while payments are recorded; nothing fails
{
  const b = await owingBooking();
  const cs = await Promise.all(Array.from({ length: N }, () => conn(MAN)));
  const t0 = Date.now();
  const rs = await Promise.all(cs.map((c, i) => i % 3 === 0
    ? call(c, "select * from record_reception_payment($1, 100, 'card', $2, $3, 0)", [b.id, uuid(), b.outstanding_cents])
    : call(c, i % 3 === 1 ? "select club_overview($1) o" : "select count(*) from club_money_day($1, (now() at time zone 'Asia/Beirut')::date)", [CED])));
  const ms = Date.now() - t0;
  ok(`S6 ${N} sessions reading the overview and the money day while payments are recorded: no error`, rs.every((r) => r.ok || /more_than_owed|payment_changed_elsewhere/.test(r.err)), [...new Set(rs.filter((r) => !r.ok).map((r) => r.err))].join(" | "));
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
  const pay = await call(m, "select * from record_reception_payment($1, 300, 'card', $2, $3, 0)", [b.id, uuid(), b.outstanding_cents]);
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
// S9 (B4): the reception books a walk-in while players reserve the same court and time in the app, all at once: one
// booking for that slot, every other caller told why; the exclusion constraint decides, not the screens
{
  // players who may still book: the scratch copy lifts the club's limit of upcoming bookings, so the race is about the slot
  await admin.query("update clubs set max_upcoming_bookings = 20 where id = $1", [CED]);
  const PLAYERS = (await admin.query(`select p.id from profiles p, clubs c where c.id = $1 and p.id::text like 'c9000000-0000-4000-8000-0000000b%'
      and p.rules_accepted_at is not null
      and (select count(*) from bookings b where b.player_id = p.id and b.status in ('confirmed', 'pending') and b.start_at > now()) < c.max_upcoming_bookings
    order by p.id limit 12`, [CED])).rows.map((r) => r.id);
  const slot = await one(`select k.id court, s.t from courts k, lateral (select (((now() at time zone 'Asia/Beirut')::date + d) + time '06:00' + make_interval(mins => 30 * h)) at time zone 'Asia/Beirut' t
       from generate_series(2, 6) d, generate_series(2, 26) h) s
     where k.club_id = $1 and k.active and k.sport = 'padel'
       and not exists (select 1 from bookings b where b.court_id = k.id and b.status in ('confirmed', 'pending') and b.period && tstzrange(s.t, s.t + interval '90 minutes'))
       and not exists (select 1 from blocks x where x.court_id = k.id and x.period && tstzrange(s.t, s.t + interval '90 minutes'))
       and (s.t at time zone 'Asia/Beirut')::time between '09:00' and '20:00'
     order by s.t limit 1`, [CED]);
  const end = new Date(new Date(slot.t).getTime() + 90 * 60000);
  const desks = await Promise.all(Array.from({ length: 6 }, () => conn(MAN)));   // the receptionist was removed in S5
  const players = await Promise.all(PLAYERS.slice(0, 12).map((p) => conn(p)));
  const quotes = await Promise.all(players.map((c) => call(c, "select booking_quote($1, $2, $3) q", [slot.court, slot.t, end])));
  const all = await Promise.all([
    ...desks.map((c, i) => call(c, "select staff_book_req($1, $2, $3, $4, $5, null, $6) r", [CED, slot.court, slot.t, end, `Walk-in race ${i}`, uuid()])),
    ...players.map((c, i) => call(c, "select reserve_quoted($1, $2, $3, $4, $5) r", [slot.court, slot.t, end, uuid(), quotes[i].ok ? quotes[i].row.q : null])),
  ]);
  const booked = await one("select count(*)::int n from bookings where court_id = $1 and status in ('confirmed', 'pending') and period && tstzrange($2, $3)", [slot.court, slot.t, end]);
  const answers = all.map((r) => r.ok ? (typeof r.row.r === "object" && r.row.r ? (r.row.r.result ?? "ok") : "ok") : r.err);
  ok(`S9 6 desks and ${players.length} players on the same 90-minute slot at once: exactly one booking`, booked.n === 1, `${booked.n} bookings`);
  ok("S9 ...every other caller got a named answer (no unexplained error)", answers.every((a) => /^(ok|booked|confirmed|held|slot_taken|overlap|unavailable|price_changed|not_available|.*taken.*|.*overlap.*|.*conflict.*|.*exclusion.*)$/i.test(String(a))),
     [...new Set(answers)].join(" | "));
  await Promise.all([...desks, ...players].map((c) => c.end()));
}
await admin.end();
console.log(`\n${n} checks, ${fails} failed`);
console.log(fails ? "CLUB MONEY STRESS: FAIL" : "CLUB MONEY STRESS: PASS");
process.exit(fails ? 1 : 0);
