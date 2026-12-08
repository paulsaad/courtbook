/**
 * The booking page's Payment row at a club that takes payment in the app (overnight audit, 1 Dec; before M12).
 * It said "Paid $X" for every payment that was not refund_due/refunded — pending, failed, expired, none yet, still
 * loading, and a failed read. "Paid" is now said only when the payments row says so. Nothing about paying changed.
 */
jest.setTimeout(20_000);
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } } }));
const mockParams = { current: {} as Record<string, string> };
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), dismissTo: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/", useLocalSearchParams: () => mockParams.current , useFocusEffect: (cb: () => (() => void) | void) => jest.requireActual("react").useEffect(cb, [cb]) }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import Booking from "../app/booking/[id]";
import { paymentRow } from "../lib/paymentStatus";
import { supabase as m1Supabase } from "../lib/supabase";
import { installM1Tables } from "./fixtures/m1Tables";
installM1Tables(m1Supabase as never, () => "me");

const from = supabase.from as jest.Mock;
const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
type Answer = { data: unknown; error: unknown };
const ok = (data: unknown): Answer => ({ data, error: null });
const LOST: Answer = { data: null, error: { message: "Failed to fetch" } };
const AMOUNTS = { court: 30, fee: 1 };

describe("paymentRow", () => {
  const pay = (status: string, total_usd: number | null = 31) => ({ status, total_usd });
  it("says Paid only for a paid payment (and paid-then-refunding ones)", () => {
    expect(paymentRow("ready", pay("paid"), AMOUNTS)).toEqual({ label: "Paid", value: "$31", note: "Court $30 + fee $1" });
    expect(paymentRow("ready", pay("refund_due"), AMOUNTS)).toMatchObject({ label: "Paid", note: "Refund due" });
    expect(paymentRow("ready", pay("refunded"), AMOUNTS)).toMatchObject({ label: "Refunded", value: "$31" });
  });
  it("pending, failed, expired: not paid", () => {
    expect(paymentRow("ready", pay("pending"), AMOUNTS)).toEqual({ label: "Payment", value: "Waiting for payment", note: "$31 · not confirmed yet" });
    expect(paymentRow("ready", pay("failed"), AMOUNTS)).toEqual({ label: "Payment", value: "Payment failed", note: "Payment not confirmed", tone: "danger" });
    expect(paymentRow("ready", pay("expired"), AMOUNTS)).toEqual({ label: "Payment", value: "Payment window expired", note: "The time to pay ran out", tone: "danger" });
  });
  it("no payment, still loading, offline, a failed read, an unknown status: never Paid", () => {
    const rows = [
      paymentRow("ready", null, AMOUNTS), paymentRow("loading", undefined, AMOUNTS), paymentRow("offline", undefined, AMOUNTS),
      paymentRow("failed", undefined, AMOUNTS), paymentRow("ready", pay("chargeback"), AMOUNTS),
    ];
    for (const r of rows) { expect(r.label).toBe("Payment"); expect(r.value).not.toMatch(/\$/); }
    expect(rows[3]).toMatchObject({ value: "Couldn't check the payment", retry: true });
  });
  it("missing, pending, failed and expired describe CourtBook's record: no claim that nothing was charged or that it is unpaid", () => {
    const rows = [paymentRow("ready", null, AMOUNTS), paymentRow("ready", pay("pending"), AMOUNTS), paymentRow("ready", pay("expired"), AMOUNTS),
      paymentRow("ready", pay("failed"), AMOUNTS)];
    expect(rows[0]).toEqual({ label: "Payment", value: "No payment on record" });
    for (const r of rows) {
      const words = [r.label, r.value, r.note ?? ""].join(" | ");
      expect(words).not.toMatch(/charged|not paid|unpaid|nothing was|no money|free/i);
    }
  });
  it("stale: the earlier status and its explanation kept, the warning added, Try again; never a status it didn't have", () => {
    const w = "couldn't refresh · updated 14:05";
    expect(paymentRow("stale", pay("paid"), AMOUNTS, "14:05")).toEqual({ label: "Paid", value: "$31", note: `Court $30 + fee $1 · ${w}`, retry: true });
    expect(paymentRow("stale", pay("refund_due"), AMOUNTS, "14:05")).toEqual({ label: "Paid", value: "$31", note: `Refund due · ${w}`, retry: true });
    expect(paymentRow("stale", pay("pending"), AMOUNTS, "14:05")).toEqual({ label: "Payment", value: "Waiting for payment", note: `$31 · not confirmed yet · ${w}`, retry: true });
    expect(paymentRow("stale", pay("failed"), AMOUNTS, "14:05")).toMatchObject({ note: `Payment not confirmed · ${w}`, tone: "danger", retry: true });
    expect(paymentRow("stale", null, AMOUNTS, "14:05")).toEqual({ label: "Payment", value: "No payment on record", note: w, retry: true });
  });
  it("a payment without a total falls back to court + fee", () => {
    expect(paymentRow("ready", pay("paid", null), AMOUNTS).value).toBe("$31");
  });
});

describe("booking page at a club that takes payment in the app", () => {
  const booking = (status = "confirmed") => ({
    id: "b1", club_id: "c1", status, start_at: new Date(Date.now() + 48 * 3600_000).toISOString(), end_at: new Date(Date.now() + 49.5 * 3600_000).toISOString(),
    price_usd: 30, fee_usd: 1,
    clubs: { name: "Demo Padel Club", slug: "demo", timezone: "Asia/Beirut", cancel_cutoff_hours: 6, location_url: null, payment_mode: "simulated", lat: null, lng: null },
    courts: { name: "Padel 1", sport: "padel" },
  });
  /** bookings answers with `b`; payments answers in turn with `payments` (the last one repeats). */
  function server(b: unknown, ...payments: Answer[]) {
    from.mockImplementation((table: string) => {
      const chain: Record<string, unknown> = {};
      chain.select = () => chain; chain.eq = () => chain;
      chain.maybeSingle = async () => table === "bookings" ? ok(b) : payments.length > 1 ? payments.shift()! : payments[0];
      return chain;
    });
  }
  async function show() {
    mockParams.current = { id: "b1" };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}><Booking /></QueryClientProvider></SafeAreaProvider>);
  }
  beforeEach(() => { from.mockReset(); onlineManager.setOnline(true); });
  afterEach(() => onlineManager.setOnline(true));

  it("paid: Paid $31, court + fee", async () => {
    server(booking(), ok({ status: "paid", total_usd: 31 }));
    await show();
    // the first render of this file can take over a second on a cold Jest cache (seen 2 Dec, before any change here)
    expect(await screen.findByText("Court $30 + fee $1", {}, { timeout: 5_000 })).toBeTruthy();
    expect(screen.getByText("Paid")).toBeTruthy();
    expect(screen.getAllByText("$31").length).toBeGreaterThan(0);
  });

  it("pending: waiting for payment, never Paid", async () => {
    server(booking("pending"), ok({ status: "pending", total_usd: 31 }));
    await show();
    expect(await screen.findByText("$31 · not confirmed yet")).toBeTruthy();
    expect(screen.getAllByText("Waiting for payment").length).toBeGreaterThan(0);
    expect(screen.queryByText("Paid")).toBeNull();
  });

  it("expired hold: not booked, not paid, and no 'Inside the cutoff'", async () => {
    server(booking("expired"), ok({ status: "expired", total_usd: 31 }));
    await show();
    expect(await screen.findByText("The time to pay ran out")).toBeTruthy();
    expect(screen.getByText("PAYMENT WINDOW EXPIRED")).toBeTruthy();         // red badge, as a cancelled status
    expect(screen.queryByText(/charged|not paid/i)).toBeNull();
    expect(screen.getByText("NOT BOOKED BECAUSE THE HOLD EXPIRED")).toBeTruthy();   // status badge, in red
    expect(screen.queryByText("Paid")).toBeNull();
    expect(screen.queryByText("Inside the cutoff")).toBeNull();
    expect(screen.queryByText("Cancel booking")).toBeNull();
  });

  it("refund due: paid, refund on its way", async () => {
    server(booking("cancelled"), ok({ status: "refund_due", total_usd: 31 }));
    await show();
    expect(await screen.findByText("Refund due")).toBeTruthy();
    expect(screen.getByText("Paid")).toBeTruthy();
  });

  it("the payment read fails: says it couldn't check (not Paid), and Try again shows the real status", async () => {
    server(booking(), LOST, ok({ status: "paid", total_usd: 31 }));
    await show();
    expect(await screen.findByText("Couldn't check the payment")).toBeTruthy();
    expect(screen.queryByText("Paid")).toBeNull();
    expect(screen.getByText("Demo Padel Club")).toBeTruthy();          // the booking itself still shows
    fireEvent.press(screen.getByTestId("payment-retry"));
    expect(await screen.findByText("Court $30 + fee $1")).toBeTruthy();
    expect(screen.getByText("Paid")).toBeTruthy();
    expect(screen.queryByTestId("payment-retry")).toBeNull();
  });

  // R1 (2 Dec): a payment reload that fails keeps the earlier status but says it may not be current, with Try again.
  it("a reload that fails after a status was read: the older status, marked not current, and Try again reads it anew", async () => {
    server(booking(), ok({ status: "paid", total_usd: 31 }), LOST, ok({ status: "refund_due", total_usd: 31 }));
    mockParams.current = { id: "b1" };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}><Booking /></QueryClientProvider></SafeAreaProvider>);
    expect(await screen.findByText("Court $30 + fee $1")).toBeTruthy();
    expect(screen.queryByTestId("payment-retry")).toBeNull();
    await act(async () => { await qc.refetchQueries({ predicate: (q) => JSON.stringify(q.queryKey).includes("pay") }); });
    // the last answer and its explanation, marked as not current
    expect(await screen.findByText(/^Court \$30 \+ fee \$1 · couldn't refresh · updated (less than a minute ago|\d+ minutes? ago|at \d\d:\d\d( Beirut time)?)$/)).toBeTruthy();
    expect(screen.getByText("Paid")).toBeTruthy();
    fireEvent.press(screen.getByTestId("payment-retry"));
    expect(await screen.findByText("Refund due")).toBeTruthy();
    expect(screen.queryByText(/couldn't refresh/)).toBeNull();
    expect(screen.queryByTestId("payment-retry")).toBeNull();
  });

  it("still loading: Checking…, never Paid, then the real status", async () => {
    let answer!: (a: Answer) => void;
    from.mockImplementation((table: string) => {
      const chain: Record<string, unknown> = {};
      chain.select = () => chain; chain.eq = () => chain;
      chain.maybeSingle = () => table === "bookings" ? Promise.resolve(ok(booking())) : new Promise<Answer>((r) => { answer = r; });
      return chain;
    });
    await show();
    expect(await screen.findByText("Checking…")).toBeTruthy();
    expect(screen.queryByText("Paid")).toBeNull();
    await act(async () => { answer(ok({ status: "pending", total_usd: 31 })); });
    expect(await screen.findByText("$31 · not confirmed yet")).toBeTruthy();
    expect(screen.queryByText("Checking…")).toBeNull();
  });

  it("offline before the payment is read (booking already loaded): says so, never Paid, and reads it on reconnect", async () => {
    server(booking(), ok({ status: "paid", total_usd: 31 }));
    mockParams.current = { id: "b1" };
    const row = booking();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    qc.setQueryData(["booking", "b1", "me"], { ...row, club: row.clubs, court: row.courts });   // opened earlier, online (key: booking, id, account)
    onlineManager.setOnline(false);
    await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}><Booking /></QueryClientProvider></SafeAreaProvider>);
    expect(await screen.findByText("Can't check while offline")).toBeTruthy();
    expect(screen.queryByText("Paid")).toBeNull();
    expect(from).not.toHaveBeenCalledWith("payments");
    await act(async () => { onlineManager.setOnline(true); });
    expect(await screen.findByText("Court $30 + fee $1")).toBeTruthy();
    expect(screen.getByText("Paid")).toBeTruthy();
    expect(screen.queryByText("Can't check while offline")).toBeNull();
  });

  it("no payment record (an in-app club): as the website, the booking is paid at the club; never Paid", async () => {
    // round 7: the booking's own payment record decides, not the club's current mode (website: atDesk = !pay)
    server(booking(), ok(null));
    await show();
    expect(await screen.findByText("$30 at the club")).toBeTruthy();
    expect(screen.getByText("Nothing was charged in the app")).toBeTruthy();
    expect(screen.queryByText("Paid")).toBeNull();
    expect(from).toHaveBeenCalledWith("payments");
  });

  it("pay at the club: the booking's own payment record is still read, and with none it is paid at the club", async () => {
    server({ ...booking(), clubs: { ...booking().clubs, payment_mode: "at_desk" } }, ok(null));
    await show();
    expect(await screen.findByText("$30 at the club")).toBeTruthy();
    expect(screen.getByText("Nothing was charged in the app")).toBeTruthy();
    expect(from).toHaveBeenCalledWith("payments");
  });
});

