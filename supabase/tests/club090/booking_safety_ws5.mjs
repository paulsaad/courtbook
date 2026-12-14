// WS5 (overnight 14 Dec): adversarial booking and money cases NOT already covered by contention.mjs (C1–C7),
// price.sh, payment_idem.sh, money_races and the lost-response suites. Scratch copy of club090. LOCAL ONLY.
// Ordering is deterministic where it matters: client 1 runs inside an open transaction and the others are proven waiting
// on a lock before it commits (as contention.mjs). The DATABASE is checked after each case, not only the answers.
//   B1  three players, overlapping slots of DIFFERENT lengths (60, 90, 120 min): exactly one wins; touching slots both win
//   B2  a manipulated accepted price (lower, higher, other court): refused, nothing recorded (no booking, no ledger row)
//   B3  player and desk cancel the same booking at once: one cancellation, one cause; the slot can be booked again
//   B4  the exact limits: start = now() refused (booking_started); the 6 h cut-off moves no money at an at-desk club
//   B5  one reservation token, N concurrent retries (lost answer): one booking; replays answer with the same booking
//   B6  one payment request id, N concurrent desks: one ledger row; a different amount under the same id: request_conflict
//   B7  void the same payment N times at once with one request id: one void; with a second id: refused (already voided)
//   B8  the drawer closed N times at once: one close; afterwards closing again is session_closed
//   B9  payment recorded while the desk cancels the same booking: serialised, no deadlock; ledger matches the answers
//   B10 a refused money call leaves nothing: another club's booking, zero amount, unknown method
// CONTROL (contention style, through the .sh): noquote (price check always equal) → B2 must FAIL;
//   nopaydedupe (payment request lookup never finds the first) → B6 must FAIL.
import { createRequire } from "node:module";
const { Client } = createRequire(import.meta.url)(`${process.env.PG_MODULE}/pg`);
const DB = process.env.CDB;
const CED = "c9000000-0000-4000-8000-0000000c0001";
const REC = "c9000000-0000-4000-8000-00000000a003", MAN = "c9000000-0000-4000-8000-00000000a002", OWN = "c9000000-0000-4000-8000-00000000a001";
let n = 0, fails = 0;
const ok = (name, pass, detail = "") => { n++; if (!pass) fails++; console.log(`${pass ? "ok  " : "FAIL"} ${name}${!pass && detail ? ` — ${detail}` : ""}`); };
const conn = async (sub) => {
  const c = new Client({ host: "/var/run/postgresql", database: DB, user: "postgres" }); await c.connect();
  await c.query("set lock_timeout = '20s'");
  if (sub) { await c.query("set role authenticated"); await c.query("select set_config('request.jwt.claim.sub', $1, false)", [sub]); }
  return c;
};
const admin = await conn(null);
const one = async (sql, a = []) => (await admin.query(sql, a)).rows[0];
const call = async (c, sql, a) => { try { return { ok: true, row: (await c.query(sql, a)).rows[0] }; } catch (e) { return { ok: false, err: e.message, code: e.code }; } };
const pidOf = async (c) => (await c.query("select pg_backend_pid() p")).rows[0].p;
const waiting = async (pid) => { for (let i = 0; i < 1500; i++) { if ((await admin.query("select wait_event_type w from pg_stat_activity where pid = $1", [pid])).rows[0]?.w === "Lock") return true; await new Promise((r) => setTimeout(r, 10)); } return false; };
const uuid = () => crypto.randomUUID();
const overlaps = async () => Number((await one(`select count(*) n from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id and a.period && b.period
  where a.status in ('confirmed', 'pending') and b.status in ('confirmed', 'pending')`)).n);
const BAD = ["40P01", "55P03", "40001", "XX000"];
const players = [];
for (let i = 0; i < 6; i++) {
  const id = `c9000000-0000-4000-8000-0000000f${String(i).padStart(4, "0")}`;
  await admin.query(`insert into auth.users (id, email) values ($1, $2) on conflict do nothing`, [id, `ws5p${i}@example.test`]);
  await admin.query(`update profiles set name = $2, rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1`, [id, `WS5 Player ${i}`]);
  players.push(id);
}
await admin.query(`update clubs set booking_window_days = 60, max_upcoming_bookings = 20, max_booking_minutes = greatest(max_booking_minutes, 120), payment_mode = 'at_desk' where id = $1`, [CED]);
let dayOffset = 40;
const day = async (h) => { dayOffset++; return (await one(`select (((now() at time zone 'Asia/Beirut')::date + $1::int) + $2::time) at time zone 'Asia/Beirut' s`, [dayOffset, h])).s; };
const plus = (t, m) => new Date(new Date(t).getTime() + m * 60000).toISOString();
const court = (await one(`select id from courts where club_id = $1 and active order by sort limit 1`, [CED])).id;
const quote = async (k, s, e) => (await one(`select booking_quote($1, $2, $3) q`, [k, s, e])).q;
const reserveSql = "select reserve_quoted($1, $2, $3, $4, $5::jsonb) r";
// the desk records against what it was shown: the outstanding amount and the ledger revision (0141 seen_required)
// (club_ledger itself is not readable by staff: the values are read here as the test's superuser and passed in)
const PAY = (amt, method = "cash") => `select entry_id x from record_reception_payment($1, ${amt}, '${method}', $2, $3, $4)`;
const seen = async (b) => [(await one("select outstanding_cents o from booking_money($1)", [b]))?.o ?? 0, Number((await one("select count(*) n from club_ledger where booking_id = $1", [b])).n)];

// concurrent(N calls): first inside an open transaction, the rest proven waiting, then all answers
async function concurrent(calls) {
  const cs = []; for (const m of calls) cs.push({ ...m, c: await conn(m.sub) });
  await cs[0].c.query("begin"); const first = await call(cs[0].c, cs[0].sql, cs[0].args);
  const rest = [], waited = [];
  for (let i = 1; i < cs.length; i++) { const pid = await pidOf(cs[i].c); rest.push(call(cs[i].c, cs[i].sql, cs[i].args)); waited.push(await waiting(pid)); }
  await cs[0].c.query(first.ok ? "commit" : "rollback");
  const all = [first, ...(await Promise.all(rest))]; await Promise.all(cs.map((x) => x.c.end()));
  return { all, waited };
}
const errs = (all) => [...new Set(all.filter((r) => !r.ok).map((r) => r.err))].join(" | ");
const booked = (r) => r.ok && ["booked", "held"].includes(r.row.r.result);

// B1 different lengths
{ const base = await day("18:00");
  const slots = [[base, plus(base, 60)], [plus(base, 30), plus(base, 120)], [plus(base, -30), plus(base, 90)]];
  const calls = []; for (let i = 0; i < 3; i++) { const [s, e] = slots[i]; calls.push({ sub: players[i], sql: reserveSql, args: [court, s, e, uuid(), JSON.stringify(await quote(court, s, e))] }); }
  const { all, waited } = await concurrent(calls);
  ok("B1 overlapping 60/90/120-min requests: the 2 later ones were proven waiting", waited.every(Boolean));
  ok("B1 exactly one of three overlapping requests of different lengths wins", all.filter(booked).length === 1, `${all.filter(booked).length} won; ${errs(all)}`);
  ok("B1 no deadlock or unexpected error", !all.some((r) => !r.ok && BAD.includes(r.code)), errs(all));
  ok("B1 no overlapping bookings anywhere", (await overlaps()) === 0);
  const t = await day("19:00"), u = plus(t, 60), v = plus(t, 120);
  const r2 = await concurrent([{ sub: players[3], sql: reserveSql, args: [court, t, u, uuid(), JSON.stringify(await quote(court, t, u))] },
                               { sub: players[4], sql: reserveSql, args: [court, u, v, uuid(), JSON.stringify(await quote(court, u, v))] }]);
  ok("B1 touching slots (19:00–20:00 and 20:00–21:00) both win: end is exclusive", r2.all.every(booked), errs(r2.all)); }

// B2 manipulated price
{ const s = await day("10:00"), e = plus(s, 60), q = await quote(court, s, e);
  const ledger0 = Number((await one("select count(*) n from club_ledger")).n), pay0 = Number((await one("select count(*) n from payments")).n);
  const c = await conn(players[0]);
  for (const [label, mod] of [["lower", -1], ["higher", +1]]) {
    const tok = uuid(), mq = { ...q, court_price: Math.max(0, Number(q.court_price) + mod), total: Math.max(0, Number(q.total) + mod), at_club_amount: Math.max(0, Number(q.at_club_amount) + mod) };
    const r = await call(c, reserveSql, [court, s, e, tok, JSON.stringify(mq)]);
    ok(`B2 a ${label} price than the server's is refused with price_changed and the real quote`, r.ok && r.row.r.result === "price_changed" && Number(r.row.r.quote?.total) === Number(q.total), JSON.stringify(r.row?.r ?? r.err).slice(0, 160));
    ok(`B2 ${label}: no booking was recorded under that token`, Number((await one("select count(*) n from bookings where client_token = $1", [tok])).n) === 0);
  }
  const fee0 = { ...q, platform_fee: 0.5, total: Number(q.total) + 0.5 };
  const rf = await call(c, reserveSql, [court, s, e, uuid(), JSON.stringify(fee0)]);
  ok("B2 a quote that adds a platform fee at an at-desk club is refused (price_changed): the fee is the server's (0)", rf.ok && rf.row.r.result === "price_changed" && Number(rf.row.r.quote.platform_fee) === 0, JSON.stringify(rf.row?.r ?? rf.err).slice(0, 120));
  const other = (await one(`select id from courts where club_id = $1 and active and id <> $2 order by sort limit 1`, [CED, court])).id;
  const rm = await call(c, reserveSql, [other, s, e, uuid(), JSON.stringify(q)]);
  ok("B2 a quote for another court is refused (quote_mismatch)", !rm.ok && /quote_mismatch/.test(rm.err), rm.err ?? "booked");
  const rb = await call(c, reserveSql, [court, s, e, uuid(), JSON.stringify({ ...q, total: "1" })]);
  ok("B2 a malformed quote (amount as text) is refused (bad_quote)", !rb.ok && /bad_quote/.test(rb.err), rb.err ?? "booked");
  ok("B2 none of the refused attempts wrote a ledger or payment row", Number((await one("select count(*) n from club_ledger")).n) === ledger0 && Number((await one("select count(*) n from payments")).n) === pay0);
  const good = await call(c, reserveSql, [court, s, e, uuid(), JSON.stringify(q)]);
  ok("B2 the server's own quote books, at the quoted court price, platform fee 0", booked(good) && Number(good.row.r.quote?.platform_fee ?? 0) === 0 && Number(good.row.r.quote?.court_price) === Number(q.court_price), JSON.stringify(good.row?.r ?? good.err).slice(0, 160));
  await c.end(); }

// B3 player and desk cancel at once
{ const s = await day("12:00"), e = plus(s, 60);
  const c = await conn(players[1]); const b = (await call(c, reserveSql, [court, s, e, uuid(), JSON.stringify(await quote(court, s, e))])).row.r.booking_id; await c.end();
  const { all } = await concurrent([{ sub: players[1], sql: "select cancel_booking($1, false)", args: [b] }, { sub: REC, sql: "select club_cancel_booking($1, false)", args: [b] }]);
  const row = await one("select status, cancelled_cause from bookings where id = $1", [b]);
  ok("B3 player and desk cancel together: exactly one succeeds, the other gets not_confirmed", all.filter((r) => r.ok).length === 1 && all.filter((r) => !r.ok).every((r) => /not_confirmed/.test(r.err)), errs(all));
  ok("B3 the booking is cancelled once, with the winner's cause", row.status === "cancelled" && (all[0].ok ? row.cancelled_cause === "player" : row.cancelled_cause !== "player"), JSON.stringify(row));
  const c2 = await conn(players[2]); const again = await call(c2, reserveSql, [court, s, e, uuid(), JSON.stringify(await quote(court, s, e))]); await c2.end();
  ok("B3 the cancelled slot is free again: another player books it", booked(again), JSON.stringify(again.row?.r ?? again.err).slice(0, 120)); }

// B4 exact limits (one transaction: now() is the same for setup and call)
{ const c = await conn(null);
  await c.query("begin"); await c.query("set local session_replication_role = replica");
  // 14 Dec (rc1 run, 12:43 UTC): like the 6 h case below, [now, now+1h) can meet an earlier fixture booking on `court`
  // (exclusion constraint). Use a court of the club with nothing in that hour; the rule under test is unchanged.
  const free0 = (await c.query(`select ct.id from courts ct where ct.club_id = $1 and not exists (select 1 from bookings b where b.court_id = ct.id
      and b.status in ('confirmed','pending') and tstzrange(b.start_at, b.end_at) && tstzrange(now(), now() + interval '1 hour'))
      order by ct.id = $2 desc, ct.id limit 1`, [CED, court])).rows[0]?.id ?? court;
  const r = await c.query(`with b as (insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, client_token)
      select $1, $2, $3, now(), now() + interval '1 hour', 'confirmed', 'app', gen_random_uuid() returning id) select id from b`, [CED, free0, players[5]]).catch((e) => ({ err: e.message }));
  if (r.err) { ok("B4 setup: a booking starting now", false, r.err); await c.query("rollback"); }
  else {
    const id = r.rows[0].id; await c.query("set local session_replication_role = origin");
    await c.query("set local role authenticated"); await c.query("select set_config('request.jwt.claim.sub', $1, true)", [players[5]]);
    await c.query("savepoint a"); const x = await c.query("select cancel_booking($1, false)", [id]).then(() => "cancelled", (e) => e.message); await c.query("rollback to savepoint a");
    ok("B4 a booking that starts exactly now cannot be cancelled by the player (booking_started)", /booking_started/.test(x), x);
    await c.query("rollback");
  }
  await c.query("begin"); await c.query("set local session_replication_role = replica");
  // 14 Dec: the 6 h window depends on the clock, so it can meet an earlier fixture booking on `court` (seen at 14:xx UTC:
  // exclusion constraint). Use a court of the club with nothing in [now+6h, now+7h); the rule under test is unchanged.
  const free = (await c.query(`select ct.id from courts ct where ct.club_id = $1 and not exists (select 1 from bookings b where b.court_id = ct.id
      and b.status in ('confirmed','pending') and tstzrange(b.start_at, b.end_at) && tstzrange(now() + interval '6 hours', now() + interval '7 hours'))
      order by ct.id = $2 desc, ct.id limit 1`, [CED, court])).rows[0]?.id ?? court;
  const r6 = await c.query(`insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, client_token)
      values ($1, $2, $3, now() + interval '6 hours', now() + interval '7 hours', 'confirmed', 'app', gen_random_uuid()) returning id`, [CED, free, players[5]]).catch((e) => ({ err: e.message }));
  if (r6.err) { ok("B4 setup: a booking exactly 6 h ahead", false, r6.err); await c.query("rollback"); }
  else {
    await c.query("set local session_replication_role = origin");
    const id = r6.rows[0].id; const l0 = (await c.query("select count(*) n from club_ledger")).rows[0].n, p0 = (await c.query("select count(*) n from payments")).rows[0].n;
    await c.query("set local role authenticated"); await c.query("select set_config('request.jwt.claim.sub', $1, true)", [players[5]]);
    const x = await c.query("select cancel_booking($1, false)", [id]).then(() => "cancelled", (e) => e.message);
    await c.query("reset role");
    const l1 = (await c.query("select count(*) n from club_ledger")).rows[0].n, p1 = (await c.query("select count(*) n from payments")).rows[0].n;
    ok("B4 at exactly the 6 h cut-off an at-desk booking cancels (the cut-off changes only the wording: nothing is paid)", x === "cancelled", x);
    ok("B4 that cancellation wrote no ledger and no payment row", l0 === l1 && p0 === p1, `${l0}->${l1} ${p0}->${p1}`);
    await c.query("rollback");
  }
  await c.end(); }

// B5 one token, N concurrent retries
{ const s = await day("14:00"), e = plus(s, 90), q = JSON.stringify(await quote(court, s, e)), tok = uuid();
  const { all, waited } = await concurrent(Array.from({ length: 5 }, () => ({ sub: players[3], sql: reserveSql, args: [court, s, e, tok, q] })));
  const ids = new Set(all.filter((r) => r.ok).map((r) => r.row.r.booking_id));
  ok("B5 five retries of one reservation token, sent together: the 4 later ones were proven waiting", waited.every(Boolean));
  ok("B5 every retry answers with the same booking (one booked, the rest replayed)", all.every((r) => r.ok) && ids.size === 1 && all.filter((r) => r.row.r.replayed).length === 4, errs(all));
  ok("B5 exactly one booking row for the token", Number((await one("select count(*) n from bookings where client_token = $1", [tok])).n) === 1);
  const c = await conn(players[3]); const late = await call(c, reserveSql, [court, s, e, tok, q]); await c.end();
  ok("B5 a later retry (after a lost answer) still answers that booking, replayed", late.ok && late.row.r.replayed === true && ids.has(late.row.r.booking_id)); }

// B6–B8 money at the desk
{ const s = await day("16:00"), e = plus(s, 60);
  const desk = await conn(REC); const b = (await desk.query("select booking_id from staff_book_req($1, $2, $3, $4, 'WS5 walk-in', null, $5)", [CED, court, s, e, uuid()])).rows[0].booking_id; await desk.end();
  // cash needs the desk's drawer open (no_open_session otherwise); B8 closes this same session
  const o = await conn(REC); await o.query("select close_cash_session(id, 0, 'ws5 reset') from cash_sessions where club_id = $1 and opened_by = $2 and closed_at is null", [CED, REC]).catch(() => {});
  const sess = (await o.query("select open_cash_session($1, 10000) id", [CED])).rows[0].id; await o.end();
  const req = uuid(); const sv = await seen(b);
  const r6 = await concurrent(Array.from({ length: 5 }, () => ({ sub: REC, sql: PAY(1500), args: [b, req, ...sv] })));
  ok("B6 one payment request id sent by 5 desks at once: the 4 later ones were proven waiting", r6.waited.every(Boolean));
  ok("B6 every call answers (the same payment), no error", r6.all.every((r) => r.ok), errs(r6.all));
  ok("B6 exactly one ledger row for that request id", Number((await one("select count(*) n from club_ledger where request_id = $1", [req])).n) === 1);
  const d = await conn(REC); const conflict = await call(d, PAY(2000), [b, req, ...sv]);
  ok("B6 a different amount under the same request id is request_conflict, nothing added", !conflict.ok && /request_conflict/.test(conflict.err) && Number((await one("select count(*) n from club_ledger where request_id = $1", [req])).n) === 1, conflict.err ?? "accepted");
  const entry = (await one("select id from club_ledger where request_id = $1", [req]))?.id; await d.end();
  if (!entry) { ok("B6 the payment exists (needed for B7)", false); }
  const vreq = uuid();
  const r7 = await concurrent(Array.from({ length: 3 }, () => ({ sub: REC, sql: "select void_reception_payment($1, 'wrong amount', $2) x", args: [entry, vreq] })));
  ok("B7 one void request sent 3 times at once: every call answers, no error", r7.all.every((r) => r.ok), errs(r7.all));
  ok("B7 exactly one void entry", Number((await one("select count(*) n from club_ledger where request_id = $1", [vreq])).n) === 1);
  const d2 = await conn(REC); const v2 = await call(d2, "select void_reception_payment($1, 'again', $2)", [entry, uuid()]); await d2.end();
  ok("B7 voiding the same payment again with a new request id is refused", !v2.ok, "accepted");
  const net = await one("select coalesce(sum(amount_cents), 0)::bigint s from club_ledger where booking_id = $1", [b]);
  ok("B7 after payment + void the booking's ledger nets to 0", Number(net.s) === 0, JSON.stringify(net));
  // B8 the drawer
  const exp = (await one("select coalesce((select expected_cents from cash_sessions where id = $1), 10000) e", [sess]).catch(() => ({ e: 10000 }))).e;
  const r8 = await concurrent(Array.from({ length: 3 }, () => ({ sub: REC, sql: "select close_cash_session($1, $2, 'counted') x", args: [sess, Number(exp ?? 10000)] })));
  ok("B8 the drawer closed 3 times at once: exactly one close, the others session_closed", r8.all.filter((r) => r.ok).length === 1 && r8.all.filter((r) => !r.ok).every((r) => /session_closed/.test(r.err)), errs(r8.all));
  const closed = await one("select count(*) n from cash_sessions where id = $1 and closed_at is not null", [sess]);
  ok("B8 the session is closed once", Number(closed.n) === 1); }

// B9 payment vs cancellation of the same booking
{ const s = await day("17:00"), e = plus(s, 60);
  const desk = await conn(REC); const b = (await desk.query("select booking_id from staff_book_req($1, $2, $3, $4, 'WS5 walk-in 2', null, $5)", [CED, court, s, e, uuid()])).rows[0].booking_id; await desk.end();
  const req = uuid();
  const { all } = await concurrent([{ sub: MAN, sql: "select club_cancel_booking($1, false)", args: [b] }, { sub: REC, sql: PAY(1500), args: [b, req, ...(await seen(b))] }]);
  const rows = Number((await one("select count(*) n from club_ledger where request_id = $1", [req])).n);
  ok("B9 payment recorded while the booking is being cancelled: serialised, no deadlock or unexpected error", !all.some((r) => !r.ok && BAD.includes(r.code)), errs(all));
  ok("B9 the ledger matches the answer (a row only if the payment call succeeded)", rows === (all[1].ok ? 1 : 0), `ok=${all[1].ok} rows=${rows} ${errs(all)}`);
  ok("B9 the booking ends cancelled", (await one("select status from bookings where id = $1", [b])).status === "cancelled"); }

// B10 refused money calls leave nothing
{ const otherBooking = (await one("select b.id from bookings b where b.club_id <> $1 and b.status = 'confirmed' limit 1", [CED]))?.id;
  const l0 = Number((await one("select count(*) n from club_ledger")).n); const d = await conn(REC);
  const a = otherBooking ? await call(d, PAY(1000), [otherBooking, uuid(), ...(await seen(otherBooking))]) : { ok: false, err: "no other-club booking in fixture" };
  const s = await day("09:00"), e = plus(s, 60); const own = (await d.query("select booking_id from staff_book_req($1, $2, $3, $4, 'WS5 walk-in 3', null, $5)", [CED, court, s, e, uuid()])).rows[0].booking_id;
  const z = await call(d, PAY(0), [own, uuid(), ...(await seen(own))]);
  const m = await call(d, PAY(1000, "bitcoin"), [own, uuid(), ...(await seen(own))]); await d.end();
  ok("B10 another club's booking: refused (not_found or forbidden)", !a.ok && /not_found|forbidden/.test(a.err), a.err ?? "accepted");
  ok("B10 zero amount: bad_amount; unknown method: bad_method", !z.ok && /bad_amount/.test(z.err) && !m.ok && /bad_method/.test(m.err), `${z.err} / ${m.err}`);
  ok("B10 none of them wrote a ledger row", Number((await one("select count(*) n from club_ledger")).n) === l0); }

ok("final: no overlapping confirmed/pending bookings anywhere in the database", (await overlaps()) === 0);
await admin.end();
console.log(`${n - fails} of ${n} checks passed`); process.exit(fails ? 1 : 0);
