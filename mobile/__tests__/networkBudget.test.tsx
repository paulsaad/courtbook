/**
 * Campaign C9 (16 Dec, Paul): what each main screen costs on the network over time, with the app in the foreground,
 * then in the background, and after the screen is closed (a leak would keep calling). Real screens and hooks; the
 * network answers at once with empty data; the clock is Jest's. Writes /tmp/campaign/C9-network.json.
 * Expectations (the app's own design): background → no polling at all; closed screen → nothing more; foreground
 * polling at the intervals the code states (desk 60 s and its day-version poll, activity counts 30 s, chat 4 s).
 */
import { act, render } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AppState } from "react-native";
import type { ReactNode } from "react";

process.env.EXPO_PUBLIC_SUPABASE_URL = "https://pwznauyioqykdwodwpvx.supabase.co";
const mockCalls: string[] = [];
const ME = "c9000000-0000-4000-8000-00000000a001";
function mockChain(fn: string): unknown {
  let one = "";
  const answer = () => { mockCalls.push(fn); if (fn === "my_clubs") return Promise.resolve({ data: [{ club_id: "c1", slug: "cedars", name: "Cedars", role: "owner", rank: 3, timezone: "Asia/Beirut", payment_mode: "at_desk", published: true, is_demo: false }], error: null });
    if (one === "maybe") return Promise.resolve({ data: null, error: null });
    if (fn === "from:clubs" && one === "single") return Promise.resolve({ data: { id: "c1", name: "Cedars", timezone: "Asia/Beirut", open_time: "07:00:00", close_time: "23:00:00", slot_minutes: 30, min_booking_minutes: 60, max_booking_minutes: 180, cancel_cutoff_hours: 24, payment_mode: "at_desk" }, error: null });
    if (fn === "from:courts") return Promise.resolve({ data: [{ id: "k1", name: "Padel 1", sport: "padel" }], error: null });
    if (one === "single") return Promise.resolve({ data: null, error: { code: "PGRST116", message: "no rows" } });
    return Promise.resolve({ data: [], error: null }); };
  const h: ProxyHandler<object> = { get(_t, k) {
    if (k === "then") return (a: (v: unknown) => unknown, b: (e: unknown) => unknown) => answer().then(a, b);
    if (k === "single") one = "single"; if (k === "maybeSingle") one = "maybe";
    return () => new Proxy({}, h);
  } };
  return new Proxy({}, h);
}
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (fn: string) => mockChain(fn), from: (t: string) => mockChain(`from:${t}`),
  channel: () => ({ on() { return this; }, subscribe() { return this; }, unsubscribe() {} }), removeChannel: () => {},
  auth: { getSession: async () => ({ data: { session: { access_token: "t", user: { id: "c9000000-0000-4000-8000-00000000a001" } } }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } },
  supabaseOrigin: "https://example.test", supabaseAnonKey: "anon" }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { access_token: "t", user: { id: "c9000000-0000-4000-8000-00000000a001", email: "o@x.test", identities: [] } } }) }));
jest.mock("../lib/crash", () => ({ E2E_PROBES: false, crashNatively: jest.fn(), sendPrivacyProbe: jest.fn(), sendTestReport: jest.fn(), report: jest.fn(), breadcrumb: jest.fn(), reportError: jest.fn(), captureError: jest.fn() }));
jest.mock("expo-router", () => { const r = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true, setParams: jest.fn() };
  return { router: r, useRouter: () => r, usePathname: () => "/", useSegments: () => [], useLocalSearchParams: () => ({ id: "c9000000-0000-4000-8000-00000000f00d" }), useNavigation: () => ({ setOptions: jest.fn(), addListener: () => () => {}, isFocused: () => true }),
    useFocusEffect: (cb: () => void) => { jest.requireActual("react").useEffect(cb, []); }, Stack: { Screen: () => null }, Tabs: { Screen: () => null }, Redirect: () => null, Link: ({ children }: { children: ReactNode }) => children }; });
jest.mock("expo-location", () => ({ getForegroundPermissionsAsync: async () => ({ status: "undetermined" }), requestForegroundPermissionsAsync: async () => ({ status: "denied" }), hasServicesEnabledAsync: async () => false, getLastKnownPositionAsync: async () => null, getCurrentPositionAsync: async () => { throw new Error("off"); }, Accuracy: {} }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("expo-haptics", () => ({ selectionAsync: async () => {}, impactAsync: async () => {}, notificationAsync: async () => {}, NotificationFeedbackType: {}, ImpactFeedbackStyle: {} }));
jest.mock("expo-secure-store", () => ({ getItemAsync: async () => null, setItemAsync: async () => undefined, deleteItemAsync: async () => undefined }));
jest.mock("../lib/secureStorage", () => ({ ChunkedSecureStore: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined } }));
jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { scheme: "matchslot", extra: {} } }, expoConfig: { scheme: "matchslot", extra: {} } }));

const SCREENS: Record<string, () => { default: React.ComponentType }> = {
  Home: () => require("../app/(tabs)/index"), Courts: () => require("../app/(tabs)/courts"), Games: () => require("../app/(tabs)/games"),
  Bookings: () => require("../app/(tabs)/bookings"), Messages: () => require("../app/messages"), Activity: () => require("../app/activity"),
  Chat: () => require("../app/chat/[id]"), Game: () => require("../app/game/[id]"),
  "Desk overview": () => require("../app/desk/(ws)/overview"), "Desk calendar": () => require("../app/desk/(ws)/calendar"),
};
const out: Record<string, unknown> = {};
afterAll(() => { const fs = require("node:fs") as typeof import("node:fs"); fs.mkdirSync("/tmp/campaign", { recursive: true }); fs.writeFileSync("/tmp/campaign/C9-network.json", JSON.stringify(out, null, 1)); });
const count = (from: number) => { const c: Record<string, number> = {}; for (const f of mockCalls.slice(from)) c[f] = (c[f] ?? 0) + 1; return c; };
jest.setTimeout(60_000);

describe.each(Object.keys(SCREENS))("C9 %s", (name) => {
  it("foreground 10 min, background 10 min, closed 10 min", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
    const listeners: ((s: string) => void)[] = [];
    const add = jest.spyOn(AppState, "addEventListener").mockImplementation(((_e: string, l: (s: string) => void) => { listeners.push(l); return { remove() { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); } }; }) as never);
    Object.defineProperty(AppState, "currentState", { value: "active", configurable: true, writable: true });
    focusManager.setFocused(true);
    try {
      mockCalls.length = 0;
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const S = SCREENS[name]().default;
      const desk = name.startsWith("Desk");
      const { DeskProvider } = require("../lib/desk/context") as typeof import("../lib/desk/context");
      const { requireClub } = require("../components/desk/RequireClub") as typeof import("../components/desk/RequireClub");
      const Inner = desk ? requireClub(S) : S;
      const view = await render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 740 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><QueryClientProvider client={qc}>{desk ? <DeskProvider><Inner /></DeskProvider> : <S />}</QueryClientProvider></SafeAreaProvider>);
      await act(async () => { await jest.advanceTimersByTimeAsync(2_000); });
      const mount = mockCalls.length;
      await act(async () => { await jest.advanceTimersByTimeAsync(10 * 60_000); });
      const fg = mockCalls.length;
      Object.defineProperty(AppState, "currentState", { value: "background", configurable: true, writable: true });
      focusManager.setFocused(false);
      await act(async () => { listeners.slice().forEach((l) => l("background")); await jest.advanceTimersByTimeAsync(10 * 60_000); });
      const bg = mockCalls.length;
      Object.defineProperty(AppState, "currentState", { value: "active", configurable: true, writable: true });
      focusManager.setFocused(true);
      await act(async () => { listeners.slice().forEach((l) => l("active")); await jest.advanceTimersByTimeAsync(5_000); });
      const back = mockCalls.length;
      await view.unmount();
      qc.clear();
      await act(async () => { await jest.advanceTimersByTimeAsync(10 * 60_000); });
      const closed = mockCalls.length;
      out[name] = { onOpen: mount, foreground10min: fg - mount, foregroundByFn: count(mount).toString === undefined ? {} : Object.fromEntries(Object.entries((() => { const c: Record<string, number> = {}; for (const f of mockCalls.slice(mount, fg)) c[f] = (c[f] ?? 0) + 1; return c; })())),
        background10min: bg - fg, backgroundByFn: (() => { const c: Record<string, number> = {}; for (const f of mockCalls.slice(fg, bg)) c[f] = (c[f] ?? 0) + 1; return c; })(),
        onReturnToForeground: back - bg, afterClose10min: closed - back, afterCloseByFn: (() => { const c: Record<string, number> = {}; for (const f of mockCalls.slice(back, closed)) c[f] = (c[f] ?? 0) + 1; return c; })() };
      void count;
      expect(closed - back).toBe(0);   // nothing after the screen is closed (no leaked poller or timer)
      expect(bg - fg).toBe(0);         // nothing while the app is in the background
    } finally { add.mockRestore(); jest.useRealTimers(); }
  });
});
