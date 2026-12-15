/**
 * What the club's own actions on the website mean for the player in the app (§4, 7 Dec; Main #323 0127, #325 0128):
 * a walk-in, a move, a cancellation, a later cutoff change, and the history. The club's actions are its staff's real
 * calls (staff_book, move_booking_priced, club_cancel_booking, the clubs row); the player's side is the app's real
 * screens and reads. Own club (seed-avail.sql), so nothing here moves another journey's fixture.
 */
import { randomUUID } from "node:crypto";
import { screen, waitFor } from "@testing-library/react-native";
import { jwt, signIn, supabase } from "./localSupabase";
import { dbRows, net, serviceUpdate, show, texts } from "./fixtures";
import { device } from "./messagingHelpers";
import { reserve } from "../../lib/reserve";
import { reserveAsShown } from "./quoted";
import { noticeTarget } from "../../lib/activity";
import Booking from "../../app/booking/[id]";
import Bookings from "../../app/(tabs)/bookings";

const CLUB = "c7000000-0000-4000-8000-0000000000c7";
const K1 = "c7100000-0000-4000-8000-0000000000c7", K2 = "c7200000-0000-4000-8000-0000000000c7";
const STAFF = "50000000-0000-4000-8000-000000000005";
const P = (n: 7 | 8 | 9) => `a${n}000000-0000-4000-8000-0000000000a${n}`;
const token = (id: string) => jwt({ sub: id, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] });
const at = (ahead: number, hh: number, mm = 0) => { const d = new Date(Date.now() + 2 * 3600_000 + ahead * 86400_000).toISOString().slice(0, 10); return new Date(`${d}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+02:00`); };
async function book(who: string, court: string, start: Date, mins = 60) {
  const r = await reserveAsShown({ token: randomUUID(), mode: "at_desk", clubId: CLUB, courtId: court, start, end: new Date(start.getTime() + mins * 60_000) }, { auth: { token: token(who) } });
  if (r.kind !== "reserved") throw new Error(JSON.stringify(r));
  return r.value.bookingId;
}
type Notice = { id: string; kind: string; booking_id: string | null; match_id: string | null; body: string };
const notices = (who: string, booking: string) => dbRows<Notice>(`notifications?profile_id=eq.${who}&booking_id=eq.${booking}&select=id,kind,booking_id,match_id,body`);
/** 0127 records each booking's cutoff: the column exists (PostgREST answers an error object, not a list, when it does not). */
const hasCutoffSnapshot = async () => Array.isArray(await dbRows(`bookings?select=cancel_cutoff_source&limit=1`));

beforeEach(() => net.online());
afterEach(() => signIn(null));

test("W-1 a desk walk-in (no account) takes a time: players no longer see it free; it shows in no player's bookings; no name reaches a player", async () => {
  const start = at(7, 18);
  const { data: id, error } = await device(STAFF).rpc("staff_book", { p_club: CLUB, p_court: K2, p_start: start.toISOString(), p_end: new Date(start.getTime() + 3600_000).toISOString(), p_name: "Synthetic Walk-in Guest", p_phone: "+96171999000" });
  expect(error).toBeNull();
  signIn(P(7));
  const { data: slots } = await supabase.rpc("club_day_slots", { p_date: start.toISOString().slice(0, 10), p_sport: null, p_governorate: null, p_district: null, p_query: "Synthetic Availability" });
  expect((slots as { court_id: string; start_at: string }[]).some((r) => r.court_id === K2 && Date.parse(r.start_at) === start.getTime())).toBe(false);
  for (const who of [P(7), P(8)]) {
    const { data } = await device(who).rpc("my_booking", { p_booking: id });
    expect(Array.isArray(data) ? data : data ? [data] : []).toEqual([]);   // not theirs: nothing
  }
  const leaked = await device(P(7)).from("bookings").select("guest_name, guest_phone").eq("id", id as string);
  expect((leaked.data ?? []).map((r: { guest_name: string | null }) => r.guest_name).filter(Boolean)).toEqual([]);
});

test("W-2 the club moves a booking: the player's notice opens that booking, which shows the new court and time", async () => {
  const start = at(8, 10), to = at(8, 14);
  const id = await book(P(8), K1, start);
  // a player's booking moved at the same length keeps its own price (move_price_plan): the desk confirms that price
  const [{ price_usd: price }] = await dbRows<{ price_usd: number }>(`bookings?id=eq.${id}&select=price_usd`);
  const { error } = await device(STAFF).rpc("move_booking_priced", { p_booking: id, p_court: K2, p_start: to.toISOString(), p_end: new Date(to.getTime() + 3600_000).toISOString(),
    p_expected_price: price, p_seen_court: K1, p_seen_start: start.toISOString(), p_seen_end: new Date(start.getTime() + 3600_000).toISOString() });
  expect(error).toBeNull();
  const n = (await notices(P(8), id)).find((x) => x.kind === "booking_changed")!;
  expect(n).toBeTruthy();
  expect(noticeTarget(n)).toMatchObject({ pathname: "/booking/[id]", params: { id } });
  signIn(P(8));
  await show(<Booking />, { id });
  await waitFor(() => expect(texts().join(" ")).toMatch(/Avail Court 2/), { timeout: 15000 });
  expect(texts().join(" ")).toMatch(/14:00/);
  expect(texts().join(" ")).not.toMatch(/Avail Court 1/);
});

test("W-3 the club cancels: the notice opens the booking, which says cancelled with no Cancel button; the history lists it under Past and cancelled", async () => {
  const id = await book(P(9), K1, at(9, 11));
  const { error } = await device(STAFF).rpc("club_cancel_booking", { p_booking: id, p_club_caused: true });
  expect(error).toBeNull();
  const n = (await notices(P(9), id)).find((x) => x.kind === "booking_cancelled")!;
  expect(noticeTarget(n)).toMatchObject({ pathname: "/booking/[id]", params: { id } });
  signIn(P(9));
  await show(<Booking />, { id });
  await waitFor(() => expect(texts().join(" ")).toMatch(/cancelled/i), { timeout: 15000 });
  expect(screen.queryByText("Cancel booking")).toBeNull();
  const [b] = await dbRows<{ status: string }>(`bookings?id=eq.${id}&select=status`);
  expect(b.status).toBe("cancelled");
});

test("W-4 the club changes its cutoff after a booking: the booking screen shows the cutoff that decides (0127: the lower of the booked and the current)", async () => {
  await serviceUpdate("clubs", `id=eq.${CLUB}`, { cancel_cutoff_hours: 6 });
  const id = await book(P(7), K2, at(10, 12));
  await serviceUpdate("clubs", `id=eq.${CLUB}`, { cancel_cutoff_hours: 48 });   // raised after booking
  try {
    const snap = await hasCutoffSnapshot();
    const { data } = await device(P(7)).rpc("my_booking", { p_booking: id });
    const row = (Array.isArray(data) ? data[0] : data) as { club_cancel_cutoff_hours: number };
    // the server's own rule at this stage: 0127 → least(6, 48) = 6; before 0127 → the club's current 48
    expect(row.club_cancel_cutoff_hours).toBe(snap ? 6 : 48);
    signIn(P(7));
    await show(<Booking />, { id });
    await waitFor(() => expect(texts().join(" ")).toMatch(/Free to cancel|hours before you play/), { timeout: 15000 });
    const shown = texts().join(" ");
    expect(shown).toMatch(snap ? /\b6 hours before you play|Free to cancel before/ : /48 hours before you play|Free to cancel before/);
    expect(shown).not.toMatch(snap ? /48 h/ : /\b6 h/);
    // and the cancellation the screen offers is the one the database applies: cancelling now is free (well before 6 h)
    const { error } = await device(P(7)).rpc("cancel_booking", { p_booking: id });
    expect(error).toBeNull();
  } finally {
    await serviceUpdate("clubs", `id=eq.${CLUB}`, { cancel_cutoff_hours: 6 });
  }
});

test("W-5 history: Past and cancelled lists the club-cancelled booking (W-3) as Cancelled, for its player only", async () => {
  signIn(P(9));
  await show(<Bookings />, { view: "past" });
  await waitFor(() => expect(texts().join(" ")).toMatch(/Past and cancelled/), { timeout: 15000 });
  const { fireEvent } = jest.requireActual("@testing-library/react-native");
  await fireEvent.press(screen.getByText("Past and cancelled"));
  await waitFor(() => expect(texts().join(" ")).toMatch(/Synthetic Availability Club/), { timeout: 15000 });
  expect(texts().join(" ")).toMatch(/Cancelled/);
});
