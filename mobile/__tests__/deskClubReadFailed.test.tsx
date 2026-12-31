/**
 * Campaign C6 finding F-C6-1 (16 Dec): when the club's own read (club + courts) fails, four desk screens told the
 * person nothing useful — New booking and Close a court spun for ever ("Opening the desk…", "Loading…"), the Overview
 * said "This club has no courts yet", the Calendar said "Couldn't open this club." with no way to retry.
 * Now each says what happened with Try again, and Try again recovers once the read succeeds. An access refusal is
 * handed to the workspace (memberships re-read). The rest of each screen is unchanged.
 */
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaProvider } from "react-native-safe-area-context";

const mockParams = { id: "b1" };
const mockState = { fail: "Network request failed" as string | null, reads: 0, refusals: [] as string[] };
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
    if (k === "club") return async () => { mockState.reads++; return mockState.fail === "UNAVAILABLE" ? { kind: "unavailable", reason: "Not available yet: this server has no club read." } : mockState.fail ? { kind: "error", message: mockState.fail } : { kind: "ok", value: INFO, origin: "server" }; };
    if (k === "overview") return async () => ({ kind: "unavailable", reason: "n/a" });
    if (k === "day") return async () => (mockState.fail === "UNAVAILABLE" ? { kind: "unavailable", reason: "Not available yet: this server has no club read." } : mockState.fail ? { kind: "error", message: mockState.fail } : { kind: "ok", value: { bookings: [BOOKING], blocks: [] }, origin: "server" });
    if (k === "closure") return async () => (mockState.fail === "UNAVAILABLE" ? { kind: "unavailable", reason: "Not available yet: this server has no club read." } : mockState.fail ? { kind: "error", message: mockState.fail } : { kind: "ok", value: CLOSURE, origin: "server" });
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

beforeEach(() => { mockState.fail = "Network request failed"; mockState.reads = 0; mockState.refusals = []; });

describe.each(SCREENS)("F-C6-1 %s", (_name, load, ready) => {
  it("a server error (not a refusal): said in words, with Try again", async () => {
    mockState.fail = "internal_error";
    await render(wrap(load()));
    expect(await screen.findByText(/^Couldn't open this (club|booking|closure)$/)).toBeTruthy();
    expect(screen.getByText("Try again")).toBeTruthy();
    expect(screen.queryByText(/no courts yet|no longer there|moved or cancelled/)).toBeNull();
  });
  it("offline: says so with Try again (never a spinner for ever, never 'no courts'); Try again recovers", async () => {
    await render(wrap(load()));
    expect(await screen.findByText("You're offline")).toBeTruthy();
    expect(screen.queryByText(/no courts yet|no longer there|moved or cancelled/)).toBeNull();
    expect(screen.queryByText(/Opening the desk|Opening the calendar/)).toBeNull();
    mockState.fail = null;
    await act(async () => { fireEvent.press(screen.getByText("Try again")); });
    expect((await screen.findAllByText(ready)).length).toBeGreaterThan(0);
    expect(screen.queryByText("You're offline")).toBeNull();
    expect(mockState.reads).toBe(2);
  });
  it("a refusal: 'Couldn't open this …' with Try again; the refusal is handed to the workspace", async () => {
    mockState.fail = "forbidden";
    await render(wrap(load()));
    await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
    // the closure screen already handed a refusal over and drew nothing (unchanged); every other screen says it
    if (_name !== "Closure") {
      expect(await screen.findByText(/^Couldn't open this (club|booking)$/)).toBeTruthy();
      expect(screen.getByText("Try again")).toBeTruthy();
    }
    expect(mockState.refusals).toContain("forbidden");
  });
  it("the ordinary case is unchanged: the club's courts are shown", async () => {
    mockState.fail = null;
    await render(wrap(load()));
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    if (process.env.DUMP) { const o: string[] = []; const w = (n: unknown): void => { if (typeof n === "string") o.push(n); else if (Array.isArray(n)) n.forEach(w); else if (n && typeof n === "object") w((n as { children?: unknown }).children ?? null); }; w(screen.toJSON()); console.log(_name, o.join(" | ").slice(0, 600)); }
    expect((await screen.findAllByText(ready)).length).toBeGreaterThan(0);
    expect(screen.queryByText("Try again")).toBeNull();
  });
});

// Independent review of the candidate (16 Dec): D5 announced as an alert; D6 "offline" only for a real network failure
// (the app's classifier), not for a server message that mentions a connection; D2 a missing server function is
// "Not available yet", never "try again in a moment".
describe.each(SCREENS.filter(([n]) => n !== "Closure"))("review D2/D5/D6 %s", (_name, load) => {
  it("D5 the failure is an alert for screen readers", async () => {
    await render(wrap(load()));
    await screen.findByText("You're offline");
    // the same pattern as the app's ErrorState: a container with the alert role (read as one live region) plus
    // an announcement; Try again stays its own button
    const roles: string[] = [];
    const w = (n: unknown): void => { if (Array.isArray(n)) n.forEach(w); else if (n && typeof n === "object") { const o = n as { props?: { accessibilityRole?: string }; children?: unknown }; if (o.props?.accessibilityRole) roles.push(o.props.accessibilityRole); w(o.children ?? null); } };
    w(screen.toJSON());
    expect(roles).toContain("alert");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
  it("D6 a server error that mentions a connection is not 'offline'", async () => {
    mockState.fail = "remaining connection slots are reserved";
    await render(wrap(load()));
    expect(await screen.findByText(/^Couldn't open this (club|booking)$/)).toBeTruthy();
    expect(screen.queryByText("You're offline")).toBeNull();
  });
  it("D2 a function this server does not have: 'Not available yet', with its reason", async () => {
    mockState.fail = "UNAVAILABLE";
    await render(wrap(load()));
    expect(await screen.findByText("Not available yet")).toBeTruthy();
    expect(screen.getByText("This part of the club workspace isn't on this server yet.")).toBeTruthy();
    expect(screen.queryByText(/drafts|contract/)).toBeNull();   // second review: no internal jargon
    expect(mockState.refusals).toEqual([]);
  });
});
