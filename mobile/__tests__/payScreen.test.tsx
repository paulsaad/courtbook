/**
 * The booking-fee payment screen (M12.4) with the real PayController and a scripted CourtBook server. The payment page
 * itself (the system browser) and the database rows are stand-ins. What is checked: the screen never says "Court
 * booked" for a held court, the page is opened only from the server's answer, the server is asked after the page
 * closes (whatever happened there), the approved wording is shown, and test mode is labelled.
 */
const mockRows: { booking: Record<string, unknown> | null; payment: Record<string, unknown> | null } = { booking: null, payment: null };
/** Rows of other bookings, by booking id (screen switching). */
const mockOther = new Map<string, { booking: Record<string, unknown>; payment: Record<string, unknown> }>();
const mockParams = { current: { id: "bk-1" } as Record<string, string> };
// P0 (7 Dec): the server's payment state for this player (the check itself: paymentState.test.ts)
const mockUnresolved: { current: unknown } = { current: { kind: "clear" } };
const mockBlockArgs: unknown[][] = [];
jest.mock("../lib/paymentState", () => ({ ...jest.requireActual("../lib/paymentState"), paymentBlock: async (...a: unknown[]) => { mockBlockArgs.push(a); return mockUnresolved.current; } }));
jest.mock("../lib/supabase", () => ({
  supabase: {
    rpc: jest.fn(async () => ({ data: null, error: null })),
    from: jest.fn((table: string) => {
      const chain: Record<string, unknown> = {};
      let id = "";
      chain.select = () => chain;
      chain.eq = (col: string, v: string) => { if (col === "id" || col === "booking_id") id = v; return chain; };
      chain.maybeSingle = async () => {
        const other = mockOther.get(id);
        if (other) return { data: table === "bookings" ? other.booking : other.payment, error: null };
        return { data: table === "bookings" ? mockRows.booking : mockRows.payment, error: null };
      };
      return chain;
    }),
    auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) },
  },
}));
const mockRouter = { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() };
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockRouter.push(...a), replace: (...a: unknown[]) => mockRouter.replace(...a), dismissTo: (...a: unknown[]) => mockRouter.dismissTo(...a) }, Stack: { Screen: () => null }, useLocalSearchParams: () => mockParams.current }));
const mockUser = { id: "me" };
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: mockUser.id } } }) }));
jest.mock("../lib/online", () => ({ useOnline: () => true }));
jest.mock("../lib/authRecovery", () => ({ recoverFromAuthFailure: jest.fn() }));
const mockDiagnose = jest.fn();
jest.mock("../lib/diagnostics", () => ({ diagnose: (d: string) => mockDiagnose(d) }));
const mockOpen = jest.fn(async (_url: string, _back: string) => ({ type: "dismiss" }));
jest.mock("expo-web-browser", () => ({ openAuthSessionAsync: (u: string, b: string) => mockOpen(u, b) }));
jest.mock("expo-linking", () => ({ createURL: (p: string) => `courtbook://${p}` }));
const mockServer: { sent: Array<{ path: string; body: Record<string, string>; token?: string }>; answers: Array<{ status: number; body: unknown } | (() => Promise<{ status: number; body: unknown }>)> } = { sent: [], answers: [] };
jest.mock("../lib/payments", () => {
  const { PayController } = jest.requireActual("../lib/payController");
  const store = new Map<string, string>();
  let n = 0;
  const ctl = new PayController({
    storage: { getItem: async (k: string) => store.get(k) ?? null, setItem: async (k: string, v: string) => { store.set(k, v); }, removeItem: async (k: string) => { store.delete(k); } },
    post: async (path: string, body: Record<string, string>, token: string) => { mockServer.sent.push({ path, body, token }); const a = mockServer.answers.shift(); return typeof a === "function" ? a() : (a ?? null); },
    session: async () => ({ userId: mockUser.id, token: `jwt-${mockUser.id}` }),
    newKey: () => `key-${++n}`,
    isOnline: () => true,
    now: () => 0,
  });
  return { FEE_PAYMENTS_ON: true, payController: () => ctl, mockStore: store };
});

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Pay from "../app/pay/[id]";
import PaymentReturn from "../app/payment-return";
import { FEE_TERMS, TEST_MODE_NOTE } from "../lib/feePayment";
import { feeOnlyCheckout } from "@shared/checkoutTerms";
import { supabase as m1Supabase } from "../lib/supabase";
import { installM1Tables } from "./fixtures/m1Tables";
installM1Tables(m1Supabase as never, () => mockUser.id);

const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 24 } };
const flush = () => act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); });
const inFuture = () => new Date(Date.now() + 8 * 60_000).toISOString();
const status = (state: string, over: Record<string, unknown> = {}) =>
  ({ status: 200, body: { state, bookingStatus: "pending", paymentStatus: "pending", holdExpiresAt: inFuture(), attempt: null, attemptsLeft: 3, refundsDue: 0, ...over } });

function held(provider = "whish", kind = "fee_only") {
  mockRows.booking = { id: "bk-1", status: "pending", start_at: "2026-12-01T16:00:00Z", end_at: "2026-12-01T17:30:00Z", hold_expires_at: inFuture(), price_usd: 25, fee_usd: 1,
    clubs: { name: "Batroun Padel & Tennis Club", slug: "batroun", timezone: "Asia/Beirut", cancel_cutoff_hours: 6, location_url: null, payment_mode: "fee_online" },
    courts: { name: "Court 1", sport: "padel" } };
  mockRows.payment = { id: "pay-1", status: "pending", total_usd: 1, kind, provider };
}

async function open() {
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={q}><Pay /></QueryClientProvider></SafeAreaProvider>);
  await waitFor(() => expect(screen.queryByLabelText("Loading your booking")).toBeNull());
  await flush();
}

beforeEach(() => { mockUser.id = "me"; mockServer.sent = []; mockServer.answers = []; mockOpen.mockClear(); mockRouter.replace.mockClear(); mockParams.current = { id: "bk-1" }; mockOther.clear(); mockUnresolved.current = { kind: "clear" }; mockBlockArgs.length = 0; });

it("a held court: the fee to pay, the court price paid at the club, the approved terms — never 'Court booked'", async () => {
  held();
  mockServer.answers = [status("awaiting_payment")];
  await open();
  expect(screen.getByText("Pay the booking fee to confirm")).toBeTruthy();
  // review of #199 (3 Dec): the shared checkout terms — court at the club, fee now, total, and every condition before Pay
  const t = feeOnlyCheckout({ price: 25, fee: 1, cutoffHours: 6, clubName: "Batroun Padel & Tennis Club" });
  for (const l of [...t.lines, t.total]) { expect(screen.getByText(l.label)).toBeTruthy(); expect(screen.getByText(l.amount)).toBeTruthy(); }
  expect(screen.getByText("Court: pay Batroun Padel & Tennis Club at the club")).toBeTruthy();
  expect(screen.getByText("$26.00")).toBeTruthy();
  const conds = screen.getByTestId("pay-conditions");
  for (const c of t.conditions) expect(within(conds).getByText(c)).toBeTruthy();
  expect(t.conditions).toHaveLength(3);
  expect(screen.queryByText(FEE_TERMS)).toBeNull();               // replaced by the shared wording
  expect(screen.queryByText(/CourtBook/)).toBeNull();
  expect(screen.queryByText(/Court booked/)).toBeNull();
  expect(screen.getByText(/Held for you for \d:\d\d/)).toBeTruthy();
  expect(screen.getByTestId("pay-abandon")).toBeTruthy();
  expect(screen.queryByText(TEST_MODE_NOTE)).toBeNull();          // a real provider: no test-mode note
  expect(mockServer.sent.map((s) => s.path)).toEqual(["/api/native/pay/status"]);   // opening the screen only reads
});

it("Pay: the server's page opens with the app's return link; afterwards the server is asked, and an open page is never 'booked'", async () => {
  held();
  mockServer.answers = [status("awaiting_payment"), { status: 200, body: { redirect: "https://pay.example/s/1" } }, status("payment_open", { attempt: { status: "open", outcome: null, attemptNo: 1 }, attemptsLeft: 2 })];
  await open();
  await act(async () => { fireEvent.press(screen.getByTestId("pay-primary")); });
  await flush();
  expect(mockOpen).toHaveBeenCalledWith("https://pay.example/s/1", "courtbook://payment-return");
  expect(mockServer.sent.map((s) => s.path)).toEqual(["/api/native/pay/status", "/api/native/pay/start", "/api/native/pay/status"]);
  expect(mockServer.sent[1].body).toEqual({ paymentId: "pay-1", requestKey: "key-1" });
  expect(screen.getByText("Payment in progress")).toBeTruthy();
  expect(screen.getByText("Continue payment")).toBeTruthy();
  expect(screen.queryByTestId("pay-abandon")).toBeNull();         // no releasing while money may still be taken
  expect(mockRouter.replace).not.toHaveBeenCalled();
});

it("confirmed by the server → the booking's confirmation screen", async () => {
  held();
  mockServer.answers = [status("confirmed", { bookingStatus: "confirmed", paymentStatus: "paid" })];
  await open();
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
  expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: "/booking/[id]", params: { id: "bk-1", new: "1" } });
});

it("a provider timeout: says not to pay again; the page is not opened and nothing is retried", async () => {
  held();
  mockServer.answers = [status("awaiting_payment"), { status: 502, body: { error: "payment_uncertain", final: false } }, status("checking")];
  await open();
  await act(async () => { fireEvent.press(screen.getByTestId("pay-primary")); });
  await flush();
  expect(mockOpen).not.toHaveBeenCalled();
  expect(screen.getAllByText(/Don't pay again/).length).toBeGreaterThan(0);   // the problem and the checking state both say it
  expect(screen.getByText("Checking your payment")).toBeTruthy();
  expect(mockServer.sent.filter((s) => s.path.endsWith("/start"))).toHaveLength(1);
});

it("a demo club's simulated provider is labelled as test mode", async () => {
  held("simulated");
  mockServer.answers = [status("awaiting_payment")];
  await open();
  expect(screen.getByText(TEST_MODE_NOTE)).toBeTruthy();
});

it("a Model 1 (court and fee online) payment is not handled here: the website", async () => {
  held("simulated", "court_and_fee");
  await open();
  expect(screen.getByText("Payment can't be completed in the app")).toBeTruthy();
  expect(screen.queryByText(/website/)).toBeNull();
  expect(mockServer.sent).toEqual([]);
});

/** The phone as the player left it: pay-1's page was opened (its key stored), then another held booking (pay-2) was
 *  opened. Written by a real PayController into the same secure storage the screens use. */
async function seedFirstPaymentThenAnother() {
  const { mockStore } = jest.requireMock("../lib/payments") as { mockStore: Map<string, string> };
  mockStore.clear();
  const { PayController } = jest.requireActual("../lib/payController");
  let t = 0;
  const answers: unknown[] = [{ status: 200, body: { redirect: "https://pay.example/s/1" } }];
  const earlier = new PayController({
    storage: { getItem: async (k: string) => mockStore.get(k) ?? null, setItem: async (k: string, v: string) => { mockStore.set(k, v); }, removeItem: async (k: string) => { mockStore.delete(k); } },
    post: async () => answers.shift() ?? null, session: async () => ({ userId: "me", token: "jwt-me" }), newKey: () => "k-first", isOnline: () => true, now: () => (t += 1000),
  });
  await earlier.start("me", "bk-1", "pay-1");
  await earlier.remember("me", "bk-2", "pay-2");
  return mockStore;
}
const entriesIn = (store: Map<string, string>) =>
  (JSON.parse([...store.values()][0]) as { entries: { paymentId: string; requestKey: string | null }[] }).entries;
const openPage = (n = 1) => status("payment_open", { attempt: { status: "open", outcome: null, attemptNo: n }, attemptsLeft: 3 - n });

it("review of PR #37 — screen switching: opening another held booking's screen keeps the first one's unresolved key, and reads (never starts) the first one", async () => {
  const store = await seedFirstPaymentThenAnother();
  held();
  mockOther.set("bk-2", { booking: { ...mockRows.booking!, id: "bk-2" }, payment: { id: "pay-2", status: "pending", total_usd: 1, kind: "fee_only", provider: "whish" } });
  mockParams.current = { id: "bk-2" };
  mockServer.answers = [status("awaiting_payment"), openPage()];
  await open();
  await flush();
  expect(mockServer.sent.map((x) => `${x.path}:${x.body.paymentId}`)).toEqual(["/api/native/pay/status:pay-2", "/api/native/pay/status:pay-1"]);
  expect(entriesIn(store).find((e) => e.paymentId === "pay-1")?.requestKey).toBe("k-first");
  expect(entriesIn(store).find((e) => e.paymentId === "pay-2")?.requestKey).toBeNull();
});

it("review of PR #37 — returning from the first payment page after visiting another booking (the app restarted): the unresolved payment is reopened, not the newer one", async () => {
  await seedFirstPaymentThenAnother();
  await render(<PaymentReturn />);
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: "/pay/[id]", params: { id: "bk-1" } }));
});

it("review of PR #37 — reopening the first booking after visiting another: Continue payment repeats its stored key (the same attempt)", async () => {
  const store = await seedFirstPaymentThenAnother();
  held();
  mockServer.answers = [openPage(), status("awaiting_payment"), { status: 200, body: { redirect: "https://pay.example/s/1" } }, openPage()];
  await open();
  await flush();
  await act(async () => { fireEvent.press(screen.getByTestId("pay-primary")); });
  await flush();
  expect(mockServer.sent.filter((x) => x.path.endsWith("/start")).map((x) => x.body)).toEqual([{ paymentId: "pay-1", requestKey: "k-first" }]);
  expect(entriesIn(store).map((e) => e.paymentId).sort()).toEqual(["pay-1", "pay-2"]);
});



describe("P0 payment uncertainty (7 Dec): another payment of this player may still take money", () => {
  it("Pay starts nothing; the player is sent to that payment; this one's key is not even made", async () => {
    const { Alert } = jest.requireActual("react-native") as typeof import("react-native");
    const seen: { title: string; buttons: { text?: string; onPress?: () => void }[] }[] = [];
    const spy = jest.spyOn(Alert, "alert").mockImplementation((title, _m, buttons) => { seen.push({ title: String(title), buttons: (buttons ?? []) as never }); });
    mockUnresolved.current = { kind: "blocked", state: "unresolved", paymentId: "pay-0", bookingId: "bk-0", holdEnded: true };
    held();
    mockServer.answers = [status("awaiting_payment")];
    await open();
    await act(async () => { fireEvent.press(screen.getByTestId("pay-primary")); });
    await flush();
    expect(mockServer.sent.map((x) => x.path)).not.toContain("/api/native/pay/start");   // nothing started
    expect(seen[0].title).toBe("We're still confirming an earlier payment");
    expect(seen[0].buttons.map((b) => b.text)).toEqual(["Not now", "Check that payment"]);
    expect(mockBlockArgs[0][1]).toBe("pay-1");                                     // this payment is not "another" one
    spy.mockRestore();
  });
  it("the check cannot be made (offline read): nothing is started, and the screen says why", async () => {
    mockUnresolved.current = { kind: "unknown" };
    held();
    mockServer.answers = [status("awaiting_payment")];
    await open();
    await act(async () => { fireEvent.press(screen.getByTestId("pay-primary")); });
    await flush();
    expect(mockServer.sent.map((x) => x.path)).not.toContain("/api/native/pay/start");
    expect(screen.getByText(/couldn't check your earlier payments/)).toBeTruthy();
  });
});

// WS2 (8 Dec): the payment screen does not trust how it was reached (deep link, payment-return, Bookings, a restart).
// A booking this account recorded as recovered-but-unverified gets no Pay here unless, read again now, it matches.
describe("WS2: an unverified recovered booking, reached directly", () => {
  const { UnverifiedBookings, __useUnverifiedForTests } = jest.requireActual("../lib/unverifiedBookings");
  const mem = new Map<string, string>();
  let failReads = false;
  const store = new UnverifiedBookings({
    getItem: async (k: string) => { if (failReads) throw new Error("keystore"); return mem.get(k) ?? null; },
    setItem: async (k: string, v: string) => { mem.set(k, v); }, removeItem: async (k: string) => { mem.delete(k); },
  });
  // what the player accepted: the fixture's own booking (club-fixture, no court on the row), at court price and fee
  const accepted = (over: Record<string, unknown> = {}) => ({ clubId: "club-fixture", courtId: null, start: "2026-12-01T16:00:00Z", end: "2026-12-01T17:30:00Z", quote: null, ...over });
  beforeEach(() => { mem.clear(); failReads = false; __useUnverifiedForTests(store); });
  afterAll(() => __useUnverifiedForTests(null));

  it("recorded and still different (another start time): no Pay, the reason said, nothing started; Release and Check stay", async () => {
    held();
    await store.mark("me", "bk-1", accepted({ start: "2026-12-01T15:00:00Z" }));
    mockServer.answers = [status("awaiting_payment")];
    await open();
    expect(screen.queryByTestId("pay-primary")).toBeNull();
    expect(screen.getByText(/isn't the one you chose/)).toBeTruthy();
    expect(screen.getByTestId("pay-abandon")).toBeTruthy();
    expect(screen.getByTestId("pay-check")).toBeTruthy();
    expect(mockServer.sent.every((s) => s.path === "/api/native/pay/status")).toBe(true);   // only reads
    expect(mockBlockArgs).toHaveLength(0);
  });

  it("an open payment page of such a booking is not reopened (Continue becomes Check)", async () => {
    held();
    await store.mark("me", "bk-1", accepted({ clubId: "another-club" }));
    mockServer.answers = [status("payment_open", { attempt: { status: "open", outcome: null, attemptNo: 1 }, attemptsLeft: 2 })];
    await open();
    expect(screen.queryByText("Continue payment")).toBeNull();
    expect(screen.getByTestId("pay-primary").props.accessibilityLabel ?? "").not.toMatch(/Continue/);
    expect(screen.getByText("Check payment")).toBeTruthy();
  });

  it("recorded, but read again it matches (the earlier read had only failed): Pay works and the record is cleared", async () => {
    held();
    await store.mark("me", "bk-1", accepted());
    mockServer.answers = [status("awaiting_payment"), { status: 200, body: { redirect: "https://pay.example/s/1" } }, status("payment_open", { attempt: { status: "open", outcome: null, attemptNo: 1 }, attemptsLeft: 2 })];
    await open();
    await act(async () => { fireEvent.press(screen.getByTestId("pay-primary")); });
    await flush();
    expect(mockServer.sent.map((s) => s.path)).toContain("/api/native/pay/start");
    expect(await store.get("me", "bk-1")).toBeNull();
  });

  it("the record can't be read: no Pay (fail closed), the reason said", async () => {
    held();
    failReads = true;
    mockServer.answers = [status("awaiting_payment")];
    await open();
    await waitFor(() => expect(screen.getByText(/couldn't read its record of your bookings/)).toBeTruthy());
    expect(screen.queryByTestId("pay-primary")).toBeNull();
  });

  it("another account's record does not affect this account", async () => {
    held();
    await store.mark("someone-else", "bk-1", accepted({ start: "2026-12-01T15:00:00Z" }));
    mockServer.answers = [status("awaiting_payment")];
    await open();
    expect(screen.getByTestId("pay-primary")).toBeTruthy();
  });

  it("the fee and its payment disagree (a server inconsistency): no Pay, said plainly", async () => {
    held();
    (mockRows.payment as Record<string, unknown>).total_usd = 2;
    mockServer.answers = [status("awaiting_payment")];
    await open();
    expect(screen.queryByTestId("pay-primary")).toBeNull();
    expect(screen.getByText(/fee doesn't match its payment/)).toBeTruthy();
  });
});

describe("WS1 (8 Dec): the W3 contradiction is defended AND reported, not hidden", () => {
  beforeEach(() => mockDiagnose.mockClear());
  it("awaiting payment with a succeeded attempt: Check (never Pay), and one diagnostic however many reads", async () => {
    held();
    const contradiction = () => status("awaiting_payment", { attempt: { status: "succeeded", outcome: "confirmed", attemptNo: 1 }, attemptsLeft: 2 });
    mockServer.answers = [contradiction(), contradiction(), contradiction()];
    await open();
    expect(screen.getByTestId("pay-primary")).toBeTruthy();
    expect(screen.getByText("Check payment")).toBeTruthy();
    expect(screen.queryByText("Pay booking fee")).toBeNull();
    await act(async () => { fireEvent.press(screen.getByTestId("pay-primary")); });
    await flush();
    expect(mockServer.sent.every((x) => x.path === "/api/native/pay/status")).toBe(true);
    expect(mockDiagnose.mock.calls).toEqual([["payment_status_contradiction"]]);
  });
  it("an ordinary awaiting payment reports nothing", async () => {
    held();
    mockServer.answers = [status("awaiting_payment")];
    await open();
    expect(mockDiagnose).not.toHaveBeenCalled();
  });
});

describe("WS1 (8 Dec): a payment page on a host this build does not authorise", () => {
  it("is never opened; the player is told a payment may have started and to Check, never to pay again", async () => {
    (jest.requireMock("../lib/payments") as { mockStore: Map<string, string> }).mockStore.clear();   // no earlier test's payments remembered
    held();
    mockServer.answers = [status("awaiting_payment"), { status: 200, body: { redirect: "https://pay.example.evil.test/s/1" } }, status("payment_open", { attempt: { status: "open", outcome: null, attemptNo: 1 }, attemptsLeft: 2 })];
    await open();
    await act(async () => { fireEvent.press(screen.getByTestId("pay-primary")); });
    await flush();
    expect(mockOpen).not.toHaveBeenCalled();
    expect(mockServer.sent.map((s) => s.path)).toEqual(["/api/native/pay/status", "/api/native/pay/start", "/api/native/pay/status"]);
    expect(screen.getByText(/isn't one we trust, so it wasn't opened/)).toBeTruthy();
    expect(screen.queryByText("Pay booking fee")).toBeNull();          // the attempt is open: Continue/Check, never a new Pay
  });
});
