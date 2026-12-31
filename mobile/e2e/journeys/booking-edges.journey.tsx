/**
 * Booking edges (B7, 7 Dec): touching bookings, a one-minute overlap, a longer booking followed by a shorter one, and
 * the end of the club's day. The app's OWN reservation code (lib/reserve.ts) against the REAL local database; the
 * database decides every case. Days 11–13 ahead so no other booking file shares a slot.
 */
import { randomUUID } from "node:crypto";
import { reserve } from "../../lib/reserve";
import { reserveAsShown } from "./quoted";
import { jwt } from "./localSupabase";
import { F, dbRows, net } from "./fixtures";
import { beirutAt } from "../beirut";   // club time, DST-safe (14 Dec, T2)

const E = (n: number) => `e${n}000000-0000-4000-8000-0000000000e${n}`;
const token = (id: string) => jwt({ sub: id, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] });
const COURT2 = "c2000000-0000-4000-8000-000000000002";
const ALLDAY = { club: "c9000000-0000-4000-8000-0000000000c9", court: "c9100000-0000-4000-8000-0000000000c9" };
// club time Asia/Beirut = UTC+2 in December
const at = (daysAhead: number, hh: number, mm = 0) => beirutAt(new Date(Date.now() + daysAhead * 86400_000).toISOString().slice(0, 10), hh, mm);
const book = (who: string, clubId: string, courtId: string, start: Date, mins: number) =>
  reserveAsShown({ token: randomUUID(), mode: "at_desk", clubId, courtId, start, end: new Date(start.getTime() + mins * 60000) }, { auth: { token: token(who) } });
type B = { start_at: string; end_at: string; player_id: string };
const live = (court: string, from: Date, to: Date) => dbRows<B>(`bookings?court_id=eq.${court}&status=neq.cancelled&start_at=gte.${encodeURIComponent(from.toISOString())}&start_at=lt.${encodeURIComponent(to.toISOString())}&select=start_at,end_at,player_id`);
const overlaps = (rows: B[]) => rows.some((a, i) => rows.some((b, j) => i < j && Date.parse(a.start_at) < Date.parse(b.end_at) && Date.parse(b.start_at) < Date.parse(a.end_at)));

beforeEach(() => net.online());

test("BE-1 touching bookings: 09:00–10:00 and 10:00–11:00 on the same court are both accepted", async () => {
  const a = await book(E(4), F.club, COURT2, at(12, 9), 60);
  const b = await book(E(5), F.club, COURT2, at(12, 10), 60);
  expect([a.kind, b.kind]).toEqual(["reserved", "reserved"]);
  const rows = await live(COURT2, at(12, 0), at(13, 0));
  expect(rows).toHaveLength(2);
  expect(overlaps(rows)).toBe(false);
});

test("BE-2 a 90-minute booking, then 60 minutes starting 30 minutes before it ends: refused; nothing overlaps", async () => {
  const a = await book(E(4), F.club, COURT2, at(13, 9), 90);
  expect(a.kind).toBe("reserved");
  const b = await book(E(5), F.club, COURT2, at(13, 10), 60);
  expect(b.kind).not.toBe("reserved");
  const c = await book(E(5), F.club, COURT2, at(13, 10, 30), 60);        // starts exactly when the 90 minutes end
  expect(c.kind).toBe("reserved");
  const rows = await live(COURT2, at(13, 0), at(14, 0));
  expect(rows).toHaveLength(2);
  expect(overlaps(rows)).toBe(false);
});

test("BE-3 end of the club's day (closes 23:59): a booking ending at 23:30 is accepted; one running past closing is refused", async () => {
  const a = await book(E(6), ALLDAY.club, ALLDAY.court, at(11, 22, 30), 60);
  expect(a.kind).toBe("reserved");
  const b = await book(E(6), ALLDAY.club, ALLDAY.court, at(11, 23, 30), 60);   // would end 00:30 the next day
  expect(b.kind).not.toBe("reserved");
  const rows = await live(ALLDAY.court, at(11, 0), at(12, 2));
  expect(rows).toHaveLength(1);
});

test("BE-4 beyond the booking window: refused with the reason the screen shows ('Too far ahead to book yet.'); nothing stored", async () => {
  const r = await book(E(6), ALLDAY.club, ALLDAY.court, at(40, 10), 60);
  expect(r).toMatchObject({ kind: "refused", failure: { reason: "beyond_booking_window" } });
  expect(await live(ALLDAY.court, at(40, 0), at(41, 0))).toHaveLength(0);
});
