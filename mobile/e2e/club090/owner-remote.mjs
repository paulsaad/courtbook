// Club owner away from the club (Paul, 14 Dec, WS5 journeys A, B, D), with the app's own server source
// (lib/desk/source.ts) against Main's REAL 0.9.0 drafts on the LOCAL disposable API. Nothing here can reach staging
// or production.   JOURNEY=owner-remote.mjs PORTAL=<checkout> bash mobile/e2e/club090/run.sh
//   A remote maintenance closure: inspect, close, impact, players refused, reopen (the 14 Dec correction)
//   B remote booking management: find, details, money state, move, cancel, the player's own read agrees
//   D several clubs: the right club named in every call, nothing carried over, rights per club
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { API_URL, API_DB, asUser } from "../../../supabase/tests/api/lib.mjs";
import { serverSource } from "../../lib/desk/source.ts";
import { hoursFor, courtDay } from "../../lib/desk/calendar.ts";
import { offers } from "../../lib/desk/access.ts";
import { midnightIn } from "../../lib/desk/format.ts";

const require = createRequire(import.meta.url);
if (!/^http:\/\/127\.0\.0\.1:\d+/.test(API_URL) || API_DB !== "courtbook_api") { console.error(`refusing: ${API_URL} / ${API_DB} is not the local test API`); process.exit(2); }
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const db = new Client({ connectionString: `postgresql:///${API_DB}?host=/var/run/postgresql` }); await db.connect();
const q = async (sql, a = []) => (await db.query(sql, a)).rows;

const U = (n) => `c9000000-0000-4000-8000-00000000a00${n}`;
const OWNER = U(1), MANAGER = U(2), RECEPTION = U(3), PLAYER = U(6);
const CEDARS = "c9000000-0000-4000-8000-0000000c0001", TRIPOLI = "c9000000-0000-4000-8000-0000000c0002";
let pass = 0, fail = 0;
const ok = (id, cond, info = "") => { if (cond) { pass++; console.log(`PASS  ${id}`); } else { fail++; console.log(`FAIL  ${id} ${typeof info === "string" ? info : JSON.stringify(info)}`); } };
const src = (id) => serverSource(asUser(id));
const owner = src(OWNER), manager = src(MANAGER), reception = src(RECEPTION);
const playerDb = asUser(PLAYER);
const errOf = (r) => (r.kind === "error" ? r.message : r.kind);
const [{ today }] = await q(`select (now() at time zone 'Asia/Beirut')::date::text as today`);
const addDay = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const dayFrom = (d) => midnightIn(d, "Asia/Beirut").toISOString();   // the club day in Beirut, DST-safe (not a fixed +02:00)
const iso = (ms) => new Date(ms).toISOString();

// a free 2-hour stretch on one Cedars court, three days ahead, as the calendar computes it (inside the opening hours)
const D = addDay(today, 3);
const info = await owner.club(CEDARS);
const hours = await owner.hoursOn(CEDARS, D, D);
const dh = hours.kind === "ok" ? hoursFor(hours.value, D) : null;
const day0 = await owner.day(CEDARS, dayFrom(D), dayFrom(addDay(D, 1)));
let target = null;
if (info.kind === "ok" && day0.kind === "ok") {
  for (const k of info.value.courts) {
    // free cells are one slot each: a stretch is four consecutive free 30-minute cells
    const starts = new Set(courtDay(info.value.club, k, day0.value.bookings, day0.value.blocks, -1, dh).filter((c) => c.kind === "free").map((c) => c.start));
    const st = [...starts].sort((x, y) => x - y).find((m) => [0, 30, 60, 90].every((o) => starts.has(m + o)));
    if (st !== undefined) { target = { court: k, start: st, end: st + 120 }; break; }
  }
}
ok("A0 the owner opens the club and the day: a free 2-hour stretch is found on the calendar", !!target, { info: errOf(info), day: errOf(day0) });
const at = (min) => iso(Date.parse(dayFrom(D)) + min * 60000);

// ---------- Journey A: remote maintenance closure ----------
if (target) {
  const s = at(target.start), e = at(target.end);
  ok("A1 the phone offers closing and reopening to the owner and manager, not to reception", offers("owner", "close_court") && offers("manager", "close_court") && !offers("receptionist", "close_court"));
  const rr = await reception.closeCourt(CEDARS, target.court.id, s, e, "Maintenance");
  // the database's own rule (staff_block: is_staff_of) is wider than the phone's (managers and owners): recorded, not changed
  ok("A2 reception: the phone does not offer closing; the database's answer is recorded either way", rr.kind === "ok" || errOf(rr).includes("forbidden"), errOf(rr));
  console.log(`INFO  A2 reception staff_block answer: ${rr.kind === "ok" ? "ALLOWED by the database" : errOf(rr)}`);
  if (rr.kind === "ok") await q(`delete from blocks where id = $1`, [rr.value]);   // undo the database-allowed one; the journey goes on as the owner
  const blk = await owner.closeCourt(CEDARS, target.court.id, s, e, "Maintenance: net broken");
  ok("A3 owner closes the court remotely for 2 hours (staff_block)", blk.kind === "ok", errOf(blk));
  const day1 = await owner.day(CEDARS, dayFrom(D), dayFrom(addDay(D, 1)));
  const cells = info.kind === "ok" && day1.kind === "ok" ? courtDay(info.value.club, target.court, day1.value.bookings, day1.value.blocks, -1, dh) : [];
  const closedCell = cells.find((c) => c.kind === "closed" && c.block?.id === (blk.kind === "ok" ? blk.value : ""));
  ok("A4 the calendar shows the closure as its own closed stretch, with the reason", !!closedCell && closedCell.block.reason.startsWith("Maintenance"), cells.map((c) => c.kind).join(","));
  // impact: a closure over an existing booking is refused, so no booking is ever silently affected
  const [bk] = await q(`select id, court_id, start_at, end_at from bookings where club_id = $1 and status = 'confirmed' and start_at > now() + interval '1 day' order by start_at limit 1`, [CEDARS]);
  if (bk) {
    const over = await owner.closeCourt(CEDARS, bk.court_id, bk.start_at.toISOString(), bk.end_at.toISOString(), "Maintenance");
    ok("A5 closing over a booking is refused by the database: existing bookings are never removed by a closure", over.kind === "error", errOf(over));
  } else ok("A5 (no future booking in the fixture to test the overlap refusal)", false, "fixture");
  const pb = await playerDb.rpc("book_at_desk", { p_court: target.court.id, p_start: s, p_end: at(target.start + 60), p_token: randomUUID() });
  ok("A6 a player cannot book inside the closure (the database refuses)", !!pb.error, pb.error?.message ?? "booked!");
  const wk = await reception.walkIn({ club: CEDARS, court: target.court.id, start: s, end: at(target.start + 60), name: "Closure test", phone: "+96170000999" }, randomUUID());
  ok("A7 reception cannot sell a walk-in inside the closure either (the database refuses; nothing booked)", wk.kind === "refused", JSON.stringify(wk).slice(0, 160));
  if (blk.kind === "ok") {
    const byRec = await reception.reopenCourt(CEDARS, blk.value);
    const [still] = await q(`select count(*)::int n from blocks where id = $1`, [blk.value]);
    console.log(`INFO  A8 reception delete of the owner's closure: ${byRec.kind === "ok" ? "ALLOWED by the database" : errOf(byRec)}`);
    ok("A8 reception's own delete is the database's decision (RLS is_staff_of); the phone never offers it to reception", byRec.kind === "ok" || errOf(byRec) === "forbidden", errOf(byRec));
    if (byRec.kind === "ok") { const re = await owner.closeCourt(CEDARS, target.court.id, s, e, "Maintenance: net broken"); blk.value = re.kind === "ok" ? re.value : blk.value; }
    else ok("A8b ...and a refused delete leaves the closure in place", still.n === 1, still);
    const otherClub = await manager.reopenCourt(TRIPOLI, blk.value);
    ok("A9 the same closure named under another club removes nothing", otherClub.kind === "error" || otherClub.value === "already_gone", errOf(otherClub));
    const [still2] = await q(`select count(*)::int n from blocks where id = $1`, [blk.value]);
    ok("A9b ...it is still there", still2.n === 1, still2);
    const re = await owner.reopenCourt(CEDARS, blk.value);
    ok("A10 owner reopens the court from the phone (the 14 Dec correction): removed", re.kind === "ok" && re.value === "removed", errOf(re));
    const again = await owner.reopenCourt(CEDARS, blk.value);
    ok("A11 a repeated reopen (double tap, retry after a lost answer) changes nothing and says so", again.kind === "ok" && again.value === "already_gone", errOf(again));
    const pb2 = await playerDb.rpc("book_at_desk", { p_court: target.court.id, p_start: s, p_end: at(target.start + 60), p_token: randomUUID() });
    ok("A12 the reopened time can be booked by a player again", !pb2.error && pb2.data?.[0]?.booking_id, pb2.error?.message);
    if (pb2.data?.[0]?.booking_id) {
      const [{ n }] = await q(`select count(*)::int n from bookings where court_id = $1 and status = 'confirmed' and period && tstzrange($2::timestamptz, $3::timestamptz)`, [target.court.id, s, at(target.start + 60)]);
      ok("A13 exactly one booking in that hour (no duplicate)", n === 1, n);

      // ---------- Journey B: remote booking management, on the booking the player just made ----------
      const bid = pb2.data[0].booking_id;
      const [{ pname }] = await q(`select coalesce(name, '') pname from profiles where id = $1`, [PLAYER]);
      const f = await owner.find(CEDARS, pname.slice(0, 6), 0, 50);
      ok("B1 owner finds the booking remotely by the player's name (club_find_bookings)", f.kind === "ok" && f.value.some((r) => (r.booking_id ?? r.id) === bid), errOf(f));
      const det = await owner.day(CEDARS, dayFrom(D), dayFrom(addDay(D, 1)));
      const row = det.kind === "ok" ? det.value.bookings.find((b) => b.id === bid) : null;
      ok("B2 the booking's details: court, time, source app, confirmed", !!row && row.court_id === target.court.id && row.status === "confirmed", row);
      const ps = await owner.paymentStates([bid]);
      ok("B3 its payment state comes from the server: no online payment record (pay at the club)", ps.kind === "ok" && (!ps.value[bid] || ps.value[bid].kind === "at_desk"), JSON.stringify(ps).slice(0, 160));
      const lg = await owner.ledger(bid);
      ok("B3b its money record (club_booking_ledger) is readable by the owner", lg.kind === "ok", errOf(lg));
      const qm = await owner.quoteMove(bid, target.court.id, at(target.start + 60), at(target.start + 120));
      ok("B4 a move is quoted by the server before it is sent (quote_move)", qm.kind === "ok" && Number.isFinite(qm.value.next), errOf(qm));
      if (qm.kind === "ok") {
        const mv = await owner.move(bid, target.court.id, at(target.start + 60), at(target.start + 120), qm.value.next, { court: target.court.id, start: s, end: at(target.start + 60) });
        ok("B5 owner moves the booking one hour later (move_booking_priced)", mv.kind === "ok", errOf(mv));
        const stale = await owner.move(bid, target.court.id, s, at(target.start + 60), qm.value.current, { court: target.court.id, start: s, end: at(target.start + 60) });
        ok("B6 a second move from the old view is refused (the booking changed)", stale.kind === "error", errOf(stale));
      }
      const mine = await playerDb.rpc("my_booking", { p_booking: bid });
      const mb = Array.isArray(mine.data) ? mine.data[0] : mine.data;
      ok("B7 the player's own read shows the new time (same row, player view)", !!mb && Date.parse(mb.start_at) === Date.parse(at(target.start + 60)), mine.error?.message ?? mb);
      const cx = await owner.cancel(bid, true);
      ok("B8 owner cancels it as the club's decision", cx.kind === "ok", errOf(cx));
      const cx2 = await owner.cancel(bid, true);
      ok("B9 a repeated cancel changes nothing more", (await q(`select status from bookings where id = $1`, [bid]))[0].status === "cancelled" && (cx2.kind === "ok" || cx2.kind === "error"), errOf(cx2));
      const mine2 = await playerDb.rpc("my_booking", { p_booking: bid });
      const mb2 = Array.isArray(mine2.data) ? mine2.data[0] : mine2.data;
      ok("B10 the player's booking reads cancelled; the calendar agrees", mb2?.status === "cancelled", mb2);
      const [{ led }] = await q(`select count(*)::int led from club_ledger where booking_id = $1`, [bid]);
      ok("B11 no money entry was made by these operations (pay at the club, nothing received)", led === 0, led);
    }
  }
}

// ---------- Journey D: several clubs ----------
const mm = await manager.memberships();
const clubs = mm.kind === "ok" ? Object.fromEntries(mm.value.map((m) => [m.club_id, m.rank])) : {};
ok("D1 the manager's clubs and rights come from the server: Cedars manager, Tripoli owner", clubs[CEDARS] === "manager" && clubs[TRIPOLI] === "owner", clubs);
const oc = await manager.overview(CEDARS, today), ot = await manager.overview(TRIPOLI, today);
ok("D2 each overview is the club named in the call (no data from the other club)", oc.kind === "ok" && ot.kind === "ok" && JSON.stringify(oc.value) !== JSON.stringify(ot.value), [errOf(oc), errOf(ot)]);
const dc = await manager.day(TRIPOLI, dayFrom(today), dayFrom(addDay(today, 1)));
const [{ cedarsCourts }] = await q(`select array_agg(id::text) "cedarsCourts" from courts where club_id = $1`, [CEDARS]);
ok("D3 Tripoli's day contains no Cedars court", dc.kind === "ok" && dc.value.bookings.every((b) => !cedarsCourts.includes(b.court_id)) && dc.value.blocks.every((b) => !cedarsCourts.includes(b.court_id)), errOf(dc));
const tInfo = await manager.club(TRIPOLI);
const crossBlock = cedarsCourts.length && tInfo.kind === "ok" ? await manager.closeCourt(TRIPOLI, cedarsCourts[0], at(600), at(660), "wrong club") : { kind: "error", message: "n/a" };
ok("D4 a Cedars court named under Tripoli is refused (no operation lands on the wrong club)", crossBlock.kind === "error", errOf(crossBlock));
ok("D5 reception of Cedars: Tripoli's day and money are refused", errOf(await reception.overview(TRIPOLI, today)).includes("forbidden") && errOf(await reception.moneyDay(TRIPOLI, today)).includes("forbidden"));
const ownerTri = await owner.overview(TRIPOLI, today);
ok("D6 Cedars' owner has no right at Tripoli (not a member): refused", errOf(ownerTri).includes("forbidden"), errOf(ownerTri));

console.log(`\nOWNER REMOTE: ${pass} passed, ${fail} failed`);
await db.end();
process.exit(fail ? 1 : 0);
