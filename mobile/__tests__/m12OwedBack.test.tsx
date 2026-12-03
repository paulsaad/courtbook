/**
 * Review of #199 (3 Dec), app side, after 0114:
 *  - a confirmed booking with an extra or duplicate charge shows the money owed back WITH the booking, never instead
 *    of it; before 0114 (function missing) nothing extra is shown; a failed read says it couldn't check, never nothing;
 *  - the notice kind booking_cancelled_platform has fixed text and opens the player's bookings.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn(), dismissTo: jest.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({ id: "b1" }) }));
jest.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }) }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", userId: "me" }) }));
jest.mock("../lib/cancel", () => ({ useCancellation: () => ({ phase: "idle", problem: null, submit: jest.fn(), check: jest.fn() }) }));
jest.mock("../components/ClubContactAction", () => ({ ClubContactAction: () => null }));
const mockState: { booking: unknown; money: unknown; moneyArg: unknown[] } = { booking: null, money: null, moneyArg: [] };
jest.mock("../lib/bookings", () => ({
  ...jest.requireActual("../lib/bookings"),
  useBooking: () => ({ isPending: false, isError: false, data: mockState.booking, refetch: jest.fn() }),
  usePayment: () => ({ isPending: false, isSuccess: true, isError: false, data: { id: "p1", status: "paid", total_usd: 1, kind: "fee_only", provider: "whish" } }),
  useBookingMoney: (id: string | undefined) => { mockState.moneyArg.push(id); return mockState.money; },
}));

import { render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import Booking from "../app/booking/[id]";
import { EXTRA_CHECK_FAILED, extraPaymentRow, fetchBookingMoney } from "../lib/bookings";
import { kindIcon, noticeTarget, noticeText, PLATFORM_CANCEL_TEXT } from "../lib/activity";

const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
const booking = (status = "confirmed") => ({
  id: "b1", club_id: "c1", status, start_at: inHours(48), end_at: inHours(49.5), price_usd: 25, fee_usd: 1,
  club: { name: "Test Club", slug: "test", timezone: "Asia/Beirut", cancel_cutoff_hours: 6, location_url: null, payment_mode: "fee_online", lat: null, lng: null },
  court: { name: "Court 1", sport: "padel" },
});
const ok = (owed: number, refunded = 0) => ({ isPending: false, isError: false, fetchStatus: "idle", data: { kind: "ok", money: { feeKeptUsd: 1, owedBackUsd: owed, refundedUsd: refunded } } });
async function show(b: unknown, money: unknown) {
  mockState.booking = b; mockState.money = money; mockState.moneyArg = [];
  await render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Booking /></SafeAreaProvider>);
}

describe("booking screen: money owed back on a confirmed booking (0114)", () => {
  it("owed back: the booking stays confirmed and the extra payment being refunded is shown with it", async () => {
    await show(booking(), ok(1));
    expect(screen.getByText("Extra payment — being refunded")).toBeTruthy();
    expect(screen.getByText("$1.00")).toBeTruthy();
    expect(screen.getByText(/Your booking is confirmed\. You were charged more than once/)).toBeTruthy();
    expect(screen.getByText(/Free until/)).toBeTruthy();                    // the booking's own rows are all still there
    expect(screen.queryByText("Cancelled")).toBeNull();
    expect(mockState.moneyArg).toContain("b1");
  });
  it("already refunded: said as refunded", async () => {
    await show(booking(), ok(0, 1));
    expect(screen.getByText("Extra payment — refunded")).toBeTruthy();
  });
  it("nothing owed: no extra row", async () => {
    await show(booking(), ok(0));
    expect(screen.queryByText(/Extra payment/)).toBeNull();
    expect(screen.queryByText(EXTRA_CHECK_FAILED.value)).toBeNull();
  });
  it("before 0114 (function missing): nothing extra is shown", async () => {
    await show(booking(), { isPending: false, isError: false, fetchStatus: "idle", data: { kind: "unavailable" } });
    expect(screen.queryByText(/Extra/)).toBeNull();
  });
  it("read failed: says it couldn't check — never nothing", async () => {
    await show(booking(), { isPending: false, isError: true, fetchStatus: "idle", data: undefined });
    expect(screen.getByText(EXTRA_CHECK_FAILED.label)).toBeTruthy();
    expect(screen.getByText(EXTRA_CHECK_FAILED.value)).toBeTruthy();
  });
  it("offline before an answer: also said as couldn't check", async () => {
    await show(booking(), { isPending: true, isError: false, fetchStatus: "paused", data: undefined });
    expect(screen.getByText(EXTRA_CHECK_FAILED.value)).toBeTruthy();
  });
  it("only a confirmed booking is read", async () => {
    await show(booking("cancelled"), ok(1));
    expect(mockState.moneyArg.every((x) => x === undefined)).toBe(true);
    expect(screen.queryByText(/Extra payment/)).toBeNull();
  });
});

describe("my_booking_money read", () => {
  it("the caller's own booking by id; one row parsed", async () => {
    const rpc = jest.fn(async () => ({ data: [{ fee_kept_usd: "1", owed_back_usd: "2.5", refunded_usd: 0 }], error: null }));
    expect(await fetchBookingMoney("b1", rpc)).toEqual({ kind: "ok", money: { feeKeptUsd: 1, owedBackUsd: 2.5, refundedUsd: 0 } });
    expect(rpc).toHaveBeenCalledWith("my_booking_money", { p_booking: "b1" });
  });
  it("no row (not the caller's booking): nothing owed", async () => {
    expect(await fetchBookingMoney("b1", jest.fn(async () => ({ data: [], error: null })))).toEqual({ kind: "ok", money: null });
  });
  it("function missing → unavailable; any other error is thrown (the screen says it couldn't check)", async () => {
    expect(await fetchBookingMoney("b1", jest.fn(async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function" } })))).toEqual({ kind: "unavailable" });
    await expect(fetchBookingMoney("b1", jest.fn(async () => ({ data: null, error: { code: "500", message: "boom" } })))).rejects.toBeTruthy();
  });
  it("row helper: loading says nothing yet; failed says couldn't check", () => {
    expect(extraPaymentRow("loading", undefined)).toBeNull();
    expect(extraPaymentRow("failed", undefined)).toEqual(EXTRA_CHECK_FAILED);
  });
});

describe("notice booking_cancelled_platform", () => {
  const n = { id: "n1", kind: "booking_cancelled_platform", match_id: null, body: "anything", created_at: "", read_at: null };
  it("fixed text, a close icon, and it opens the player's bookings (notices carry no booking id)", () => {
    expect(noticeText(n)).toBe(PLATFORM_CANCEL_TEXT);
    expect(kindIcon(n.kind)).toBe("close");
    expect(noticeTarget(n)).toEqual({ pathname: "/bookings", params: {}, hint: "Opens your bookings" });
  });
  it("other notices keep their own text and targets", () => {
    expect(noticeText({ kind: "join_accepted", body: "You're in" })).toBe("You're in");
    expect(noticeTarget({ kind: "join_accepted", match_id: "m1" })).toEqual({ pathname: "/game/[id]", params: { id: "m1" }, hint: "Opens the game" });
    expect(noticeTarget({ kind: "join_accepted", match_id: null })).toBeNull();
  });
});
