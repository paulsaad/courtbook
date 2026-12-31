/**
 * Review of #199 (3 Dec), app side, after 0114's per-currency contract:
 *  - money due back and refunded is shown one line per currency, in that currency, never added across currencies;
 *  - shown whatever the booking's status (a cancelled booking can still have money due back), and alongside a
 *    confirmed booking, never instead of it;
 *  - "Refund due" (an obligation) is kept apart from "Refunded" (completed);
 *  - before 0114 (function missing) nothing extra is shown; a failed or offline read says it couldn't check, never
 *    "nothing owed"; an unreadable row is an error, never zero;
 *  - the notice kind booking_cancelled_platform shows one of its two fixed texts and opens the player's bookings.
 */
// 0.9.0 reschedule proposals (draft 0149) have their own tests (rescheduleUI); this file tests the screen around them
jest.mock("../components/RescheduleProposal", () => ({ RescheduleProposal: () => null }));
jest.mock("../components/ProposalsBanner", () => ({ ProposalsBanner: () => null }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn(), dismissTo: jest.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({ id: "b1" }) , useFocusEffect: (cb: () => (() => void) | void) => jest.requireActual("react").useEffect(cb, [cb]) }));
// useQuery: the A+ ticket's club logo read (initials while it has no answer)
jest.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }), useQuery: () => ({ data: undefined, isPending: true }) }));
// the booking screen marks its notices read (useMarkGameRead): not what this test is about
jest.mock("../lib/activity", () => ({ ...jest.requireActual("../lib/activity"), useMarkGameRead: jest.fn(), useScreenNotices: () => ({ data: undefined }) }));
jest.mock("../lib/seenScreen", () => jest.requireActual("./fixtures/seenOff"));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", userId: "me" }) }));
jest.mock("../lib/cancel", () => ({ useCancellation: () => ({ phase: "idle", problem: null, submit: jest.fn(), check: jest.fn() }) }));
jest.mock("../components/ClubContactAction", () => ({ ClubContactAction: () => null }));
const mockState: { booking: unknown; payment: unknown; money: unknown; moneyArg: unknown[] } = { booking: null, payment: null, money: null, moneyArg: [] };
jest.mock("../lib/bookings", () => ({
  ...jest.requireActual("../lib/bookings"),
  useBooking: () => ({ isPending: false, isError: false, data: mockState.booking, refetch: jest.fn() }),
  usePayment: (id: string | undefined) => (id ? { isPending: false, isSuccess: true, isError: false, data: mockState.payment } : { isPending: true, isSuccess: false, isError: false, fetchStatus: "idle", data: undefined }),
  useBookingMoney: (id: string | undefined) => { mockState.moneyArg.push(id); return mockState.money; },
}));

import { render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import Booking from "../app/booking/[id]";
import { REFUND_CHECK_FAILED, fetchBookingMoney, refundRows } from "../lib/bookings";
import { REFUND_DUE_NOTE } from "@shared/checkoutTerms";
import { kindIcon, noticeTarget, noticeText, PLATFORM_CANCEL_TEXT, PLATFORM_CANCEL_TEXTS } from "../lib/activity";

const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
const booking = (status = "confirmed") => ({
  id: "b1", club_id: "c1", status, start_at: inHours(48), end_at: inHours(49.5), price_usd: 25, fee_usd: 1,
  club: { name: "Test Club", slug: "test", timezone: "Asia/Beirut", cancel_cutoff_hours: 6, location_url: null, payment_mode: "fee_online", lat: null, lng: null },
  court: { name: "Court 1", sport: "padel" },
});
const payment = (status = "paid") => ({ id: "p1", status, total_usd: 1, kind: "fee_only", provider: "whish" });
const row = (currency: string, kept: number, owedBack: number, refunded: number) => ({ currency, kept, owedBack, refunded });
const ok = (...rows: ReturnType<typeof row>[]) => ({ isPending: false, isError: false, fetchStatus: "idle", data: { kind: "ok", rows } });
async function show(b: unknown, money: unknown, pay: unknown = payment()) {
  mockState.booking = b; mockState.payment = pay; mockState.money = money; mockState.moneyArg = [];
  await render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Booking /></SafeAreaProvider>);
}

describe("booking screen: refunds due and refunded, per currency (0114)", () => {
  it("confirmed with an extra charge due back: the booking stays confirmed and the refund due is shown with it", async () => {
    await show(booking(), ok(row("USD", 1, 1, 0)));
    expect(screen.getByText("Refund due to you")).toBeTruthy();
    expect(screen.getByText("$1.00")).toBeTruthy();
    expect(screen.getByText(REFUND_DUE_NOTE)).toBeTruthy();
    expect(screen.getByText(/Free until/)).toBeTruthy();                   // the booking's own rows are all still there
    expect(screen.queryByText("Cancelled")).toBeNull();
    expect(mockState.moneyArg).toContain("b1");
  });
  it("two currencies: one line each, in its own currency, never added together", async () => {
    await show(booking(), ok(row("LBP", 0, 90000, 0), row("USD", 1, 1, 0)));
    expect(screen.getAllByText("Refund due to you")).toHaveLength(2);
    expect(screen.getByText("LBP 90,000")).toBeTruthy();
    expect(screen.getByText("$1.00")).toBeTruthy();
    expect(screen.queryByText(/90,001|\$90,001/)).toBeNull();
  });
  it("due kept apart from completed: 'Refund due to you' and 'Refunded to you' are separate lines", async () => {
    await show(booking(), ok(row("USD", 0, 2, 1)));
    expect(screen.getByText("Refund due to you")).toBeTruthy();
    expect(screen.getByText("$2.00")).toBeTruthy();
    expect(screen.getByText("Refunded to you")).toBeTruthy();
    expect(screen.getByText("$1.00")).toBeTruthy();
  });
  it.each(["cancelled", "expired", "no_show"])("%s booking: the refund lines stay visible", async (status) => {
    await show(booking(status), ok(row("USD", 0, 1, 0)), payment("refund_due"));
    expect(screen.getByText("Refund due to you")).toBeTruthy();
    expect(mockState.moneyArg).toContain("b1");
  });
  it("nothing due or refunded: no refund line", async () => {
    await show(booking(), ok(row("USD", 1, 0, 0)));
    expect(screen.queryByText(/Refund/)).toBeNull();
  });
  it("no rows (nothing on record): no refund line", async () => {
    await show(booking(), ok());
    expect(screen.queryByText(/Refund/)).toBeNull();
  });
  it("before 0114 (function missing): nothing extra is shown", async () => {
    await show(booking(), { isPending: false, isError: false, fetchStatus: "idle", data: { kind: "unavailable" } });
    expect(screen.queryByText(/Refund/)).toBeNull();
  });
  it("read failed: says it couldn't check — never nothing, never zero", async () => {
    await show(booking("cancelled"), { isPending: false, isError: true, fetchStatus: "idle", data: undefined }, payment("refund_due"));
    expect(screen.getByText(REFUND_CHECK_FAILED.label)).toBeTruthy();
    expect(screen.getByText(REFUND_CHECK_FAILED.value)).toBeTruthy();
  });
  it("offline before an answer: also said as couldn't check", async () => {
    await show(booking(), { isPending: true, isError: false, fetchStatus: "paused", data: undefined });
    expect(screen.getByText(REFUND_CHECK_FAILED.value)).toBeTruthy();
  });
  it("a booking with no payment record (pay at the desk, $0 fee): nothing read, nothing shown", async () => {
    await show(booking(), ok(row("USD", 0, 1, 0)), null);
    expect(mockState.moneyArg.every((x) => x === undefined)).toBe(true);
    expect(screen.queryByText(/Refund due to you/)).toBeNull();
  });
});

describe("my_booking_money read (per currency)", () => {
  it("the literal call for the caller's own booking; every row kept, with its currency", async () => {
    const rpc = jest.fn(async () => ({ data: [{ currency: "LBP", kept: "0", owed_back: "90000", refunded: 0 }, { currency: "USD", kept: 1, owed_back: "1.5", refunded: "0" }], error: null }));
    expect(await fetchBookingMoney("b1", rpc)).toEqual({ kind: "ok", rows: [row("LBP", 0, 90000, 0), row("USD", 1, 1.5, 0)] });
    expect(rpc).toHaveBeenCalledWith({ p_booking: "b1" });
  });
  it("no rows: nothing on record", async () => {
    expect(await fetchBookingMoney("b1", jest.fn(async () => ({ data: [], error: null })))).toEqual({ kind: "ok", rows: [] });
  });
  it("a row without its currency, or with an unreadable amount, is an error — never shown as zero or as USD", async () => {
    await expect(fetchBookingMoney("b1", jest.fn(async () => ({ data: [{ kept: 0, owed_back: 1, refunded: 0 }], error: null })))).rejects.toBeTruthy();
    await expect(fetchBookingMoney("b1", jest.fn(async () => ({ data: [{ currency: "USD", kept: 0, owed_back: "x", refunded: 0 }], error: null })))).rejects.toBeTruthy();
  });
  it("function missing → unavailable; any other error is thrown (the screen says it couldn't check)", async () => {
    expect(await fetchBookingMoney("b1", jest.fn(async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function" } })))).toEqual({ kind: "unavailable" });
    await expect(fetchBookingMoney("b1", jest.fn(async () => ({ data: null, error: { code: "500", message: "boom" } })))).rejects.toBeTruthy();
  });
  it("row helper: loading says nothing yet; failed says couldn't check", () => {
    expect(refundRows("loading", undefined)).toEqual([]);
    expect(refundRows("failed", undefined)).toEqual([REFUND_CHECK_FAILED]);
  });
});

describe("notice booking_cancelled_platform", () => {
  const n = (body: string) => ({ id: "n1", kind: "booking_cancelled_platform", match_id: null, body, created_at: "", read_at: null });
  it("shows the server's fixed sentence (either of the two), a close icon, and opens the player's bookings", () => {
    for (const t of PLATFORM_CANCEL_TEXTS) expect(noticeText(n(t))).toBe(t);
    expect(PLATFORM_CANCEL_TEXTS.every((t) => /due back/.test(t) && !/will be refunded|refunded\./.test(t))).toBe(true);
    expect(kindIcon("booking_cancelled_platform")).toBe("close");
    expect(noticeTarget(n(PLATFORM_CANCEL_TEXT))).toEqual({ pathname: "/bookings", params: {}, hint: "Opens your bookings" });
  });
  it("any other body under this kind: the sentence true in both cases", () => {
    expect(noticeText(n("Your refund has been completed"))).toBe(PLATFORM_CANCEL_TEXT);
  });
  it("other notices keep their own text and targets", () => {
    expect(noticeText({ kind: "join_accepted", body: "You're in" })).toBe("You're in");
    expect(noticeTarget({ kind: "join_accepted", match_id: "m1" })).toEqual({ pathname: "/game/[id]", params: { id: "m1" }, hint: "Opens the game" });
    expect(noticeTarget({ kind: "join_accepted", match_id: null })).toBeNull();
  });
});

describe("round 7: the booking's own payment record decides, not the club's current payment mode", () => {
  it("paid online, then the club moved to the desk, with a refund still due: the fee and the refund stay visible", async () => {
    const atDeskNow = { ...booking(), club: { ...booking().club, payment_mode: "at_desk" } };
    await show(atDeskNow, ok(row("USD", 0, 1, 0)), payment("paid"));
    expect(mockState.moneyArg).toContain("b1");                              // the refund read is made
    expect(screen.getByText("Refund due to you")).toBeTruthy();
    expect(screen.getByText("$1.00 paid")).toBeTruthy();                    // the fee line from the record
    expect(screen.queryByText("Nothing was charged in the app")).toBeNull(); // never the desk wording for a paid booking
    expect(screen.queryByText(/Nothing was paid through/)).toBeNull();
  });
  it("the same, cancelled after the change: the refund due is still shown", async () => {
    const atDeskNow = { ...booking("cancelled"), club: { ...booking().club, payment_mode: "at_desk" } };
    await show(atDeskNow, ok(row("USD", 0, 1, 0)), payment("refund_due"));
    expect(screen.getByText("Refund due to you")).toBeTruthy();
    expect(screen.queryByText(/Nothing was paid through/)).toBeNull();
  });
});
