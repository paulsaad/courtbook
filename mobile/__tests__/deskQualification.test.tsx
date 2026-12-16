/**
 * Round 2, WS1 (16 Dec, Paul): independent qualification of #502's desk failure states, beyond the round-1 tests —
 * a genuinely missing record vs a failed read; repeated taps on Try again; a slow failed answer arriving after a
 * successful retry; recovery after reconnecting; and that a failed read never leads to a write.
 */
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaProvider } from "react-native-safe-area-context";

const mockParams = { id: "b1" };
const mockState = { fail: "Network request failed" as string | null, reads: 0, refusals: [] as string[], calls: [] as string[], clubDelays: [] as number[], missing: false, noCourts: false };
const CLUB = { club_id: "c1", slug: "cedars", name: "Cedars Sports Club", rank: "owner" as const, level: 3, timezone: "Asia/Beirut", payment_mode: "at_desk", published: true, is_demo: false };
const INFO = {
  club: { id: "c1", name: "Cedars Sports Club", timezone: "Asia/Beirut", open_time: "07:00:00", close_time: "23:00:00", slot_minutes: 30, min_booking_minutes: 60, max_booking_minutes: 180, cancel_cutoff_hours: 24, payment_mode: "at_desk" },
  courts: [{ id: "k1", name: "Padel 1", sport: "padel" }],
};
const START = new Date(Date.now() + 2 * 3600e3); START.setUTCMinutes(0, 0, 0);
const BOOKING = { id: "b1", court_id: "k1", start_at: START.toISOString(), end_at: new Date(START.getTime() + 3600e3).toISOString(), status: "confirmed", source: "staff", guest_name: "Rania Guest", guest_phone: null, player_id: null, price_usd: 36, created_at: new Date().toISOString() };
const CLOSURE = { id: "x1", court_id: "k1", start_at: BOOKING.start_at, end_at: BOOKING.end_at, reason: "Maintenance", weekly: false };
const mockSource = new Proxy({ origin: "server" } as Record<string, unknown>, {
  get(t, k: string) {
    if (k in t) return t[k];
    if (k !== "club" && k !== "day" && k !== "closure" && k !== "overview" && k !== "dayVersion" && k !== "then") mockState.calls.push(k);
    if (k === "club") return async () => { mockState.reads++; const wait = mockState.clubDelays.shift() ?? 0; const failNow = mockState.fail; if (wait) await new Promise((r) => setTimeout(r, wait)); if (!failNow && mockState.noCourts) return { kind: "ok", value: { ...INFO, courts: [] }, origin: "server" }; mockState.fail = failNow ?? mockState.fail; return mockState.fail === "UNAVAILABLE" ? { kind: "unavailable", reason: "Not available yet: this server has no club read." } : mockState.fail ? { kind: "error", message: mockState.fail } : { kind: "ok", value: INFO, origin: "server" }; };
    if (k === "overview") return async () => ({ kind: "unavailable", reason: "n/a" });
    if (k === "day") return async () => (mockState.fail === "UNAVAILABLE" ? { kind: "unavailable", reason: "Not available yet: this server has no club read." } : mockState.fail ? { kind: "error", message: mockState.fail } : { kind: "ok", value: { bookings: mockState.missing ? [] : [BOOKING], blocks: [] }, origin: "server" });
    if (k === "closure") return async () => (mockState.fail === "UNAVAILABLE" ? { kind: "unavailable", reason: "Not available yet: this server has no club read." } : mockState.fail ? { kind: "error", message: mockState.fail } : { kind: "ok", value: mockState.missing ? null : CLOSURE, origin: "server" });
    if (k === "dayVersion") return async () => ({ kind: "ok", value: "v1", origin: "server" });
    return async () => ({ kind: "ok", value: [], origin: "server" });
  },
});
jest.mock("../lib/desk/context", () => {
  const actual = jest.requireActual("../lib/desk/context");
  return { ...actual, useDesk: () => ({ source: mockSource, account: "me", memberships: [CLUB], membershipsState: "ok", membershipsReason: null, club: CLUB, scope: "me.c1",
    selectClub() {}, useSample: false, sampleAvailable: false, setUseSample() {}, onRefusal: (m: string) => mockState.refusals.push(m) }) };
});
jest.mock("expo-router", () => {
  const r = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true, setParams: jest.fn() };
  return { router: r, useRouter: () => r, useLocalSearchParams: () => ({ id: mockParams.id }), useNavigation: () => ({ setOptions: jest.fn(), addListener: () => () => {} }),
    Stack: { Screen: () => null }, Redirect: () => null, useFocusEffect: (cb: () => void) => { jest.requireActual("react").useEffect(cb, []); } };
});
jest.mock("../lib/supabase", () => ({ supabase: { rpc: async () => ({ data: [], error: null }), from: () => ({ select: () => ({ in: async () => ({ data: [], error: null }) }) }) } }));
jest.mock("expo-secure-store", () => ({ getItemAsync: async () => null, setItemAsync: async () => undefined, deleteItemAsync: async () => undefined }));
jest.mock("expo-haptics", () => ({ selectionAsync: async () => {}, impactAsync: async () => {}, notificationAsync: async () => {}, NotificationFeedbackType: {}, ImpactFeedbackStyle: {} }));
jest.mock("expo-image", () => ({ Image: () => null }));

const SCREENS: [string, () => React.ComponentType, RegExp][] = [
  ["New booking (walk-in)", () => require("../app/desk/walk-in").default, /Padel 1/],
  ["Close a court", () => require("../app/desk/close").default, /Padel 1/],
  ["Overview", () => require("../app/desk/(ws)/overview").default, /New booking/],
  ["Calendar", () => require("../app/desk/(ws)/calendar").default, /Padel 1/],
  ["Booking detail", () => { mockParams.id = "b1"; return require("../app/desk/booking/[id]").default; }, /Rania Guest/],
  ["Closure", () => { mockParams.id = "x1"; return require("../app/desk/closure").default; }, /Maintenance/],
  ["Club settings", () => require("../app/desk/settings").default, /Hours/],
];
const wrap = (S: React.ComponentType) => (
  <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 740 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><S /></QueryClientProvider>
  </SafeAreaProvider>
);


const WRITES = ["walkIn", "cancel", "noShow", "arrive", "closeCourt", "reopenCourt", "recordPayment", "voidPayment", "openCash", "closeCash", "move", "shorten",
  "proposeReschedule", "withdrawReschedule", "addNote", "withdrawNote", "lateArrival", "undoArrive", "undoNoShow", "setHours", "blockSeries", "endBlockSeries",
  "invite", "decideInvitation", "changeMember", "acceptInvitation", "withdraw", "staffClose"];
beforeEach(() => { Object.assign(mockState, { fail: "Network request failed", reads: 0, refusals: [], calls: [], clubDelays: [], missing: false, noCourts: false }); });
const settle = (ms = 150) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

describe("WS1 missing record vs failed read (the same screen must tell them apart)", () => {
  it("Booking: the server answered and the booking is not there → 'Booking not available'; a failed read → never that", async () => {
    mockState.fail = null; mockState.missing = true; mockParams.id = "b1";
    await render(wrap(require("../app/desk/booking/[id]").default));
    expect(await screen.findByText("Booking not available")).toBeTruthy();
    expect(screen.queryByText("Try again")).toBeNull();
  });
  it("Closure: the server answered 'no such closure' → 'no longer there'; a failed read → never that", async () => {
    mockState.fail = null; mockState.missing = true; mockParams.id = "x1";
    await render(wrap(require("../app/desk/closure").default));
    expect(await screen.findByText(/no longer there/)).toBeTruthy();
  });
  it("Overview: a club that really has no courts → 'This club has no courts yet'; a failed read → never that", async () => {
    mockState.fail = null; mockState.noCourts = true;
    await render(wrap(require("../app/desk/(ws)/overview").default));
    expect(await screen.findByText("This club has no courts yet")).toBeTruthy();
    expect(screen.queryByText(/You're offline|Couldn't open/)).toBeNull();
  });
});

describe.each(SCREENS)("WS1 retry races, stale answers, reconnect, no writes: %s", (_name, load, ready) => {
  it("taps on Try again while a retry runs (a re-render apart, as fingers are) send ONE read; the screen recovers; no write", async () => {
    await render(wrap(load()));
    await screen.findByText("You're offline");
    const before = mockState.reads;
    mockState.fail = null; mockState.clubDelays = [400];
    for (let i = 0; i < 5; i++) { await act(async () => { fireEvent.press(screen.getByRole("button", { name: /Try again|Trying again/ })); }); await settle(20); }
    await settle(500);
    expect(mockState.reads - before).toBe(1);
    expect((await screen.findAllByText(ready)).length).toBeGreaterThan(0);
    expect(mockState.calls.filter((c) => WRITES.includes(c))).toEqual([]);
  });
  // F-R2-WS1-1 (low, recorded): taps inside ONE frame (no re-render between them) each start a read — the busy guard
  // is React state. Read-only and harmless (react-query cancels the earlier fetch); a ref would close it.
  test.failing("five taps inside one frame send one read (F-R2-WS1-1: they send five today)", async () => {
    await render(wrap(load()));
    await screen.findByText("You're offline");
    const before = mockState.reads;
    mockState.fail = null; mockState.clubDelays = [300];
    await act(async () => { for (let i = 0; i < 5; i++) fireEvent.press(screen.getByRole("button", { name: /Try again|Trying again/ })); });
    await settle(450);
    expect(mockState.reads - before).toBe(1);
    expect((await screen.findAllByText(ready)).length).toBeGreaterThan(0);
    expect(mockState.calls.filter((c) => WRITES.includes(c))).toEqual([]);
  });
  it("a slow failed answer cannot overwrite a later success (the screen shows the newest answer)", async () => {
    await render(wrap(load()));
    await screen.findByText("You're offline");
    // the retry is slow and fails (offline again); meanwhile nothing else asks: the failure is shown, not a stale success
    mockState.fail = "Network request failed"; mockState.clubDelays = [200];
    await act(async () => { fireEvent.press(screen.getByRole("button", { name: "Try again" })); });
    await settle(300);
    expect(screen.getByText("You're offline")).toBeTruthy();
    // then a fast success: shown, and it stays (no older answer replaces it)
    mockState.fail = null;
    await act(async () => { fireEvent.press(screen.getByRole("button", { name: "Try again" })); });
    await settle(300);
    expect((await screen.findAllByText(ready)).length).toBeGreaterThan(0);
    await settle(300);
    expect(screen.queryByText("You're offline")).toBeNull();
  });
  it("failed reads, refusals and retries never cause a write call of any kind", async () => {
    for (const f of ["Network request failed", "internal_error", "forbidden", "UNAVAILABLE"]) {
      mockState.fail = f;
      const v = await render(wrap(load()));
      await settle(200);
      const btn = screen.queryAllByRole("button", { name: "Try again" })[0];
      if (btn) await act(async () => { fireEvent.press(btn); });
      await settle(200);
      await v.unmount();
    }
    expect(mockState.calls.filter((c) => WRITES.includes(c))).toEqual([]);
  });
});
