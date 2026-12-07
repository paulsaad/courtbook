/** Payment-account binding on the pay screen (review 3 Dec): its own file, so no earlier test's controller state is shared. */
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
// P0 (7 Dec): no other payment of this player is unresolved (the check itself: unresolvedPayment.test.tsx)
jest.mock("../lib/unresolvedPayment", () => ({ ...jest.requireActual("../lib/unresolvedPayment"), unresolvedPayment: async () => ({ kind: "none" }) }));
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
const mockOpen = jest.fn(async (_url: string, _back: string) => ({ type: "dismiss" }));
jest.mock("expo-web-browser", () => ({ openAuthSessionAsync: (u: string, b: string) => mockOpen(u, b) }));
jest.mock("expo-linking", () => ({ createURL: (p: string) => `courtbook://${p}` }));
const mockReleases: Array<{ bookingId: string; token: string }> = [];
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
  const { releaseHoldFor } = jest.requireActual("../lib/payments");
  const releaseDeps = {
    session: async () => ({ userId: mockUser.id, token: `jwt-${mockUser.id}` }),
    release: async (bookingId: string, token: string) => { mockReleases.push({ bookingId, token }); return { data: { released: true }, error: null }; },
  };
  return { FEE_PAYMENTS_ON: true, payController: () => ctl, mockStore: store,
    releaseHoldFor: (who: string, id: string) => releaseHoldFor(who, id, releaseDeps) };
});

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Alert, type AlertButton } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Pay from "../app/pay/[id]";
import PaymentReturn from "../app/payment-return";
import { FEE_TERMS, TEST_MODE_NOTE } from "../lib/feePayment";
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

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const tree = () => <SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={client}><Pay /></QueryClientProvider></SafeAreaProvider>;
async function open() {
  await render(tree());
  await waitFor(() => expect(screen.queryByLabelText("Loading your booking")).toBeNull());
  await flush();
}

beforeEach(() => { mockUser.id = "me"; mockServer.sent = []; mockServer.answers = []; mockOpen.mockClear(); mockRouter.replace.mockClear(); mockParams.current = { id: "bk-1" }; mockOther.clear(); });

it("payment-account binding: a start that answers after another account signed in opens no page and changes nothing", async () => {
  held();
  let answer: (v: { status: number; body: unknown }) => void = () => {};
  mockServer.answers = [status("awaiting_payment"), () => new Promise((r) => { answer = r; })];
  await open();
  const sentBefore = mockServer.sent.length;
  await act(async () => { fireEvent.press(screen.getByTestId("pay-primary")); });
  await flush();
  expect(mockServer.sent[sentBefore]?.token).toBe("jwt-me");      // sent as the account that tapped
  mockUser.id = "someone-else";                                   // the session changes while the start is out …
  await act(async () => { screen.rerender(tree()); });          // … and the app re-renders with it, as useSession does
  await act(async () => { answer({ status: 200, body: { redirect: "https://pay.example/s/1" } }); });
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });   // every await of the start has run
  await flush();
  expect(mockOpen).not.toHaveBeenCalled();
});

describe("Release confirmation bound to the account that opened it (review 3 Dec, round 5)", () => {
  async function openConfirmation() {
    held();
    mockServer.answers = [status("awaiting_payment")];
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await open();
    await act(async () => { fireEvent.press(screen.getByTestId("pay-abandon")); });
    const buttons = (alert.mock.calls.at(-1)?.[2] ?? []) as AlertButton[];
    alert.mockRestore();
    const release = buttons.find((x) => x.text === "Release");
    expect(release).toBeTruthy();
    return release!;
  }
  beforeEach(() => { mockReleases.length = 0; mockRouter.dismissTo.mockClear(); mockRouter.replace.mockClear(); });

  it("same account: released with that account's token, then back to Courts", async () => {
    const release = await openConfirmation();
    await act(async () => { await release.onPress?.(); });
    await flush();
    expect(mockReleases).toEqual([{ bookingId: "bk-1", token: "jwt-me" }]);
    expect(mockRouter.dismissTo).toHaveBeenCalledWith("/courts");
  });

  it("another account signed in while the confirmation was open: pressing Release does nothing", async () => {
    const release = await openConfirmation();
    mockUser.id = "someone-else";
    await act(async () => { screen.rerender(tree()); });
    await act(async () => { await release.onPress?.(); });
    await flush();
    expect(mockReleases).toEqual([]);                               // nothing sent, as either account
    expect(mockRouter.dismissTo).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it("the session changes between the screen's check and the send: nothing is sent", async () => {
    const release = await openConfirmation();
    // the screen still renders as "me", but the stored session is already another account's
    mockUser.id = "someone-else";
    await act(async () => { await release.onPress?.(); });
    await flush();
    expect(mockReleases).toEqual([]);
    expect(mockRouter.dismissTo).not.toHaveBeenCalled();
  });
});
