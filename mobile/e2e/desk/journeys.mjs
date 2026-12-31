// Club workspace journeys against the LOCAL disposable API (B11, 9 Dec): the app's own server source (lib/desk/source.ts)
// with real sign-ins, on the stage the device states were loaded at (bash e2e/device-states/load.sh <stage> booking).
// Staff = Device Staff (staff of the two Device clubs); a second club staffed only by Device Charlie proves cross-club
// refusal; Device Bravo is an ordinary player. Nothing here talks to staging or production.
//   bash mobile/e2e/desk/run.sh <stage>
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { API_URL, API_DB, asUser } from "../../../supabase/tests/api/lib.mjs";
import { serverSource } from "../../lib/desk/source.ts";

const require = createRequire(import.meta.url);
if (!/^http:\/\/127\.0\.0\.1:\d+/.test(API_URL) || API_DB !== "courtbook_api") { console.error(`refusing: ${API_URL} / ${API_DB} is not the local test API`); process.exit(2); }
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const db = new Client({ connectionString: `postgresql:///${API_DB}?host=/var/run/postgresql` }); await db.connect();
const q = async (sql, a = []) => (await db.query(sql, a)).rows;

const STAFF = "de00000d-0000-4000-8000-0000000000dd", CHARLIE = "de00000c-0000-4000-8000-0000000000dc", BRAVO = "de00000b-0000-4000-8000-0000000000db";
const DESK = "de0000c1-0000-4000-8000-0000000000c1", C1 = "de0001c1-0000-4000-8000-0000000000c1", C3 = "de0003c1-0000-4000-8000-0000000000c1";
const OTHER = "de0000c9-0000-4000-8000-0000000000c9", OC = "de0001c9-0000-4000-8000-0000000000c9";
let pass = 0, fail = 0;
const ok = (id, cond, info = "") => { if (cond) { pass++; console.log(`PASS  ${id}`); } else { fail++; console.log(`FAIL  ${id} ${info}`); } };

// setup: another club, staffed by Charlie only (cross-club boundary)
await q(`insert into clubs (id, name, slug, payment_mode, timezone, open_time, close_time, cancel_cutoff_hours) values ($1, 'Device Other Club', 'device-other', 'at_desk', 'Asia/Beirut', '00:00', '23:59', 6) on conflict (id) do nothing`, [OTHER]);
await q(`insert into courts (id, club_id, name, sport) values ($1, $2, 'Other Court', 'padel') on conflict (id) do nothing`, [OC, OTHER]);
await q(`insert into price_rules (club_id, start_time, end_time, price_usd, label) select $1, '00:00', '23:59', 25, 'All day' where not exists (select 1 from price_rules where club_id = $1)`, [OTHER]);
await q(`insert into club_staff (club_id, profile_id) values ($1, $2) on conflict do nothing`, [OTHER, CHARLIE]);

const staff = serverSource(asUser(STAFF)), charlie = serverSource(asUser(CHARLIE)), bravo = serverSource(asUser(BRAVO));
// a period in Beirut, d days from today at HH:MM, length in minutes
const T = (d, hm, mins = 60) => {
  const [r] = [null];
  return { start: `(((now() at time zone 'Asia/Beirut')::date + ${d}) + '${hm}'::time) at time zone 'Asia/Beirut'`, mins, r };
};
const at = async (d, hm, mins = 60) => {
  const [r] = await q(`select to_json(s)#>>'{}' as s, to_json(s + make_interval(mins => $1))#>>'{}' as e from (select ${T(d, hm).start} as s) x`, [mins]);
  return { start: new Date(r.s).toISOString(), end: new Date(r.e).toISOString() };
};
const dayRange = async (d) => { const a = await at(d, "00:00", 1440); return [a.start, a.end]; };

for (const door of ["allowed", "refused"]) {
  await q(`update app_settings set value = $1 where key = 'legacy_booking'`, [door]);
  const D = door === "allowed" ? "open" : "closed";
  const p = await at(1, door === "allowed" ? "14:00" : "15:00");
  const w = { club: DESK, court: C3, start: p.start, end: p.end, name: "Walk-in Guest", phone: "+961 3 000 000" };

  // J1 reads
  const club = await staff.club(DESK);
  ok(`J1 [doors ${D}] staff reads the club and its courts`, club.kind === "ok" && club.value.courts.length === 3, JSON.stringify(club).slice(0, 200));
  const [f0, t0] = await dayRange(1);
  const day0 = await staff.day(DESK, f0, t0);
  ok(`J1 [doors ${D}] staff reads the day through desk_bookings`, day0.kind === "ok" && Array.isArray(day0.value.bookings), JSON.stringify(day0).slice(0, 200));

  // J2 price from the server, then a walk-in, a replay, and a second id on the same period
  const price = await staff.quote(C3, p.start, p.end);
  ok(`J2 [doors ${D}] the price is the server's quote (booking_quote)`, price.kind === "ok" && price.value.cents === 3000, JSON.stringify(price));
  const id1 = randomUUID();
  const a = await staff.walkIn(w, id1);
  ok(`J2 [doors ${D}] walk-in books`, a.kind === "booked" && !a.replayed, JSON.stringify(a));
  const b = await staff.walkIn(w, id1);
  ok(`J2 [doors ${D}] the same request id returns the same booking (double tap, retry after a lost answer)`, b.kind === "booked" && b.replayed && a.kind === "booked" && b.booking_id === a.booking_id, JSON.stringify(b));
  const c = await staff.walkIn(w, randomUUID());
  ok(`J2 [doors ${D}] another submission on the same period is refused slot_taken; nothing booked`, c.kind === "refused" && c.code === "slot_taken", JSON.stringify(c));
  const n = await q(`select count(*)::int n from bookings where court_id = $1 and start_at = $2 and status <> 'cancelled'`, [C3, p.start]);
  ok(`J2 [doors ${D}] exactly one booking exists for that period`, n[0].n === 1, JSON.stringify(n));
  const changed = await staff.walkIn({ ...w, name: "Someone else" }, id1);
  ok(`J2 [doors ${D}] the same id with other details is refused (request_conflict), not booked again`, changed.kind === "refused" && changed.code === "request_conflict", JSON.stringify(changed));

  // J3 lost answer: check, never received, withdraw
  ok(`J3 [doors ${D}] check after a lost answer: landed`, (await staff.checkRequest(DESK, id1)).kind === "ok" && (await staff.checkRequest(DESK, id1)).value === "landed");
  const ghost = randomUUID();
  const g = await staff.checkRequest(DESK, ghost);
  ok(`J3 [doors ${D}] a request the server never received: not_received`, g.kind === "ok" && g.value === "not_received", JSON.stringify(g));
  const wd = await staff.withdraw(DESK, ghost);
  ok(`J3 [doors ${D}] discard before it lands: withdrawn`, wd.kind === "ok" && wd.value === "withdrawn", JSON.stringify(wd));
  const p2 = await at(1, door === "allowed" ? "17:00" : "18:00");
  const late = await staff.walkIn({ ...w, start: p2.start, end: p2.end }, ghost);
  ok(`J3 [doors ${D}] the discarded request arriving late books nothing`, late.kind === "withdrawn", JSON.stringify(late));
  const wd2 = await staff.withdraw(DESK, id1);
  ok(`J3 [doors ${D}] discarding a request that already landed returns its booking (never "discarded" while booked)`, wd2.kind === "ok" && wd2.value === "landed", JSON.stringify(wd2));

  // J4 move at the price shown; a stale screen is refused
  const bid = a.kind === "booked" ? a.booking_id : null;
  const p3 = await at(1, door === "allowed" ? "20:00" : "21:00");
  const qm = await staff.quoteMove(bid, C3, p3.start, p3.end);
  ok(`J4 [doors ${D}] quote_move answers the price before and after`, qm.kind === "ok" && qm.value.next === 30, JSON.stringify(qm));
  const stale = await staff.move(bid, C3, p3.start, p3.end, 30, { court: C3, start: p2.start, end: p2.end });
  ok(`J4 [doors ${D}] a move from a stale screen is refused (booking_changed_elsewhere)`, stale.kind === "error" && /booking_changed_elsewhere/.test(stale.message), JSON.stringify(stale));
  const mv = await staff.move(bid, C3, p3.start, p3.end, 30, { court: C3, start: p.start, end: p.end });
  ok(`J4 [doors ${D}] the move succeeds at the quoted price`, mv.kind === "ok", JSON.stringify(mv));

  // J5 a player's reservation and a walk-in on the same period: whoever is first wins, the other is refused
  const p4 = await at(2, door === "allowed" ? "10:00" : "11:00");
  const bq = await asUser(BRAVO).rpc("booking_quote", { p_court: C1, p_start: p4.start, p_end: p4.end });
  const pr = await asUser(BRAVO).rpc("reserve_quoted", { p_court: C1, p_start: p4.start, p_end: p4.end, p_token: randomUUID(), p_quote: bq.data });
  ok(`J5 [doors ${D}] the player reserves first (reserve_quoted)`, !pr.error, JSON.stringify(pr.error ?? pr.data).slice(0, 200));
  const after = await staff.walkIn({ ...w, court: C1, start: p4.start, end: p4.end, name: "Desk guest" }, randomUUID());
  ok(`J5 [doors ${D}] the desk walk-in on the player's period is refused slot_taken`, after.kind === "refused" && after.code === "slot_taken", JSON.stringify(after));
  const p5 = await at(2, door === "allowed" ? "13:00" : "14:00");
  const first = await staff.walkIn({ ...w, court: C1, start: p5.start, end: p5.end, name: "Desk first" }, randomUUID());
  const bq2 = await asUser(BRAVO).rpc("booking_quote", { p_court: C1, p_start: p5.start, p_end: p5.end });
  const pr2 = await asUser(BRAVO).rpc("reserve_quoted", { p_court: C1, p_start: p5.start, p_end: p5.end, p_token: randomUUID(), p_quote: bq2.data });
  ok(`J5 [doors ${D}] desk first: the player's reservation is refused, never double-booked`, first.kind === "booked" && (pr2.error || /slot_taken|unavailable|taken/.test(JSON.stringify(pr2.data))), JSON.stringify(pr2).slice(0, 200));

  // J6 close a free period; a closure over a booking is refused
  const cd = door === "allowed" ? 3 : 5;   // each round closes on its own day (an overlapping closure is refused: overlaps_existing_block)
  const p6 = await at(cd, "08:00", 120);
  const cl = await staff.closeCourt(DESK, C3, p6.start, p6.end, "Maintenance");
  ok(`J6 [doors ${D}] close a free period (staff_block)`, cl.kind === "ok", JSON.stringify(cl));
  const clBad = await staff.closeCourt(DESK, C1, p4.start, p4.end, "Maintenance");
  ok(`J6 [doors ${D}] a closure over a booking is refused`, clBad.kind === "error", JSON.stringify(clBad));
  const blocked = await staff.walkIn({ ...w, start: p6.start, end: (await at(cd, "09:00")).start }, randomUUID());
  ok(`J6 [doors ${D}] a walk-in on a closed period is refused`, blocked.kind === "refused", JSON.stringify(blocked));
  const twice = await staff.closeCourt(DESK, C3, p6.start, p6.end, "Again");
  ok(`J6 [doors ${D}] closing an already closed period is refused (overlaps_existing_block)`, twice.kind === "error" && /overlaps_existing_block/.test(twice.message), JSON.stringify(twice));

  // J7 cancel, then the period is bookable again
  const cx = await staff.cancel(first.kind === "booked" ? first.booking_id : "", false);
  ok(`J7 [doors ${D}] staff cancels (club_cancel_booking)`, cx.kind === "ok", JSON.stringify(cx));
  const again = await staff.walkIn({ ...w, court: C1, start: p5.start, end: p5.end, name: "After cancel" }, randomUUID());
  ok(`J7 [doors ${D}] the cancelled period is bookable again`, again.kind === "booked", JSON.stringify(again));
}

// J8 cross-club and non-staff: refused, and nothing is read
const cxDay = await charlie.day(DESK, ...(await dayRange(1)));
ok("J8 staff of another club cannot read this club's day", cxDay.kind === "error" || (cxDay.kind === "ok" && cxDay.value.bookings.length === 0), JSON.stringify(cxDay).slice(0, 200));
const pr8 = await at(4, "12:00");
const cxWalk = await charlie.walkIn({ club: DESK, court: C1, start: pr8.start, end: pr8.end, name: "x", phone: "" }, randomUUID());
ok("J8 staff of another club cannot book a walk-in here", cxWalk.kind === "refused" && cxWalk.code === "forbidden", JSON.stringify(cxWalk));
const cxContacts = await charlie.contacts(DESK, (await q(`select id from bookings where club_id = $1 limit 5`, [DESK])).map((r) => r.id));
ok("J8 staff of another club get no guest contacts of this club", cxContacts.kind === "error" || Object.keys(cxContacts.value).length === 0, JSON.stringify(cxContacts).slice(0, 200));
const own = await charlie.walkIn({ club: OTHER, court: OC, start: pr8.start, end: pr8.end, name: "Own club", phone: "" }, randomUUID());
ok("J8 the same person works normally at their own club", own.kind === "booked", JSON.stringify(own));
const wrongCourt = await charlie.walkIn({ club: OTHER, court: C1, start: pr8.start, end: pr8.end, name: "x", phone: "" }, randomUUID());
ok("J8 their own club id with another club's court is refused", wrongCourt.kind === "refused", JSON.stringify(wrongCourt));
const pDay = await bravo.day(DESK, ...(await dayRange(1)));
ok("J9 an ordinary player cannot read the desk day", pDay.kind === "error" || (pDay.kind === "ok" && pDay.value.bookings.length === 0), JSON.stringify(pDay).slice(0, 200));
const pWalk = await bravo.walkIn({ club: DESK, court: C1, start: pr8.start, end: pr8.end, name: "x", phone: "" }, randomUUID());
ok("J9 an ordinary player cannot book a walk-in", pWalk.kind === "refused" && pWalk.code === "forbidden", JSON.stringify(pWalk));
const pBlock = await bravo.closeCourt(DESK, C1, pr8.start, pr8.end, "x");
ok("J9 an ordinary player cannot close a court", pBlock.kind === "error", JSON.stringify(pBlock));

// J10 Main's new functions are not in the database yet: the app says "not available", never invents
for (const [name, r] of [["memberships", await staff.memberships()], ["find", await staff.find(DESK, "x", pr8.start, pr8.end)], ["dashboard", await staff.dashboard(DESK, "2026-12-01", "2026-12-07")],
  ["money day", await staff.moneyDay(DESK, "2026-12-10")], ["record payment", await staff.recordPayment(DESK, "b", "cash", 100, randomUUID())]]) {
  ok(`J10 ${name}: unavailable on this server (Main's 0.9.0 contract), not invented`, r.kind === "unavailable", JSON.stringify(r).slice(0, 160));
}
await db.end();
console.log(`\nDESK JOURNEYS: ${fail ? "FAIL" : "PASS"} (${pass} passed, ${fail} failed)`);
process.exit(fail ? 1 : 0);
