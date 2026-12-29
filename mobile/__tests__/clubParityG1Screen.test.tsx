/**
 * G1 (24 Dec) on the real booking screen: a manager cancels a checked-in booking with a reason; a lost answer is
 * retried with the same request id (the server replays); a refusal shows its words and nothing is shown as done;
 * a receptionist gets no button. Also after the booking's end (website parity).
 */
import { Alert } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaProvider } from "react-native-safe-area-context";

const mockState = { rank: "manager" as string, ended: false, answers: [] as unknown[], calls: [] as [string, string, string][] };
const booking = () => {
  const s = new Date(Date.now() + (mockState.ended ? -3 * 3600e3 : -15 * 60e3)); s.setUTCSeconds(0, 0);
  return { id: "b1", court_id: "k1", start_at: s.toISOString(), end_at: new Date(s.getTime() + 3600e3).toISOString(), status: "confirmed", source: "staff", guest_name: "Rania Guest", guest_phone: null, player_id: null, price_usd: 36, created_at: new Date().toISOString() };
};
let mockBooking = booking();
const INFO = {
  club: { id: "c1", name: "Cedars Sports Club", timezone: "Asia/Beirut", open_time: "00:00:00", close_time: "23:59:00", slot_minutes: 30, min_booking_minutes: 60, max_booking_minutes: 180, cancel_cutoff_hours: 24, payment_mode: "at_desk" },
  courts: [{ id: "k1", name: "Padel 1", sport: "padel" }],
};
const mockSource = new Proxy({ origin: "server" } as Record<string, unknown>, {
  get(t, k: string) {
    if (k in t) return t[k];
    if (k === "club") return async () => ({ kind: "ok", value: INFO, origin: "server" });
    if (k === "day") return async () => ({ kind: "ok", value: { bookings: [mockBooking], blocks: [] }, origin: "server" });
    if (k === "marks") return async () => ({ kind: "ok", value: [{ booking_id: "b1", arrived_at: new Date(Date.parse(mockBooking.start_at) + 60e3).toISOString(), no_show_at: null, no_show_undo_until: null }], origin: "server" });
    if (k === "dayVersion") return async () => ({ kind: "ok", value: "v1", origin: "server" });
    if (k === "cancelAfterArrival") return async (id: string, reason: string, req: string) => { mockState.calls.push([id, reason, req]); return mockState.answers.shift(); };
    return async () => ({ kind: "ok", value: [], origin: "server" });
  },
});
jest.mock("../lib/desk/context", () => {
  const actual = jest.requireActual("../lib/desk/context");
  const club = () => ({ club_id: "c1", slug: "cedars", name: "Cedars Sports Club", rank: mockState.rank, level: mockState.rank === "receptionist" ? 1 : 2, timezone: "Asia/Beirut", payment_mode: "at_desk", published: true, is_demo: false });
  return { ...actual, useDesk: () => ({ source: mockSource, account: "me", memberships: [club()], membershipsState: "ok", membershipsReason: null, club: club(), scope: "me.c1",
    selectClub() {}, useSample: false, sampleAvailable: false, setUseSample() {}, onRefusal: () => {} }) };
});
jest.mock("expo-router", () => {
  const r = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true, setParams: jest.fn() };
  return { router: r, useRouter: () => r, useLocalSearchParams: () => ({ id: "b1" }), useNavigation: () => ({ setOptions: jest.fn(), addListener: () => () => {} }),
    Stack: { Screen: () => null }, Redirect: () => null, useFocusEffect: (cb: () => void) => { jest.requireActual("react").useEffect(cb, []); } };
});
jest.mock("../lib/supabase", () => ({ supabase: { rpc: async () => ({ data: [], error: null }), from: () => ({ select: () => ({ in: async () => ({ data: [], error: null }) }) }) } }));
jest.mock("expo-secure-store", () => ({ getItem: () => null, getItemAsync: async () => null, setItemAsync: async () => undefined, deleteItemAsync: async () => undefined }));
jest.mock("expo-haptics", () => ({ selectionAsync: async () => {}, impactAsync: async () => {}, notificationAsync: async () => {}, NotificationFeedbackType: {}, ImpactFeedbackStyle: {} }));
jest.mock("expo-image", () => ({ Image: () => null }));
let mockUuid = 0;
jest.mock("expo-crypto", () => ({ randomUUID: () => `00000000-0000-4000-8000-${String(++mockUuid).padStart(12, "0")}` }));

const Screen = () => require("../app/desk/booking/[id]").default;
const wrap = (S: React.ComponentType) => (
  <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 740 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><S /></QueryClientProvider>
  </SafeAreaProvider>
);
let alert: jest.SpyInstance;
beforeEach(() => {
  mockState.rank = "manager"; mockState.ended = false; mockState.answers = []; mockState.calls = []; mockBooking = booking();
  alert = jest.spyOn(Alert, "alert").mockImplementation(((_t: string, _b: string, buttons?: { text: string; onPress?: () => void }[]) => { buttons?.find((x) => x.text === "Confirm cancellation")?.onPress?.(); }) as never);
});
afterEach(() => alert.mockRestore());
const press = async (id: string) => { const el = await screen.findByTestId(id); await fireEvent.press(el); await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

it("manager: reason first (confirm disabled), warning, then the call; a lost answer retries with the SAME request id", async () => {
  await render(wrap(Screen()));
  await press("desk-cancel-arrived");
  expect(screen.getByText(/Cancel only for a reason the club is responsible for/)).toBeTruthy();
  expect(screen.getByTestId("desk-cancel-arrived-confirm").props.accessibilityState?.disabled).toBe(true);
  await press("arrived-reason-checked_in_in_error");
  mockState.answers.push({ kind: "error", message: "Network request failed" }, { kind: "ok", value: { replayed: true, refund_due_cents: 3600 }, origin: "server" });
  await press("desk-cancel-arrived-confirm");
  expect(alert.mock.calls[0][0]).toBe("Cancel after check-in?");
  expect(alert.mock.calls[0][1]).toMatch(/Reason: Checked in by mistake\. .*owes nothing.*This can't be undone\./);
  await press("desk-cancel-arrived-confirm");
  expect(mockState.calls).toHaveLength(2);
  expect(mockState.calls[0][2]).toMatch(/^[0-9a-f-]{36}$/);
  expect(mockState.calls[0][2]).toBe(mockState.calls[1][2]);
  expect(mockState.calls[0].slice(0, 2)).toEqual(["b1", "checked_in_in_error"]);
  expect(await screen.findByText(/Cancelled after check-in\. The time is free again\. Owed back to the customer: \$36\.00/)).toBeTruthy();
});

it("another reason gets its own request id; a refusal shows its words and no success", async () => {
  await render(wrap(Screen()));
  await press("desk-cancel-arrived");
  await press("arrived-reason-weather");
  mockState.answers.push({ kind: "error", message: "Network request failed" });
  await press("desk-cancel-arrived-confirm");
  await press("arrived-reason-court_unusable");
  mockState.answers.push({ kind: "error", message: "not_confirmed" });
  await press("desk-cancel-arrived-confirm");
  expect(mockState.calls.map((c) => c[2])).toEqual([expect.stringMatching(/^[0-9a-f-]{36}$/), expect.stringMatching(/^[0-9a-f-]{36}$/)]);
  expect(mockState.calls[0][2]).not.toBe(mockState.calls[1][2]);
  expect(await screen.findByText("This booking is no longer active.")).toBeTruthy();
  expect(screen.queryByText(/^Cancelled after check-in/)).toBeNull();
});

it("after the booking's end the manager still has it (website parity)", async () => {
  mockState.ended = true; mockBooking = booking();
  await render(wrap(Screen()));
  expect(await screen.findByTestId("desk-cancel-arrived")).toBeTruthy();
});

it("receptionist: no button, the note", async () => {
  mockState.rank = "receptionist";
  await render(wrap(Screen()));
  expect(await screen.findByTestId("desk-cancel-checked-in")).toBeTruthy();
  expect(screen.queryByTestId("desk-cancel-arrived")).toBeNull();
});
