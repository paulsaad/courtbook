// WS4 (10 Dec night): opening hours and closures (draft 0143) against every write that the hours check guards.
// Deterministic: two real sessions, explicit transactions, the second call proven WAITING on a lock (pg_stat_activity)
// before the first commits. Each race runs in both orders. The invariant after every race:
//   HOURS  no live booking, block or move lands inside hours that were closed when it committed, unless the closure
//          was made knowingly (club_set_hours counted it in p_ack_bookings); a closure made with ack 0 leaves no
//          booking outside the hours.
// LOCAL ONLY, scratch copy of club090 (hours_races.sh).
import { createRequire } from "node:module";
const { Client } = createRequire(import.meta.url)(`${process.env.PG_MODULE}/pg`);
const DB = process.env.RACE_DB;
const CED = "c9000000-0000-4000-8000-0000000c0001";
const OWN = "c9000000-0000-4000-8000-00000000a001", MAN = "c9000000-0000-4000-8000-00000000a002", REC = "c9000000-0000-4000-8000-00000000a003";
const PLAYER = "c9000000-0000-4000-8000-0000000b0001";
const COURTS = ["c9000000-0000-4000-8000-00000000d105", "c9000000-0000-4000-8000-00000000d106", "c9000000-0000-4000-8000-00000000d107"];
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

// a fresh future day per race (Beirut): from 20 days ahead for the desk, from 2 days ahead for players (inside the
// club's booking window); open all day by the club's pair, nothing booked at 21:00 on the test courts
const next = { desk: 19, player: 1 };
async function freshDay(kind = "desk") {
  for (;;) {
    const dayN = ++next[kind];
    const d = (await one("select ((now() at time zone 'Asia/Beirut')::date + $1::int)::text d", [dayN])).d;
    const busy = (await one(`select count(*)::int n from bookings where club_id = $1 and status in ('confirmed', 'pending') and court_id = $3
                               and start_at < ($2::date + time '23:00') at time zone 'Asia/Beirut' and end_at > ($2::date + time '21:00') at time zone 'Asia/Beirut'`, [CED, d, COURTS[2]])).n
             + (await one(`select count(*)::int n from blocks where court_id = $3 and club_id = $1
                               and start_at < ($2::date + time '23:00') at time zone 'Asia/Beirut' and end_at > ($2::date + time '21:00') at time zone 'Asia/Beirut'`, [CED, d, COURTS[2]])).n
             + (await one("select count(*)::int n from club_date_hours where club_id = $1 and on_date = $2", [CED, d])).n;
    if (busy === 0) return d;
  }
}
const at = (d, hm) => `${d} ${hm}:00+02`;   // Beirut is UTC+2 in December
// the closure: that day's evening (21:00–23:00) is closed, the day otherwise open as the club's pair
const CLOSE = (d) => JSON.stringify([{ date: d, intervals: [{ open: "07:00", close: "21:00" }], note: "WS4 closure" }]);
const SET_HOURS = "select * from club_set_hours($1, null, $2::jsonb, false, $3)";
// other bookings already in that evening (near days hold the synthetic club's own bookings): the closure acknowledges
// exactly those (as a manager would after the dry run), so only the racing write can make the count differ
let acked = 0;   // bookings a successful closure acknowledged (left outside knowingly, flagged at the desk)
const base = async (d) => (await own.query("select count(*)::int n from club_set_hours($1, null, $2::jsonb, true, 0)", [CED, CLOSE(d)])).rows[0].n;

// HOURS invariant for one day: live bookings and blocks inside a closed day, and whether the closure acknowledged them
async function inside(d) {   // live bookings and blocks in the closed evening (21:00–23:00) of day d, and whether it is closed
  return one(`select (select count(*)::int from bookings where club_id = $1 and status in ('confirmed', 'pending')
                        and start_at < ($2::date + time '23:00') at time zone 'Asia/Beirut' and end_at > ($2::date + time '21:00') at time zone 'Asia/Beirut') bookings,
                     (select count(*)::int from blocks where club_id = $1
                        and start_at < ($2::date + time '23:00') at time zone 'Asia/Beirut' and end_at > ($2::date + time '21:00') at time zone 'Asia/Beirut') blocks,
                     (select count(*)::int from club_date_hours where club_id = $1 and on_date = $2::date) closed`, [CED, d]);
}

const rec = await conn(REC), own = await conn(OWN), man = await conn(MAN), pl = await conn(PLAYER);
await admin.query("update clubs set max_upcoming_bookings = 50 where id = $1", [CED]).catch(() => {});

// each writer: a SQL call that lands one live thing on court k, 21:00–22:00 of day d
const WRITERS = {
  "desk walk-in (staff_book)": { c: rec, kind: "booking", sql: (d, k) => [`select staff_book($1, $2, $3, $4, 'WS4 walk-in', null)`, [CED, k, at(d, "21:00"), at(d, "22:00")]] },
  "desk phone booking (staff_book_req)": { c: rec, kind: "booking", sql: (d, k) => [`select * from staff_book_req($1, $2, $3, $4, 'WS4 phone', '03123456', gen_random_uuid())`, [CED, k, at(d, "21:00"), at(d, "22:00")]] },
  "court block (staff_block)": { c: man, kind: "block", sql: (d, k) => [`select staff_block($1, $2, $3, $4, 'WS4 block')`, [CED, k, at(d, "21:00"), at(d, "22:00")]] },
  "weekly block series (staff_block_series)": { c: man, kind: "block", sql: (d, k) => [`select * from staff_block_series($1, array[$2]::uuid[], extract(isodow from $3::date)::int, '21:00', '22:00', $3::date, $3::date, 'WS4 series', false)`, [CED, k, d]] },
  "player reservation (reserve_quoted)": { c: pl, kind: "booking", days: "player", sql: (d, k) => [`select reserve_quoted($1, $2, $3, gen_random_uuid(), booking_quote($1, $2, $3))`, [k, at(d, "21:00"), at(d, "22:00")]] },
};
// a move of an existing booking (made on another day) into day d
async function moveSetup(k) {
  const d0 = await freshDay();
  const r = await rec.query(`select staff_book($1, $2, $3, $4, 'WS4 to move', null) id`, [CED, k, at(d0, "21:00"), at(d0, "22:00")]);
  return r.rows[0].id;
}

for (const [label, w] of Object.entries(WRITERS)) {
  // A: the write first (uncommitted), then a closure of that day with ack 0. A booking must be counted (the closure
  // is refused with ack 0); a block is not a booking: the closure goes ahead and the block stays (harmless, by design)
  {
    const d = await freshDay(w.days), k = COURTS[2];
    const [sql, a] = w.sql(d, k); const b0 = await base(d), s0 = await inside(d);
    await w.c.query("begin"); const first = await call(w.c, sql, a);
    const closing = call(own, SET_HOURS, [CED, CLOSE(d), b0]);
    const blocked = await waiting(own);
    if (first.ok) await w.c.query("commit"); else await w.c.query("rollback");
    const cl = await closing; if (cl.ok) acked += b0;
    const s = await inside(d);
    if (w.kind === "booking")
      ok(`H-A ${label} first, then a closure of that day (ack 0): the closure waits for it, then is refused (bookings_outside_new_hours); the day stays open`,
         first.ok && blocked && !cl.ok && /bookings_outside_new_hours/.test(cl.err) && s.closed === 0, `write=${short(first)} waited=${blocked} closure=${short(cl)} ${JSON.stringify(s)}`);
    else
      ok(`H-A ${label} first, then a closure of that day (ack 0): the closure waits, then closes the day; the block stays (blocks are not counted, by design)`,
         first.ok && blocked && cl.ok && s.closed === 1, `write=${short(first)} waited=${blocked} closure=${short(cl)} ${JSON.stringify(s)}`);
  }
  // B: the closure first (uncommitted), then the write into that day
  {
    const d = await freshDay(w.days), k = COURTS[2];
    const [sql, a] = w.sql(d, k); const b0 = await base(d), s0 = await inside(d);
    await own.query("begin"); const cl = await call(own, SET_HOURS, [CED, CLOSE(d), b0]); if (cl.ok) acked += b0;
    const writing = call(w.c, sql, a);
    const blocked = await waiting(w.c);
    await own.query("commit");
    const wr = await writing;
    if (w.c === rec || w.c === man || w.c === pl) { /* autocommit */ }
    const s = await inside(d);
    ok(`H-B closure first, then ${label} into that day: the write waits, then is refused (outside_opening_hours; a series with nothing left: series_empty); nothing inside the closed day`,
       cl.ok && blocked && !wr.ok && /outside_opening_hours|series_empty/.test(wr.err) && s.bookings + s.blocks === s0.bookings + s0.blocks, `closure=${short(cl)} waited=${blocked} write=${short(wr)} ${JSON.stringify(s)}`);
  }
}
// moves
// the desk's screen: where it saw the booking (read here as the admin; a receptionist reads it through desk_booking)
const MOVE = "select move_booking_priced($1, $2, $3, $4, quote_price($2, $3, $4), $5, $6, $7) r";
const seen = async (b) => { const r = await one("select court_id, start_at, end_at from bookings where id = $1", [b]); return [r.court_id, r.start_at, r.end_at]; };
for (const label of ["desk move (move_booking_priced)"]) {
  {
    const k = COURTS[2], b = await moveSetup(k); const d = await freshDay(); const b0 = await base(d), s0 = await inside(d);
    await own.query("begin"); const cl = await call(own, SET_HOURS, [CED, CLOSE(d), b0]); if (cl.ok) acked += b0;
    const moving = call(rec, MOVE, [b, k, at(d, "21:00"), at(d, "22:00"), ...(await seen(b))]);
    const blocked = await waiting(rec);
    await own.query("commit");
    const mv = await moving; const s = await inside(d);
    ok(`H-B closure first, then a ${label} into that day: the move waits, then is refused; nothing inside a closed day`,
       cl.ok && blocked && !mv.ok && s.bookings === s0.bookings, `closure=${short(cl)} waited=${blocked} move=${short(mv)} ${JSON.stringify(s)}`);
  }
  {
    const k = COURTS[2], b = await moveSetup(k); const d = await freshDay(); const b0 = await base(d);
    await rec.query("begin"); const mv = await call(rec, MOVE, [b, k, at(d, "21:00"), at(d, "22:00"), ...(await seen(b))]);
    const closing = call(own, SET_HOURS, [CED, CLOSE(d), b0]);
    const blocked = await waiting(own);
    if (mv.ok) await rec.query("commit"); else await rec.query("rollback");
    const cl = await closing; if (cl.ok) acked += b0; const s = await inside(d);
    ok(`H-A a ${label} into a day first, then a closure of that day (ack 0): the closure waits and is refused`,
       mv.ok && blocked && !cl.ok && s.closed === 0, `move=${short(mv)} waited=${blocked} closure=${short(cl)} ${JSON.stringify(s)}`);
  }
}
// the global invariant: with every race above done, no live booking or block sits in a closed day of this club
const bad = await one(`select count(*)::int n from bookings b where b.club_id = $1 and b.status in ('confirmed', 'pending') and b.end_at > now()
      and slot_hours_verdict(b.club_id, b.start_at, b.end_at) = 'outside_opening_hours'`, [CED]);
ok("H-Z after every race: the only live bookings outside the club's hours are those the closures acknowledged", bad.n === acked, `${bad.n} outside, ${acked} acknowledged`);

console.log(`\nhours races: ${n - fails} of ${n} ok`);
console.log(fails ? "HOURS RACES: FAIL" : "HOURS RACES: PASS");
for (const c of [rec, own, man, pl, admin]) await c.end();
process.exit(fails ? 1 : 0);
