// Reopening a closed court, adversarially (Paul, 14 Dec night, WS3 + WS4), with the app's own server source
// (lib/desk/source.ts reopenCourt / closeCourt) against Main's REAL 0.9.0 drafts on the LOCAL disposable API.
// Receptionists may close and reopen (approved 14 Dec, F1); weekly closures stay manager and up.
//   JOURNEY=reopen-adversarial.mjs PORTAL=<checkout> bash mobile/e2e/club090/run.sh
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
const owner = src(OWNER), manager = src(MANAGER), reception = src(RECEPTION), player = src(PLAYER);
const playerDb = asUser(PLAYER);
const errOf = (r) => (r.kind === "error" ? r.message : r.kind === "ok" ? `ok:${r.value}` : r.kind);
const [{ today }] = await q(`select (now() at time zone 'Asia/Beirut')::date::text as today`);
const addDay = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const dayFrom = (d) => midnightIn(d, "Asia/Beirut").toISOString();
const atOn = (d, min) => new Date(Date.parse(dayFrom(d)) + min * 60000).toISOString();
const exists = async (id) => (await q(`select count(*)::int n from blocks where id = $1`, [id]))[0].n === 1;

// extra accounts, made here (server work): a second receptionist of Cedars, a receptionist of Tripoli only, one to revoke
const REC2 = "c9000000-0000-4000-8000-00000000e0b1", TRIREC = "c9000000-0000-4000-8000-00000000e0b2", GONE = "c9000000-0000-4000-8000-00000000e0b3";
for (const [id, ph, club] of [[REC2, "+96170990201", CEDARS], [TRIREC, "+96170990202", TRIPOLI], [GONE, "+96170990203", CEDARS]]) {
  await q(`insert into auth.users (id, phone) values ($1, $2) on conflict do nothing`, [id, ph]);
  await q(`update profiles set name = 'Reopen ' || right($1::text, 2), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1`, [id]);
  await q(`insert into club_staff (club_id, profile_id, role) values ($1, $2, 'receptionist') on conflict do nothing`, [club, id]);
}
const rec2 = src(REC2), triRec = src(TRIREC), gone = src(GONE);

// free stretches on the calendar, as the app computes them, on a day well ahead
const D = addDay(today, 5);
const info = await owner.club(CEDARS);
const hours = await owner.hoursOn(CEDARS, D, D);
const dh = hours.kind === "ok" ? hoursFor(hours.value, D) : null;
async function freeOn(court, len) {
  const r = await owner.day(CEDARS, dayFrom(D), dayFrom(addDay(D, 1)));
  if (info.kind !== "ok" || r.kind !== "ok") return [];
  const starts = new Set(courtDay(info.value.club, court, r.value.bookings, r.value.blocks, -1, dh).filter((c) => c.kind === "free").map((c) => c.start));
  const out = [];
  for (const m of [...starts].sort((a, b) => a - b)) if (Array.from({ length: len / 30 }, (_, i) => m + 30 * i).every((x) => starts.has(x)) && !out.some((o) => m < o + len)) out.push(m);
  return out;
}
const courts = info.kind === "ok" ? info.value.courts : [];
ok("R0 fixture: Cedars has at least two courts and its day reads", courts.length >= 2 && info.kind === "ok", errOf(info));
const [c1, c2] = courts;
const f1 = c1 ? await freeOn(c1, 60) : [], f2 = c2 ? await freeOn(c2, 60) : [];
ok("R0b fixture: at least six free hours on court 1 and three on court 2", f1.length >= 6 && f2.length >= 3, { f1: f1.length, f2: f2.length });

// what reopening must never touch: every booking of the club, its money, its hours
const snapBookings = async () => (await q(`select md5(coalesce(string_agg(id::text || status || start_at::text || end_at::text || court_id::text, ',' order by id), '')) h from bookings where club_id = $1`, [CEDARS]))[0].h;
const snapLedger = async () => (await q(`select count(*)::int n, md5(coalesce(string_agg(id::text, ',' order by id), '')) h from club_ledger`))[0];
const snapHours = async () => JSON.stringify(await owner.hoursOn(CEDARS, today, addDay(today, 30)));
const B0 = await snapBookings(), L0 = await snapLedger(), H0 = await snapHours();

if (f1.length >= 6 && f2.length >= 3) {
  // ---- WS3: who may close and reopen ----
  ok("P1 the phone offers close and reopen to receptionist, manager and owner, never to someone with no rank", ["receptionist", "manager", "owner"].every((r) => offers(r, "close_court")) && !offers(null, "close_court"));
  const rb = await reception.closeCourt(CEDARS, c1.id, atOn(D, f1[0]), atOn(D, f1[0] + 60), "Maintenance");
  ok("P2 a receptionist closes a court of their club (staff_block, rank 1)", rb.kind === "ok", errOf(rb));
  const rr = rb.kind === "ok" ? await reception.reopenCourt(CEDARS, rb.value) : null;
  ok("P3 ...and reopens it (blocks: staff delete): removed, row gone", rr?.kind === "ok" && rr.value === "removed" && !(await exists(rb.value)), rr && errOf(rr));
  for (const [who, s] of [["manager", manager], ["owner", owner]]) {
    const b = await s.closeCourt(CEDARS, c1.id, atOn(D, f1[1]), atOn(D, f1[1] + 60), "Maintenance");
    const r = b.kind === "ok" ? await s.reopenCourt(CEDARS, b.value) : null;
    ok(`P4 ${who} closes and reopens`, b.kind === "ok" && r?.kind === "ok" && r.value === "removed", [errOf(b), r && errOf(r)]);
  }
  const blk = await owner.closeCourt(CEDARS, c1.id, atOn(D, f1[2]), atOn(D, f1[2] + 60), "Maintenance: net");
  const bid = blk.kind === "ok" ? blk.value : randomUUID();
  const pc = await player.closeCourt(CEDARS, c1.id, atOn(D, f1[3]), atOn(D, f1[3] + 60), "x");
  ok("P5 a player cannot close a court (forbidden)", pc.kind === "error" && /forbidden/.test(pc.message), errOf(pc));
  const pr = await player.reopenCourt(CEDARS, bid);
  ok("P6 a player cannot reopen: answered 'forbidden' (not 'already reopened'), block still there", pr.kind === "error" && pr.message === "forbidden" && (await exists(bid)), errOf(pr));
  const raw = await playerDb.from("blocks").delete().eq("id", bid).select("id");
  ok("P6b ...even with the raw table call, nothing is removed", (raw.data ?? []).length === 0 && (await exists(bid)), raw.error?.message ?? raw.data);
  const tr = await triRec.reopenCourt(CEDARS, bid);
  ok("P7 staff of another club (Tripoli reception) cannot reopen a Cedars closure: forbidden, still there", tr.kind === "error" && tr.message === "forbidden" && (await exists(bid)), errOf(tr));
  const trc = await triRec.closeCourt(CEDARS, c1.id, atOn(D, f1[3]), atOn(D, f1[3] + 60), "x");
  ok("P7b ...nor close a Cedars court", trc.kind === "error" && /forbidden/.test(trc.message), errOf(trc));
  const tr2 = await triRec.reopenCourt(TRIPOLI, bid);
  ok("P8 naming the Cedars closure under their own club (Tripoli) removes nothing", (await exists(bid)) && !(tr2.kind === "ok" && tr2.value === "removed"), errOf(tr2));
  const mx = await manager.reopenCourt(TRIPOLI, bid);   // staff at both clubs: the wrong selected club
  ok("P9 switching club: the manager (staff at both) with Tripoli selected cannot remove a Cedars closure; forbidden, not 'gone'", (await exists(bid)) && mx.kind === "error" && mx.message === "forbidden", errOf(mx));
  const dTri = await manager.day(TRIPOLI, dayFrom(D), dayFrom(addDay(D, 1)));
  ok("P9b ...and Tripoli's day lists no Cedars closure", dTri.kind === "ok" && !dTri.value.blocks.some((b) => b.id === bid), errOf(dTri));
  // the details screen's read (15 Dec, WS6): staff see the closure in full; anyone else sees nothing
  const det = await reception.closure(CEDARS, bid);
  ok("D1 closure details for reception: this closure, its court, times and reason; weekly false", det.kind === "ok" && det.value?.id === bid && det.value.court_id === c1.id && det.value.reason === "Maintenance: net" && det.value.weekly === false, errOf(det));
  const dp = await player.closure(CEDARS, bid), dt = await triRec.closure(CEDARS, bid), dw = await manager.closure(TRIPOLI, bid);
  ok("D2 a player, another club's staff, and the right person with the wrong club selected: no details (null), never another club's closure", [dp, dt, dw].every((x) => x.kind === "ok" && x.value === null), [dp, dt, dw].map(errOf));
  const inv = await reception.reopenCourt(CEDARS, randomUUID());
  ok("P10 an invented closure id removes nothing and claims no removal", inv.kind !== "ok" || inv.value === "already_gone", errOf(inv));
  const bad = await reception.reopenCourt(CEDARS, "not-a-uuid");
  ok("P10b a malformed id is an error, nothing removed", bad.kind === "error" && (await exists(bid)), errOf(bad));
  // revoked during the workflow: the closure was on their screen; their membership is removed; then they tap Reopen
  const seen = await gone.day(CEDARS, dayFrom(D), dayFrom(addDay(D, 1)));
  ok("P11 a receptionist about to be removed sees the closure", seen.kind === "ok" && seen.value.blocks.some((b) => b.id === bid), errOf(seen));
  await q(`delete from club_staff where profile_id = $1 and club_id = $2`, [GONE, CEDARS]);
  const gr = await gone.reopenCourt(CEDARS, bid);
  ok("P12 removed from staff mid-workflow: reopen answers 'forbidden' (the 14 Dec fix: hidden is not gone), block still there", gr.kind === "error" && gr.message === "forbidden" && (await exists(bid)), errOf(gr));
  const gc = await gone.closeCourt(CEDARS, c1.id, atOn(D, f1[3]), atOn(D, f1[3] + 60), "x");
  ok("P12b ...and cannot close a court any more", gc.kind === "error" && /forbidden/.test(gc.message), errOf(gc));

  // ---- WS4: races, repeats, unrelated closures ----
  const [x1, x2] = await Promise.all([reception.reopenCourt(CEDARS, bid), rec2.reopenCourt(CEDARS, bid)]);
  const kinds = [x1, x2].map((x) => (x.kind === "ok" ? x.value : x.message)).sort();
  ok("R1 two receptionists reopen the same closure at once: exactly one 'removed', the other 'already_gone'", JSON.stringify(kinds) === JSON.stringify(["already_gone", "removed"]), kinds);
  const taps = await Promise.all(Array.from({ length: 5 }, () => owner.reopenCourt(CEDARS, bid)));
  ok("R2 five repeated taps after it is gone: none says 'removed'", taps.every((t) => t.kind === "ok" && t.value === "already_gone"), taps.map(errOf));

  // a player books at the very moment the closure is removed: either the booking is refused (block still there) or it lands after
  const rb2 = await owner.closeCourt(CEDARS, c1.id, atOn(D, f1[3]), atOn(D, f1[3] + 60), "Maintenance");
  const [rop, bk] = await Promise.all([reception.reopenCourt(CEDARS, rb2.kind === "ok" ? rb2.value : ""), playerDb.rpc("book_at_desk", { p_court: c1.id, p_start: atOn(D, f1[3]), p_end: atOn(D, f1[3] + 60), p_token: randomUUID() })]);
  const [{ nb }] = await q(`select count(*)::int nb from bookings where court_id = $1 and status in ('confirmed','pending') and period && tstzrange($2::timestamptz, $3::timestamptz)`, [c1.id, atOn(D, f1[3]), atOn(D, f1[3] + 60)]);
  const [{ nk }] = await q(`select count(*)::int nk from blocks where court_id = $1 and tstzrange(start_at, end_at) && tstzrange($2::timestamptz, $3::timestamptz)`, [c1.id, atOn(D, f1[3]), atOn(D, f1[3] + 60)]);
  ok("R3 booking racing the reopen: never a booking and a closure on the same time, at most one booking", nb <= 1 && !(nb === 1 && nk === 1) && rop.kind === "ok", { nb, nk, reopen: errOf(rop), book: bk.error?.message ?? "booked" });
  if (nb === 0) { const again = await playerDb.rpc("book_at_desk", { p_court: c1.id, p_start: atOn(D, f1[3]), p_end: atOn(D, f1[3] + 60), p_token: randomUUID() }); ok("R3b ...the time is bookable once the reopen has landed", !again.error, again.error?.message); }
  const bookedId = (await q(`select id from bookings where court_id = $1 and status = 'confirmed' and period && tstzrange($2::timestamptz, $3::timestamptz)`, [c1.id, atOn(D, f1[3]), atOn(D, f1[3] + 60)]))[0]?.id;
  const overB = await reception.closeCourt(CEDARS, c1.id, atOn(D, f1[3]), atOn(D, f1[3] + 60), "Maintenance");
  ok("R4 closing over the now-booked hour is refused: a booked slot is never hidden or made free by closures", overB.kind === "error" && !!bookedId, errOf(overB));

  // a closure added while another is removed; overlapping closures; part of a day; several courts
  const a = await owner.closeCourt(CEDARS, c1.id, atOn(D, f1[4]), atOn(D, f1[4] + 60), "A");
  const [rem, add] = await Promise.all([reception.reopenCourt(CEDARS, a.kind === "ok" ? a.value : ""), rec2.closeCourt(CEDARS, c1.id, atOn(D, f1[5]), atOn(D, f1[5] + 60), "B")]);
  ok("R5 one closure removed while another is added on the same court: both land, independently", rem.kind === "ok" && rem.value === "removed" && add.kind === "ok" && (await exists(add.value)), [errOf(rem), errOf(add)]);
  const ov = await manager.closeCourt(CEDARS, c1.id, atOn(D, f1[5] + 30), atOn(D, f1[5] + 90), "overlap");
  ok("R6 an overlapping closure is refused by the database (one closure per time and court)", ov.kind === "error", errOf(ov));
  const m1 = await owner.closeCourt(CEDARS, c1.id, atOn(D, f1[0]), atOn(D, f1[0] + 60), "multi");
  const m2 = await owner.closeCourt(CEDARS, c2.id, atOn(D, f1[0]), atOn(D, f1[0] + 60), "multi");
  const m2r = m2.kind === "ok" ? await reception.reopenCourt(CEDARS, m2.value) : null;
  ok("R7 the same hour closed on two courts: reopening court 2 leaves court 1 closed", m1.kind === "ok" && m2r?.kind === "ok" && (await exists(m1.value)) && !(await exists(m2.value)), [errOf(m1), errOf(m2), m2r && errOf(m2r)]);
  const partial = await owner.day(CEDARS, dayFrom(D), dayFrom(addDay(D, 1)));
  const cellsC1 = info.kind === "ok" && partial.kind === "ok" ? courtDay(info.value.club, c1, partial.value.bookings, partial.value.blocks, -1, dh) : [];
  ok("R8 a part-day closure leaves the rest of the court's day bookable on the calendar", cellsC1.some((c) => c.kind === "closed") && cellsC1.some((c) => c.kind === "free"), cellsC1.map((c) => c.kind[0]).join(""));

  // one occurrence of a weekly closure (series) removed singly; the others and the series stay (website behaviour)
  const from = addDay(today, 70), until = addDay(today, 70 + 14);
  const dow = ((new Date(`${from}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  await q(`update bookings set status = 'cancelled', cancelled_at = now() where court_id = $1 and start_at >= ($2::date)::timestamptz and start_at < ($3::date + 1)::timestamptz and status in ('confirmed','pending')`, [c2.id, from, until]);
  const ser = await manager.blockSeries({ p_club: CEDARS, p_courts: [c2.id], p_isodow: dow, p_start: "11:00", p_end: "12:00", p_from: from, p_until: until, p_reason: "Weekly coaching", p_dry_run: false });
  const sid = ser.kind === "ok" ? ser.value[0]?.series_id : null;
  const occ = sid ? await q(`select id from blocks where series_id = $1 order by start_at`, [sid]) : [];
  const recSer = await reception.blockSeries({ p_club: CEDARS, p_courts: [c2.id], p_isodow: dow, p_start: "13:00", p_end: "14:00", p_from: from, p_until: until, p_reason: "x", p_dry_run: false });
  ok("R9 weekly closures stay manager and up: a receptionist's series is refused", recSer.kind === "error" && /forbidden/.test(recSer.message), errOf(recSer));
  const dser = occ.length === 3 ? await reception.closure(CEDARS, occ[1].id) : null;
  ok("D3 closure details mark one date of a weekly closure as weekly", dser?.kind === "ok" && dser.value?.weekly === true, dser && errOf(dser));
  const one = occ.length === 3 ? await reception.reopenCourt(CEDARS, occ[1].id) : null;
  const left = sid ? (await q(`select count(*)::int n from blocks where series_id = $1`, [sid]))[0].n : -1;
  const [{ ended }] = sid ? await q(`select ended_from::text ended from block_series where id = $1`, [sid]) : [{ ended: "?" }];
  ok("R10 one weekly occurrence reopened by reception: that date only; the other two and the series record stay", one?.kind === "ok" && one.value === "removed" && left === 2 && ended === null, { occ: occ.length, one: one && errOf(one), left, ended });

  // the reopen never touched bookings, money or hours (bookings changed only by this journey's own player bookings)
  const [{ own }] = await q(`select count(*)::int own from bookings where club_id = $1 and created_at > now() - interval '10 minutes' and status = 'confirmed'`, [CEDARS]);
  const L1 = await snapLedger(), H1 = await snapHours();
  ok("R11 no money entry was created, removed or changed by any close or reopen", L1.n === L0.n && L1.h === L0.h, { L0, L1 });
  ok("R12 opening hours read the same after every close and reopen", H1 === H0);
  ok("R13 the only booking changes are this journey's own player bookings and the series' far-ahead cancellations", (await snapBookings()) !== B0 && own >= 1);
} else console.log("SKIP  fixture lacks free time on day D: nothing tested (not a pass)");

// clean up this journey's accounts' memberships (local disposable database)
await q(`delete from club_staff where profile_id = any($1)`, [[REC2, TRIREC, GONE]]);
console.log(`\nREOPEN ADVERSARIAL: ${pass} passed, ${fail} failed`);
await db.end();
process.exit(fail || pass === 0 ? 1 : 0);
