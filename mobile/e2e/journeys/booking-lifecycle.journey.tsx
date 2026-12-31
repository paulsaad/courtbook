/**
 * Booking lifecycle journeys: the app's OWN reservation code (lib/reserve.ts reserve/findByToken) and the REAL booking
 * screen against the REAL local database. Protections are never relaxed: the database decides every race.
 */
import { act, fireEvent, screen } from "@testing-library/react-native";
import { randomUUID } from "node:crypto";
import Booking from "../../app/booking/[id]";
import { reserve, findByToken } from "../../lib/reserve";
import { reserveAsShown } from "./quoted";
import { jwt, signIn } from "./localSupabase";
import { F, alerts, dbRows, dbUntil, net, serviceInsert, serviceUpdate, show, texts } from "./fixtures";

type B = { id: string; player_id: string; status: string; price_usd: number };
const token = (id: string) => jwt({ sub: id, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] });
const slot = (daysAhead: number, hh: number, mins = 60) => {
  // club time Asia/Beirut = UTC+2 in December
  const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() + daysAhead);
  const start = new Date(d.getTime() + (hh - 2) * 3600000); return { start, end: new Date(start.getTime() + mins * 60000) };
};
const COURT2 = "c2000000-0000-4000-8000-000000000002";
const E = (n: number) => `e${n}000000-0000-4000-8000-0000000000e${n}`;   // one synthetic player per journey (limits respected)
const ALLDAY = { club: "c9000000-0000-4000-8000-0000000000c9", court: "c9100000-0000-4000-8000-0000000000c9" };
const attempt = (s: { start: Date; end: Date }, tok = randomUUID()) => ({ token: tok, mode: "at_desk", clubId: F.club, courtId: COURT2, start: s.start, end: s.end });
const bookingsAt = (s: { start: Date }) => dbRows<B>(`bookings?court_id=eq.${COURT2}&start_at=eq.${encodeURIComponent(s.start.toISOString())}&status=neq.cancelled&select=id,player_id,status,price_usd`);

beforeEach(() => net.online());
afterEach(() => { jest.restoreAllMocks(); signIn(null); });

test("competing reservations: A and B reserve the same court and time at the same moment → exactly one booking", async () => {
  const s = slot(10, 9);
  const [ra, rb] = await Promise.all([
    reserveAsShown(attempt(s), { auth: { token: token(E(1)) } }),
    reserveAsShown(attempt(s), { auth: { token: token(E(2)) } }),
  ]);
  const won = [ra, rb].filter((r) => r.kind === "reserved");
  expect(won).toHaveLength(1);
  const lost = [ra, rb].find((r) => r.kind !== "reserved")!;
  expect(lost.kind).toBe("refused");
  expect(await bookingsAt(s)).toHaveLength(1);
});

test("repeated Reserve (a double tap: the same attempt token) → one booking, the second answer is the same booking", async () => {
  const s = slot(10, 11);
  const a = attempt(s);
  const first = await reserveAsShown(a, { auth: { token: token(E(3)) } });
  const again = await reserveAsShown(a, { auth: { token: token(E(3)) } });
  expect(first.kind).toBe("reserved"); expect(again.kind).toBe("reserved");
  if (first.kind === "reserved" && again.kind === "reserved") expect(again.value.bookingId).toBe(first.value.bookingId);
  expect(await bookingsAt(s)).toHaveLength(1);
});

test("account switch during a reservation: the attempt carries A's own token, so the booking is A's even if B is signed in when it lands", async () => {
  const s = slot(10, 13);
  signIn(E(4));
  const pending = reserveAsShown(attempt(s), { auth: { token: token(E(4)) } });
  signIn(F.B);
  const r = await pending;
  expect(r.kind).toBe("reserved");
  const rows = await bookingsAt(s);
  expect(rows.map((x) => x.player_id)).toEqual([E(4)]);
});

test("lost reservation answer: findByToken recovers exactly that booking for its owner, and nothing for another account", async () => {
  const s = slot(10, 15);
  const a = attempt(s);
  const r = await reserveAsShown(a, { auth: { token: token(E(5)) } });
  expect(r.kind).toBe("reserved");
  const [row] = await bookingsAt(s);
  expect(await findByToken(a.token, { userId: E(5), token: token(E(5)) })).toEqual({ kind: "found", bookingId: row.id, status: "confirmed" });
  expect(await findByToken(a.token, { userId: F.B, token: token(F.B) })).toEqual({ kind: "absent" });
});

test("cancellation inside the cutoff: the screen says so before asking; the database cancels; no refund is promised", async () => {
  const start = new Date(Date.now() + 3 * 3600000); start.setUTCMinutes(0, 0, 0);
  // a 1-hour slot may not cross midnight in Beirut (the all-day club closes 23:59): a 23:00 start moves to 00:00, still inside the cutoff
  if (new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Beirut", hour: "2-digit", hourCycle: "h23" }).format(start) === "23") start.setTime(start.getTime() + 3600000);
  const id = randomUUID();
  await serviceInsert("bookings", [{ id, club_id: ALLDAY.club, court_id: ALLDAY.court, player_id: E(6), start_at: start.toISOString(), end_at: new Date(start.getTime() + 3600000).toISOString(), status: "confirmed", source: "app", price_usd: 30, fee_usd: 0 }]);
  const seen = alerts((t) => (t === "Cancel this booking?" ? "Yes, cancel" : null));
  signIn(E(6)); await show(<Booking />, { id });
  await screen.findByText("$30 at the club", {}, { timeout: 20000 });
  expect(texts().join(" ")).toMatch(/Less than 6 h before start/);
  await fireEvent.press(screen.getByText("Cancel booking"));
  await dbUntil<B>(`bookings?id=eq.${id}&select=status`, (r) => r[0]?.status === "cancelled");
  expect(seen[0]?.message).toMatch(/inside the cutoff/);
  expect(seen[0]?.message).not.toMatch(/refunded in full/);
});

test("club cancellation: the club cancels B's booking → B's booking screen shows it cancelled, with no Cancel button", async () => {
  const s = slot(11, 10);
  const r = await reserveAsShown(attempt(s), { auth: { token: token(F.B) } });
  if (r.kind !== "reserved") throw new Error(JSON.stringify(r));
  signIn(F.S);
  const { supabase } = jest.requireActual("./localSupabase");
  expect((await supabase.rpc("club_cancel_booking", { p_booking: r.value.bookingId, p_club_caused: true })).error).toBeNull();
  signIn(F.B); await show(<Booking />, { id: r.value.bookingId });
  expect(await screen.findByText(/^cancelled$/i, {}, { timeout: 20000 })).toBeTruthy();
  expect(screen.queryByText("Cancel booking")).toBeNull();
  const notes = await dbRows<{ kind: string }>(`notifications?profile_id=eq.${F.B}&booking_id=eq.${r.value.bookingId}&select=kind`);
  expect(notes.map((n) => n.kind)).toContain("booking_cancelled");
});

test("changed court price after booking: the booking keeps the price it was made at", async () => {
  const s = slot(11, 12);
  const r = await reserveAsShown(attempt(s), { auth: { token: token(E(2)) } });
  if (r.kind !== "reserved") throw new Error(JSON.stringify(r));
  await serviceUpdate("price_rules", `club_id=eq.${F.club}`, { price_usd: 55 });          // the club raises its price
  signIn(E(2)); await show(<Booking />, { id: r.value.bookingId });
  expect(await screen.findByText("$30 at the club", {}, { timeout: 20000 })).toBeTruthy();
  expect(texts().join(" ")).not.toMatch(/\$55/);
});

test("hold expiry: an expired hold is shown as not booked, with no pay or cancel action", async () => {
  const s = slot(12, 10);
  const id = randomUUID();
  await serviceInsert("bookings", [{ id, club_id: F.club, court_id: COURT2, player_id: F.A, start_at: s.start.toISOString(), end_at: s.end.toISOString(), status: "expired", source: "app", price_usd: 30, fee_usd: 0, hold_expires_at: new Date(Date.now() - 60000).toISOString() }]);
  signIn(F.A); await show(<Booking />, { id });
  await act(async () => { await new Promise((r) => setTimeout(r, 3000)); });
  expect(texts().join(" ")).toMatch(/hold expired|not booked/i);
  expect(screen.queryByText("Cancel booking")).toBeNull();
  expect(screen.queryByTestId("booking-pay")).toBeNull();
});

afterAll(async () => { await serviceUpdate("price_rules", `club_id=eq.${F.club}`, { price_usd: 30 }); });
