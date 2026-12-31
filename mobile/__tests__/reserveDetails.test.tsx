/**
 * Booking continuation (Paul, 26 Nov): before the first court booking the club screen asks for what is missing (name,
 * contact phone) and then reserves the very selection the player chose. A complete profile reserves straight away.
 * A profile that cannot be read never lets the booking through silently, and never sends the player to a blank form.
 * Also: a new selection starts at 1 h where the club allows it.
 * The reservation itself (useReservation) is mocked: its safety is tested in reservation.test.tsx and the database suites.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

const mockSubmit = jest.fn(async (_sel: { courtId: string; start: string }) => ({ kind: "confirmed" }));
const mockPush = jest.fn();
const mockProfile = {
  data: { name: "Rana", phone: "+96170123456", sports: [] as string[] } as { name: string | null; phone: string | null; sports: string[] } | undefined,
  refetch: jest.fn(async () => ({ data: undefined as unknown })),
};
const day = (h: number, m = 0) => new Date(Date.UTC(2030, 0, 15, h, m)).toISOString();
let mockParams: Record<string, string> = { id: "c1", name: "Test Club", at: day(8) };

jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
jest.mock("expo-router", () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), replace: jest.fn(), back: jest.fn() },
  Stack: { Screen: () => null },
  // the real hook runs its callback on focus and again when the callback changes while focused
  useFocusEffect: (cb: () => void) => { const React = jest.requireActual("react"); React.useEffect(cb, [cb]); },
  useLocalSearchParams: () => mockParams,
}));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}), notificationAsync: jest.fn(async () => {}), NotificationFeedbackType: { Success: "success" } }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }) }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("../lib/online", () => ({ useOnline: () => true }));
jest.mock("../lib/myProfile", () => ({ ...jest.requireActual("../lib/myProfile"), useMyProfile: () => mockProfile }));
jest.mock("../lib/clubInfo", () => ({ useClubInfo: () => ({ data: undefined, isRefetching: false, refetch: jest.fn() }) }));
jest.mock("../lib/reservation", () => ({
  useReservation: (o: unknown) => { mockResOpts.current = o as never; return { priceChange: mockPriceChange.current, clearPriceChange: mockClearPrice, locked: false, pending: null, phase: "idle", problem: null, blockedBy: null, clearProblem: jest.fn(), submit: mockSubmit, check: jest.fn() }; },
}));
const mockPriceChange: { current: unknown } = { current: null };
// P0 (0130): the authoritative quote read at the tap (lib/quote.ts fetchQuote) and the server's payment state
type MQ = import("../lib/quote").Quote;
const mockQ = (o: Partial<MQ> = {}): MQ => ({ v: 1, court_id: "k1", start_at: day(8), end_at: day(8), payment_mode: "at_desk", currency: "USD",
  court_price: 20, platform_fee: 0, online_amount: 0, at_club_amount: 20, total: 20, ...o });
const mockQuoteRead: { current: () => unknown } = { current: () => ({ kind: "ok", quote: mockQ() }) };
jest.mock("../lib/quote", () => ({ ...jest.requireActual("../lib/quote"), fetchQuote: async () => mockQuoteRead.current() }));
jest.mock("../lib/paymentState", () => ({ ...jest.requireActual("../lib/paymentState"), paymentBlock: async () => ({ kind: "clear" }) }));
const mockClearPrice = jest.fn();
const mockResOpts: { current: { onReserved: (id: string, status: string) => void } | null } = { current: null };
jest.mock("../components/game/ClubGames", () => ({ ClubGames: () => null }));
const mockRules = { slot: 30, min: 30, max: 180, free: 240 };
jest.mock("../lib/queries", () => {
  const actual = jest.requireActual("../lib/queries");
  return {
    ...actual,
    useDaySlots: () => ({
      isPending: false, isError: false, isSuccess: true, isFetching: false, isRefetching: false, dataUpdatedAt: Date.now(), refetch: jest.fn(),
      data: [8, 9, 10].map((h) => ({
        club_id: "c1", club_name: "Test Club", slug: "test", town: null, district: null, price_from: 20, sports: ["padel"],
        slot_minutes: mockRules.slot, min_minutes: mockRules.min, max_minutes: mockRules.max, service_fee_usd: 0, hold_minutes: 10,
        cancel_cutoff_hours: 6, timezone: "Asia/Beirut", court_id: "k1", court_name: "Court 1", court_sport: "padel",
        start_at: day(h), free_minutes: h === 8 ? mockRules.free : 240, is_demo: false,
      })),
    }),
    // the club page reads one club's slots (useClubDaySlots, 7 Dec); same answer
    useClubDaySlots: () => ({
      isPending: false, isError: false, isSuccess: true, isFetching: false, isRefetching: false, dataUpdatedAt: Date.now(), refetch: jest.fn(),
      data: [8, 9, 10].map((h) => ({
        club_id: "c1", club_name: "Test Club", slug: "test", town: null, district: null, price_from: 20, sports: ["padel"],
        slot_minutes: mockRules.slot, min_minutes: mockRules.min, max_minutes: mockRules.max, service_fee_usd: 0, hold_minutes: 10,
        cancel_cutoff_hours: 6, timezone: "Asia/Beirut", court_id: "k1", court_name: "Court 1", court_sport: "padel",
        start_at: day(h), free_minutes: h === 8 ? mockRules.free : 240, is_demo: false,
      })),
    }),
    useClubMode: () => ({ data: "at_desk", isPending: false, isSuccess: true }),
    // M12.4: the club screen reads the payment mode through useClubPayment, and any held court
    useClubPayment: () => ({ data: { mode: "at_desk", fee: 0, holdMinutes: 10 }, isPending: false, isSuccess: true }),
    useActiveHold: () => ({ data: null, isPending: false, isSuccess: true }),
    useTilePrices: () => ({ data: undefined }),
    useQuote: () => ({ isSuccess: true, isError: false, data: 20 }),
  };
});

import Club, { arrivalMinutes, defaultMinutes } from "../app/club/[id]";

const show = () => render(
  <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Club /></SafeAreaProvider>,
);

beforeEach(() => {
  mockSubmit.mockClear(); mockPush.mockClear(); mockProfile.refetch.mockReset();
  mockQuoteRead.current = () => ({ kind: "ok", quote: mockQ() });
  mockProfile.data = { name: "Rana", phone: "+96170123456", sports: [] };
  mockParams = { id: "c1", name: "Test Club", at: day(8) };
  Object.assign(mockRules, { slot: 30, min: 30, max: 180, free: 240 });
});

describe("Reserve and the player's details", () => {
  it("complete profile: reserves straight away, never asks", async () => {
    await show();
    await fireEvent.press(screen.getByTestId("reserve-button"));
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockSubmit.mock.calls[0][0]).toMatchObject({ courtId: "k1", start: day(8) });
  });

  it("phone missing: opens 'Before you book' and does not reserve yet", async () => {
    mockProfile.data = { name: "Rana", phone: null, sports: [] };
    await show();
    await fireEvent.press(screen.getByTestId("reserve-button"));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith({ pathname: "/my-details", params: { for: "booking" } }));
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("back with the details saved: the same selection is reserved, once", async () => {
    mockProfile.data = { name: null, phone: null, sports: [] };
    const r = await show();
    await fireEvent.press(screen.getByTestId("reserve-button"));
    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    // the details screen saved and went back: the profile is complete now
    mockProfile.data = { name: "Rana", phone: "+96170123456", sports: [] };
    await r.rerender(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Club /></SafeAreaProvider>);
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
    expect(mockSubmit.mock.calls[0][0]).toMatchObject({ courtId: "k1", start: day(8) });
    await r.rerender(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Club /></SafeAreaProvider>);
    expect(mockSubmit).toHaveBeenCalledTimes(1);
  });

  it("back without saving: nothing is reserved", async () => {
    mockProfile.data = { name: "Rana", phone: null, sports: [] };
    const r = await show();
    await fireEvent.press(screen.getByTestId("reserve-button"));
    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    mockProfile.data = { name: "Rana", phone: null, sports: [] };
    await r.rerender(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Club /></SafeAreaProvider>);
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("details cannot be read (offline): says so on the panel; no booking, no blank form", async () => {
    mockProfile.data = undefined;
    mockProfile.refetch.mockResolvedValue({ data: undefined });
    await show();
    await fireEvent.press(screen.getByTestId("reserve-button"));
    expect(await screen.findByText("Couldn't check your details. Check your connection and try again.")).toBeTruthy();
    expect(mockSubmit).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("details not loaded yet but readable: read once, then reserve", async () => {
    mockProfile.data = undefined;
    mockProfile.refetch.mockResolvedValue({ data: { name: "Rana", phone: "+46701234567", sports: [] } });
    await show();
    await fireEvent.press(screen.getByTestId("reserve-button"));
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
  });
});

describe("the selection is frozen while the details are read (review of #70)", () => {
  function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; }

  it("the player picks another time while the details load: nothing is booked", async () => {
    mockProfile.data = undefined;
    const d = deferred<{ data: unknown }>();
    mockProfile.refetch.mockReturnValue(d.promise);
    await show();
    await fireEvent.press(screen.getByTestId("reserve-button"));       // 10:00 (Beirut) selected, details loading
    await fireEvent.press(screen.getByText("12:00"));                   // the player changes the time meanwhile
    await act(async () => { d.resolve({ data: { name: "Rana", phone: "+96170123456", sports: [] } }); });
    await waitFor(() => expect(mockProfile.refetch).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(mockSubmit).not.toHaveBeenCalled();                          // neither 10:00 nor 12:00 is booked by the old tap
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("a second tap while the details load does not start a second check", async () => {
    mockProfile.data = undefined;
    const d = deferred<{ data: unknown }>();
    mockProfile.refetch.mockReturnValue(d.promise);
    await show();
    await fireEvent.press(screen.getByTestId("reserve-button"));
    await fireEvent.press(screen.getByTestId("reserve-button"));
    await act(async () => { d.resolve({ data: { name: "Rana", phone: "+96170123456", sports: [] } }); });
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
    expect(mockProfile.refetch).toHaveBeenCalledTimes(1);
    expect(mockSubmit.mock.calls[0][0]).toMatchObject({ courtId: "k1", start: day(8) });
  });

  it("unchanged selection: the one tapped is booked", async () => {
    mockProfile.data = undefined;
    const d = deferred<{ data: unknown }>();
    mockProfile.refetch.mockReturnValue(d.promise);
    await show();
    await fireEvent.press(screen.getByTestId("reserve-button"));
    await act(async () => { d.resolve({ data: { name: "Rana", phone: "+96170123456", sports: [] } }); });
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
    expect(mockSubmit.mock.calls[0][0]).toMatchObject({ start: day(8), minutes: 60 });
  });
});

describe("arriving from a time on the Courts list (review of #70)", () => {
  it("1 h free at that start: opens on 1 h (the club's minimum is 30 min)", async () => {
    await show();                                                       // p.at = 10:00 Beirut, free 4 h
    expect(screen.getByText(/10:00.*11:00/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId("reserve-button"));
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
    expect(mockSubmit.mock.calls[0][0]).toMatchObject({ start: day(8), minutes: 60 });
  });
  it("only 30 min free at that start: keeps the time and opens on 30 min", async () => {
    mockRules.free = 30;
    await show();
    expect(screen.getByText(/10:00.*10:30/)).toBeTruthy();
    expect(screen.queryByText(/is no longer free/)).toBeNull();
    await fireEvent.press(screen.getByTestId("reserve-button"));
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
    expect(mockSubmit.mock.calls[0][0]).toMatchObject({ start: day(8), minutes: 30 });
  });
  it("the rule", () => {
    const at = day(8);
    expect(arrivalMinutes([30, 60, 90], [{ start: at, freeCourts: [{}] }], at)).toBe(60);
    expect(arrivalMinutes([30, 60, 90], [{ start: at, freeCourts: [] }], at)).toBe(30);
    expect(arrivalMinutes([30, 60, 90], [{ start: day(9), freeCourts: [{}] }], at)).toBe(30);
    expect(arrivalMinutes([90, 120], [{ start: at, freeCourts: [{}] }], at)).toBe(90);
  });
});

describe("default length: 1 h wherever the club's rules allow it (Paul, 26 Nov)", () => {
  it("the rule", () => {
    expect(defaultMinutes([30, 60, 90, 120])).toBe(60);
    expect(defaultMinutes([60, 90])).toBe(60);
    expect(defaultMinutes([90, 120])).toBe(90);   // club minimum above 1 h: its shortest
    expect(defaultMinutes([])).toBeNull();
  });
  it("the club screen opens on 1 h (it used to open on 1 h 30)", async () => {
    mockParams = { id: "c1", name: "Test Club" };
    await show();
    // the length chips are radio-like chips; the selected one is the 1 h chip
    type Node = { props: { accessibilityState?: { selected?: boolean } }; parent: Node | null };
    let node: Node | null = screen.getByText("1 h") as unknown as Node;
    while (node && node.props.accessibilityState?.selected === undefined) node = node.parent;
    expect(node?.props.accessibilityState?.selected).toBe(true);
  });
});

describe("after Reserve: the confirmation is told the price the player saw (§1, 7 Dec)", () => {
  it("a confirmed booking: /booking/[id] with new=1 and seen = the price shown at the tap", async () => {
    await show();
    await fireEvent.press(screen.getByTestId("reserve-button"));
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
    expect(mockSubmit.mock.calls[0][0]).toMatchObject({ price: 20 });
    const { router } = jest.requireMock("expo-router") as { router: { replace: jest.Mock } };
    router.replace.mockClear();
    await act(async () => { mockResOpts.current!.onReserved("bk-1", "confirmed"); });
    expect(router.replace).toHaveBeenCalledWith({ pathname: "/booking/[id]", params: { id: "bk-1", new: "1", seen: "20" } });
  });
});


describe("P0 price acceptance (0130): the quote read at the tap, the database's refusal, the full breakdown", () => {
  const { Alert } = jest.requireActual("react-native") as typeof import("react-native");
  let seen: { title: string; message?: string; buttons: { text?: string; onPress?: () => void }[] }[] = [];
  let spy: jest.SpyInstance;
  beforeEach(() => { seen = []; spy = jest.spyOn(Alert, "alert").mockImplementation((title, message, buttons) => { seen.push({ title: String(title), message: message ?? undefined, buttons: (buttons ?? []) as never }); }); });
  afterEach(() => { spy.mockRestore(); mockPriceChange.current = null; });

  it("the quote says what was shown: it is sent unchanged with the selection", async () => {
    await show();
    await fireEvent.press(screen.getByTestId("reserve-button"));
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
    expect(mockSubmit.mock.calls[0][0]).toMatchObject({ courtId: "k1", price: 20, quote: mockQ() });
    expect(seen).toEqual([]);
  });

  it("the price moved since it was shown: nothing is sent; the full breakdown; Accept sends exactly the new quote", async () => {
    const now = mockQ({ court_price: 35, at_club_amount: 35, total: 35 });
    mockQuoteRead.current = () => ({ kind: "ok", quote: now });
    await show();
    await fireEvent.press(screen.getByTestId("reserve-button"));
    await waitFor(() => expect(seen).toHaveLength(1));
    expect(mockSubmit).not.toHaveBeenCalled();
    expect(seen[0].title).toBe("The price has changed");
    expect(seen[0].message).toContain("(it was $20.00)");
    expect(seen[0].message).toContain("Court: $35.00, paid at the club");
    expect(seen[0].message).toContain("Nothing has been booked yet.");
    await act(async () => { seen[0].buttons.find((b) => b.text === "Not now")!.onPress?.(); });
    expect(mockSubmit).not.toHaveBeenCalled();
    await act(async () => { seen[0].buttons.find((b) => b.text === "Accept $35.00 and reserve")!.onPress!(); });
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
    expect(mockSubmit.mock.calls[0][0]).toMatchObject({ price: 35, quote: now });
  });

  it("it moves again while the player accepts: asked again with the newest quote; nothing sent", async () => {
    let n = 0;
    const q1 = mockQ({ court_price: 35, at_club_amount: 35, total: 35 }), q2 = mockQ({ court_price: 38, at_club_amount: 38, total: 38 });
    mockQuoteRead.current = () => ({ kind: "ok", quote: n++ === 0 ? q1 : q2 });
    await show();
    await fireEvent.press(screen.getByTestId("reserve-button"));
    await waitFor(() => expect(seen).toHaveLength(1));
    await act(async () => { seen[0].buttons.find((b) => b.text === "Accept $35.00 and reserve")!.onPress!(); });
    await waitFor(() => expect(seen).toHaveLength(2));
    expect(seen[1].message).toContain("The court now costs $38.00 for 60 min (it was $35.00).");
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("a server without booking_quote, or no answer: nothing is sent, the screen says why", async () => {
    mockQuoteRead.current = () => ({ kind: "unavailable" });
    await show();
    await fireEvent.press(screen.getByTestId("reserve-button"));
    expect(await screen.findByText(/Booking is being updated/)).toBeTruthy();
    mockQuoteRead.current = () => ({ kind: "failed", failure: { kind: "unknown", message: "x" } });
    await fireEvent.press(screen.getByTestId("reserve-button"));
    expect(await screen.findByText(/Couldn't get the price just now/)).toBeTruthy();
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("the database refused (price_changed): asked once with its quote; Accept re-reads and sends that quote", async () => {
    const chosen = { key: "k1|x|60", mode: "at_desk", clubId: "c1", clubName: "Test Club", timezone: "Asia/Beirut", courtId: "k1", courtName: "Court 1", date: "2030-01-15", start: day(8), minutes: 60, price: 20, fee: 0, quote: mockQ() };
    const now = mockQ({ court_price: 40, at_club_amount: 40, total: 40 });
    mockPriceChange.current = { sel: chosen, now };
    const r = await show();
    await waitFor(() => expect(seen).toHaveLength(1));
    expect(seen[0].message).toContain("The court now costs $40.00 for 60 min (it was $20.00).");
    await r.rerender(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Club /></SafeAreaProvider>);
    expect(seen).toHaveLength(1);                                         // asked once per new quote, not on every render
    expect(mockClearPrice).toHaveBeenCalled();
    mockQuoteRead.current = () => ({ kind: "ok", quote: now });
    await act(async () => { seen[0].buttons.find((b) => b.text === "Accept $40.00 and reserve")!.onPress!(); });
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
    expect(mockSubmit.mock.calls[0][0]).toMatchObject({ key: "k1|x|60", price: 40, quote: now });
  });
});
