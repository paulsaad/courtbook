/**
 * A commercial player journey on the REAL screens and the REAL local database (P1, 7 Dec evening), at the fee-online
 * club: the club page (a time and a court, the authoritative quote read at the tap) → Reserve → the payment screen →
 * the provider's page (Main's fake gateway: the player pays there) → back in the app, the server's answer confirms →
 * the booking screen. Then the price changes for the next booking: asked with the full breakdown, nothing booked until
 * accepted. Every step checks the database's records. Website payment engine and fake gateway: server.ts. Not Whish.
 */
import { randomUUID } from "node:crypto";
import { Alert } from "react-native";
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { signIn, supabase } from "../journeys/localSupabase";
import { dbRows, serviceUpdate, show, texts } from "../journeys/fixtures";
import * as nav from "../journeys/nav";
import { gw, startServer, stopServer } from "./server";
import { reservations } from "../../lib/pendingReservation";
import Club from "../../app/club/[id]";
import Pay from "../../app/pay/[id]";
import Booking from "../../app/booking/[id]";

// the provider's page, "opened in the system browser": the player pays there, then comes back to the app
const mockPaid: string[] = [];
const mockProvider = { pay: (_att: string): unknown => { throw new Error("not wired"); } };
jest.mock("expo-web-browser", () => ({
  openAuthSessionAsync: async (url: string) => { const att = url.split("/").pop()!; mockPaid.push(att); mockProvider.pay(att); return { type: "success", url: "matchslot://payment-return" }; },
  maybeCompleteAuthSession: () => ({}),
}));
// the journey environment has no app.json scheme: the return address the screen builds is given here
jest.mock("expo-linking", () => ({ ...jest.requireActual("expo-linking"), createURL: (p: string) => `matchslot://${p}` }));

const CLUB = "cf000000-0000-4000-8000-0000000000cf";
const COURT = "cf400000-0000-4000-8000-0000000000cf";
const ME = "f4000000-0000-4000-8000-0000000000f4";
const at = (day: number, hh: number) => { const d = new Date(Date.now() + 2 * 3600_000 + day * 86400_000).toISOString().slice(0, 10); return new Date(`${d}T${String(hh).padStart(2, "0")}:00:00+02:00`); };
const beirutDate = (d: Date) => new Date(d.getTime() + 2 * 3600_000).toISOString().slice(0, 10);
let alerts: { title: string; message?: string; buttons: { text?: string; style?: string; onPress?: () => void }[] }[] = [];

let has0132 = true;
beforeAll(async () => {
  await startServer();
  // this file's gateway is its own instance: its charge references start past the other files' (a repeated G-1 is a
  // duplicate provider reference, which the database rightly refuses)
  (gw as unknown as { seq: number }).seq = 2_000_000;
  mockProvider.pay = (att) => gw.pay(att);
  signIn(ME);
  has0132 = (await supabase.rpc("my_payment_state", {})).error?.code !== "PGRST202";
});
afterAll(stopServer);
beforeEach(() => {
  alerts = [];
  jest.spyOn(Alert, "alert").mockImplementation((title, message, buttons) => { alerts.push({ title: String(title), message: message ?? undefined, buttons: (buttons ?? []) as never }); });
  nav.clear();
});
afterEach(() => jest.restoreAllMocks());

async function reserveOnClubPage(start: Date) {
  signIn(ME);
  await reservations().setUser(ME);
  await show(<Club />, { id: CLUB, name: "Synthetic Fee Club", date: beirutDate(start), at: start.toISOString() });
  await waitFor(() => expect(screen.getByTestId(`court-${COURT}`)).toBeTruthy(), { timeout: 20000 });
  await act(async () => { fireEvent.press(screen.getByTestId(`court-${COURT}`)); });
  await waitFor(() => expect(texts().join(" ")).toMatch(/\$30/), { timeout: 15000 });
  await act(async () => { fireEvent.press(screen.getByTestId("reserve-button")); });
}

test("CJ-0 a server without the payment-state check (0132): Reserve at a fee club starts nothing (fail closed) and says why", async () => {
  if (has0132) return;
  const start = at(4, 18);
  await reserveOnClubPage(start);
  await waitFor(() => expect(texts().join(" ")).toMatch(/couldn't check your earlier payments/), { timeout: 15000 });
  expect(await dbRows(`bookings?court_id=eq.${COURT}&start_at=eq.${encodeURIComponent(start.toISOString())}&select=id`)).toEqual([]);
});

test("CJ-1 reserve at a fee club → pay the fee on the provider's page → confirmed → the booking screen → the player cancels (fee kept, as the terms say); the database agrees at every step", async () => {
  if (!has0132) return;                                     // CJ-0 covers a server without it
  const start = at(4, 20);
  await reserveOnClubPage(start);
  await waitFor(() => expect(nav.log.some((l) => (l.to as { pathname?: string })?.pathname === "/pay/[id]")).toBe(true), { timeout: 20000 });
  const bookingId = ((nav.log.find((l) => (l.to as { pathname?: string })?.pathname === "/pay/[id]")!.to) as { params: { id: string } }).params.id;
  const [b] = await dbRows<{ status: string; price_usd: number; fee_usd: number; court_id: string; start_at: string }>(`bookings?id=eq.${bookingId}&select=status,price_usd,fee_usd,court_id,start_at`);
  expect([b.status, Number(b.price_usd), Number(b.fee_usd), b.court_id, Date.parse(b.start_at)]).toEqual(["pending", 30, 2, COURT, start.getTime()]);
  // the payment screen: the terms, then Pay
  nav.clear();
  await show(<Pay />, { id: bookingId });
  await waitFor(() => expect(texts().join(" ")).toMatch(/Pay the booking fee to confirm/), { timeout: 20000 });
  expect(texts().join(" ")).toMatch(/\$2\.00/);
  await act(async () => { fireEvent.press(screen.getByTestId("pay-primary")); });
  await waitFor(() => expect(mockPaid).toHaveLength(1), { timeout: 20000 });
  await waitFor(() => expect(texts().join(" ")).toMatch(/Court booked/), { timeout: 20000 });
  const [p] = await dbRows<{ status: string; total_usd: number }>(`payments?booking_id=eq.${bookingId}&select=status,total_usd`);
  expect([p.status, Number(p.total_usd)]).toEqual(["paid", 2]);
  expect((await dbRows<{ status: string }>(`bookings?id=eq.${bookingId}&select=status`))[0].status).toBe("confirmed");
  expect((await dbRows(`fee_charges?payment_id=eq.${(await dbRows<{ id: string }>(`payments?booking_id=eq.${bookingId}&select=id`))[0].id}&disposition=eq.kept&select=id`))).toHaveLength(1);
  // the booking screen
  await show(<Booking />, { id: bookingId });
  await waitFor(() => expect(texts().join(" ")).toMatch(/MatchSlot fee \$2\.00 paid/), { timeout: 20000 });
  expect(texts().join(" ")).toMatch(/Synthetic Fee Club/);
  expect(texts().join(" ")).toMatch(/The \$2\.00 booking fee is not refunded when you cancel/);
  // the player cancels (outside the cutoff): asked first; then cancelled; the fee is kept, as the terms said
  await act(async () => { fireEvent.press(screen.getByText("Cancel booking")); });
  await waitFor(() => expect(alerts.length).toBeGreaterThan(0), { timeout: 10000 });
  const confirm = alerts[alerts.length - 1].buttons.find((x) => x.style !== "cancel" && /cancel/i.test(x.text ?? "") && !/keep|not now/i.test(x.text ?? ""));
  expect(confirm).toBeTruthy();
  await act(async () => { confirm!.onPress!(); });
  await waitFor(async () => expect((await dbRows<{ status: string }>(`bookings?id=eq.${bookingId}&select=status`))[0].status).toBe("cancelled"), { timeout: 15000 });
  expect((await dbRows<{ status: string }>(`payments?booking_id=eq.${bookingId}&select=status`))[0].status).toBe("paid");
});

test("CJ-2 the court price changed since the page showed it: the full breakdown is asked, NOTHING is held or paid; Accept holds at exactly the new amounts", async () => {
  if (!has0132) return;
  const start = at(5, 20);
  await serviceUpdate("clubs", `id=eq.${CLUB}`, { service_fee_usd: 2 });
  const label = `CJ-2 ${randomUUID().slice(0, 6)}`;
  signIn(ME);
  await reservations().setUser(ME);
  await show(<Club />, { id: CLUB, name: "Synthetic Fee Club", date: beirutDate(start), at: start.toISOString() });
  await waitFor(() => expect(screen.getByTestId(`court-${COURT}`)).toBeTruthy(), { timeout: 20000 });
  await act(async () => { fireEvent.press(screen.getByTestId(`court-${COURT}`)); });
  await waitFor(() => expect(texts().join(" ")).toMatch(/\$30/), { timeout: 15000 });
  // the club edits its price for this court and hour while the page is open
  const { admin } = jest.requireActual("./server") as typeof import("./server");
  await admin().from("price_rules").insert({ club_id: CLUB, court_id: COURT, start_time: "20:00", end_time: "21:00", price_usd: 42, label });
  try {
    await act(async () => { fireEvent.press(screen.getByTestId("reserve-button")); });
    await waitFor(() => expect(alerts).toHaveLength(1), { timeout: 15000 });
    expect(alerts[0].title).toBe("The price has changed");
    expect(alerts[0].message).toContain("The court now costs $42.00 for 60 min (it was $30.00).");
    expect(alerts[0].message).toContain("Court: $42.00, paid at the club\nBooking fee: $2.00, paid in the app\nTotal: $44.00");
    expect(await dbRows(`bookings?court_id=eq.${COURT}&start_at=eq.${encodeURIComponent(start.toISOString())}&select=id`)).toEqual([]);
    await act(async () => { alerts[0].buttons.find((x) => x.text === "Accept $44.00 and reserve")!.onPress!(); });
    await waitFor(() => expect(nav.log.some((l) => (l.to as { pathname?: string })?.pathname === "/pay/[id]")).toBe(true), { timeout: 20000 });
    const [b] = await dbRows<{ price_usd: number; fee_usd: number; status: string }>(`bookings?court_id=eq.${COURT}&start_at=eq.${encodeURIComponent(start.toISOString())}&select=price_usd,fee_usd,status`);
    expect([Number(b.price_usd), Number(b.fee_usd), b.status]).toEqual([42, 2, "pending"]);
  } finally { await admin().from("price_rules").delete().eq("label", label); }
});
