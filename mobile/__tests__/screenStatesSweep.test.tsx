/**
 * Campaign C6 (16 Dec, Paul): every screen of the app (all 41 route files) rendered in five server states, through the
 * real screens and hooks, with only the network replaced:
 *   loading  — every call is still waiting;   error — the server answers an error;
 *   offline  — every call fails as a lost connection;   empty — every list is empty / nothing found;
 *   then     — first offline, then the connection returns and the screen is refreshed (recovery).
 * For each screen and state it records: did it crash, is anything readable on screen, does an error/offline state
 * say something and offer a way on (a button, "pull down", "try again"), does loading say or show it is loading.
 * Desk screens are rendered inside the real DeskProvider with a real membership (owner of Cedars), so their own
 * states are reached instead of "no club". The result table is written to /tmp/campaign/C6-screens.json; the test
 * fails on a crash, on a blank screen, and on an error/offline state that gives the person no words at all.
 */
import { act, render, screen, fireEvent } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaProvider } from "react-native-safe-area-context";
import type { ReactNode } from "react";

// the staging bundle's address (a public project reference, lib/variant.ts): game posting, managing and chat are
// switched on only for it, as in the installed Staging app (lib/gameActions.ts gameWritesFor)
process.env.EXPO_PUBLIC_SUPABASE_URL = "https://pwznauyioqykdwodwpvx.supabase.co";
type Mode = "loading" | "error" | "offline" | "empty" | "then";
const mockNet: { mode: Mode; online: boolean; calls: string[] } = { mode: "loading", online: true, calls: [] };
const CLUB = "c9000000-0000-4000-8000-0000000c0001";
const ME = "c9000000-0000-4000-8000-00000000a001";
const ID = "c9000000-0000-4000-8000-00000000f00d";

function mockAnswer(fn: string, one: "" | "single" | "maybe" = "") {
  mockNet.calls.push(fn);
  // the desk needs a membership to reach its own screens; everything else follows the mode
  if (fn === "my_clubs") return Promise.resolve({ data: [{ club_id: CLUB, slug: "cedars", name: "Cedars Sports Club", role: "owner", rank: 3, timezone: "Asia/Beirut", payment_mode: "at_desk", published: true, is_demo: false }], error: null });
  const m = mockNet.mode === "then" && mockNet.online ? "empty" : mockNet.mode === "then" ? "offline" : mockNet.mode;
  if (m === "loading") return new Promise(() => {});
  if (m === "error") return Promise.resolve({ data: null, error: { message: "internal_error", code: "XX000" } });
  // supabase-js (postgrest-js) turns a failed fetch into an ANSWER with an error, it does not reject (checked in
  // node_modules/@supabase/postgrest-js: res.catch(fetchError => ({ error: { message: "TypeError: …", code: "" } })))
  if (m === "offline") return Promise.resolve({ data: null, error: { message: "TypeError: Network request failed", details: "TypeError: Network request failed", hint: "", code: "" }, status: 0 });
  // "empty": no rows; .single() is PostgREST's "no row" error, .maybeSingle() is null, as on the server
  if (one === "single") return Promise.resolve({ data: null, error: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" } });
  if (one === "maybe") return Promise.resolve({ data: null, error: null });
  return Promise.resolve({ data: [], error: null });
}
function mockChain(fn: string): unknown {
  let one: "" | "single" | "maybe" = "";
  const p = () => mockAnswer(fn, one);
  const handler: ProxyHandler<object> = {
    get(_t, k) {
      if (k === "then") return (a: (v: unknown) => unknown, b: (e: unknown) => unknown) => {
        const r = p();
        // .single()/.maybeSingle() on an empty answer: PostgREST's "no row" for single, null for maybeSingle
        return r.then(a, b);
      };
      if (k === "catch") return (b: (e: unknown) => unknown) => p().catch(b);
      if (k === "single") one = "single";
      if (k === "maybeSingle") one = "maybe";
      return () => new Proxy({}, handler);
    },
  };
  return new Proxy({}, handler);
}
jest.mock("../lib/supabase", () => ({
  supabase: {
    rpc: (fn: string) => mockChain(fn),
    from: (t: string) => mockChain(`from:${t}`),
    channel: () => ({ on() { return this; }, subscribe() { return this; }, unsubscribe() {} }),
    removeChannel: () => {},
    functions: { invoke: () => mockAnswer("fn") },
    auth: {
      getSession: async () => ({ data: { session: { access_token: "t", user: { id: ME } } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      signOut: async () => ({ error: null }), refreshSession: async () => ({ data: {}, error: null }),
    },
  },
  supabaseOrigin: "https://example.test", supabaseAnonKey: "anon",
}));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { access_token: "t", user: { id: ME, email: "owner@club090.test", identities: [] } } }) }));
jest.mock("expo-router", () => {
  const { Text } = jest.requireActual("react-native");
  const r = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), canGoBack: () => true, setParams: jest.fn(), dismiss: jest.fn() };
  return {
    router: r, useRouter: () => r, usePathname: () => "/", useSegments: () => [],
    useLocalSearchParams: () => ({ id: "c9000000-0000-4000-8000-00000000f00d", club: "c9000000-0000-4000-8000-0000000c0001", token: "abc" }),
    useGlobalSearchParams: () => ({}), useNavigation: () => ({ setOptions: jest.fn(), addListener: () => () => {}, isFocused: () => true }),
    useFocusEffect: (cb: () => void | (() => void)) => { const { useEffect } = jest.requireActual("react"); useEffect(cb, []); },
    Stack: { Screen: () => null }, Tabs: { Screen: () => null },
    Link: ({ children }: { children: ReactNode }) => children,
    Redirect: ({ href }: { href: unknown }) => <Text>{`REDIRECT ${JSON.stringify(href)}`}</Text>,
  };
});
jest.mock("expo-location", () => ({ getForegroundPermissionsAsync: async () => ({ status: "undetermined", canAskAgain: true }), requestForegroundPermissionsAsync: async () => ({ status: "denied", canAskAgain: false }), hasServicesEnabledAsync: async () => false, getCurrentPositionAsync: async () => { throw new Error("off"); }, getLastKnownPositionAsync: async () => null, Accuracy: { Balanced: 3 } }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("expo-secure-store", () => ({ getItemAsync: async () => null, setItemAsync: async () => undefined, deleteItemAsync: async () => undefined }));
jest.mock("../lib/secureStorage", () => ({ ChunkedSecureStore: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined } }));
// native/SDK modules with no Jest build: the crash reporter (its real wiring is covered by crash.test.ts) and the
// app's URL scheme (read from app.json by expo-constants on a device)
jest.mock("../lib/crash", () => ({ E2E_PROBES: false, crashNatively: jest.fn(), sendPrivacyProbe: jest.fn(), sendTestReport: jest.fn(), report: jest.fn(), breadcrumb: jest.fn(), reportError: jest.fn(), captureError: jest.fn(), CRASH_FUNCTIONS: [] }));
jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { scheme: "matchslot", extra: {} } }, expoConfig: { scheme: "matchslot", extra: {} } }));
jest.mock("expo-haptics", () => ({ selectionAsync: async () => {}, impactAsync: async () => {}, notificationAsync: async () => {}, NotificationFeedbackType: {}, ImpactFeedbackStyle: {} }));
jest.mock("@react-native-community/netinfo", () => {
  const listeners = new Set<Function>();
  const state = () => ({ isConnected: mockNet.online, isInternetReachable: mockNet.online, type: "wifi" });
  return { __esModule: true, default: { addEventListener: (l: Function) => { listeners.add(l); l(state()); return () => listeners.delete(l); }, fetch: async () => state(), useNetInfo: () => state() },
    addEventListener: (l: Function) => { listeners.add(l); l(state()); return () => listeners.delete(l); }, fetch: async () => state(), useNetInfo: () => state(),
    __emit: () => listeners.forEach((l) => l(state())) };
});

const ROUTES: Record<string, () => { default: React.ComponentType }> = {
  "(tabs)/index": () => require("../app/(tabs)/index"), "(tabs)/courts": () => require("../app/(tabs)/courts"),
  "(tabs)/games": () => require("../app/(tabs)/games"), "(tabs)/bookings": () => require("../app/(tabs)/bookings"),
  "(tabs)/profile": () => require("../app/(tabs)/profile"), activity: () => require("../app/activity"), areas: () => require("../app/areas"),
  "booking/[id]": () => require("../app/booking/[id]"), "chat/[id]": () => require("../app/chat/[id]"), "club/[id]": () => require("../app/club/[id]"),
  "coaches/[id]": () => require("../app/coaches/[id]"), "coaches/index": () => require("../app/coaches/index"),
  "game/[id]": () => require("../app/game/[id]"), "games/edit": () => require("../app/games/edit"), "games/post": () => require("../app/games/post"),
  help: () => require("../app/help"), "match/[id]": () => require("../app/match/[id]"), messages: () => require("../app/messages"),
  "my-details": () => require("../app/my-details"), notifications: () => require("../app/notifications"), "pay/[id]": () => require("../app/pay/[id]"),
  "payment-return": () => require("../app/payment-return"), "sign-in": () => require("../app/sign-in"),
  "desk/index": () => require("../app/desk/index"), "desk/(ws)/overview": () => require("../app/desk/(ws)/overview"),
  "desk/(ws)/calendar": () => require("../app/desk/(ws)/calendar"), "desk/(ws)/find": () => require("../app/desk/(ws)/find"),
  "desk/(ws)/more": () => require("../app/desk/(ws)/more"), "desk/booking/[id]": () => require("../app/desk/booking/[id]"),
  "desk/close": () => require("../app/desk/close"), "desk/closure": () => require("../app/desk/closure"), "desk/hours": () => require("../app/desk/hours"),
  "desk/join": () => require("../app/desk/join"), "desk/money": () => require("../app/desk/money"), "desk/reports": () => require("../app/desk/reports"),
  "desk/settings": () => require("../app/desk/settings"), "desk/staff-close": () => require("../app/desk/staff-close"), "desk/team": () => require("../app/desk/team"),
  "desk/walk-in": () => require("../app/desk/walk-in"),
};
// test-build-only screens (never in a store build: lib/testBuild) are listed but not judged
const TEST_ONLY = new Set(["design-preview", "e2e-games"]);

const results: Record<string, Record<string, unknown>> = {};
afterAll(() => {
  const fs = require("node:fs") as typeof import("node:fs");
  fs.mkdirSync("/tmp/campaign", { recursive: true });
  fs.writeFileSync("/tmp/campaign/C6-screens.json", JSON.stringify(results, null, 1));
});

function texts(): string {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (!n) return;
    if (typeof n === "string") { out.push(n); return; }
    if (Array.isArray(n)) { n.forEach(walk); return; }
    const o = n as { props?: Record<string, unknown>; children?: unknown[] };
    for (const k of ["accessibilityLabel", "placeholder"]) if (typeof o.props?.[k] === "string") out.push(String(o.props[k]));
    if (o.props?.testID && /loading|spinner|skeleton/i.test(String(o.props.testID))) out.push(`[${o.props.testID}]`);
    walk(o.children ?? null);
  };
  walk(screen.toJSON());
  return out.join(" ").replace(/\s+/g, " ").trim();
}
/** C7: every pressable control has a role and a name; a text field sits in a keyboard-aware or scrolling parent. */
function audit() {
  const out = { controls: 0, unnamed: [] as string[], noRole: [] as string[], small: [] as string[], inputs: 0, inputsOutsideScroll: [] as string[] };
  const nameOf = (n: { props?: Record<string, unknown>; children?: unknown[] }): string => {
    const t: string[] = [];
    const w = (x: unknown) => { if (typeof x === "string") t.push(x); else if (Array.isArray(x)) x.forEach(w); else if (x && typeof x === "object") { const o = x as { props?: Record<string, unknown>; children?: unknown[] }; if (typeof o.props?.accessibilityLabel === "string") t.push(String(o.props.accessibilityLabel)); w(o.children ?? null); } };
    if (typeof n.props?.accessibilityLabel === "string") t.push(String(n.props.accessibilityLabel));
    w(n.children ?? null);
    return t.join(" ").trim();
  };
  const flat = (st: unknown): Record<string, unknown> => Array.isArray(st) ? Object.assign({}, ...st.map(flat)) : st && typeof st === "object" ? st as Record<string, unknown> : {};
  const walk = (n: unknown, scrolled: boolean) => {
    if (!n || typeof n === "string") return;
    if (Array.isArray(n)) { n.forEach((x) => walk(x, scrolled)); return; }
    const o = n as { type?: string; props?: Record<string, unknown>; children?: unknown[] };
    const p = o.props ?? {};
    // hidden on purpose (e.g. the +/− inside an adjustable stepper, which is one accessible element with actions)
    if (p.accessibilityElementsHidden === true || p.importantForAccessibility === "no-hide-descendants") return;
    const inScroll = scrolled || o.type === "RCTScrollView" || !!p.keyboardShouldPersistTaps || /keyboard/i.test(String(p.testID ?? ""));
    const pressable = p.accessible === true && (typeof p.onClick === "function" || typeof p.onResponderRelease === "function" || p.accessibilityRole === "button" || p.role === "button");
    if (pressable && p.accessibilityState && (p.accessibilityState as { disabled?: boolean }).disabled !== true || (pressable && !p.accessibilityState)) {
      out.controls++;
      const name = nameOf(o);
      if (!name) out.unnamed.push(String(p.testID ?? o.type));
      if (!p.accessibilityRole && !p.role) out.noRole.push(`${p.testID ?? ""} ${name.slice(0, 30)}`);
      const st = flat(p.style); const h = Number(st.minHeight ?? st.height ?? NaN); const hs = p.hitSlop as { top?: number; bottom?: number } | number | undefined;
      const extra = typeof hs === "number" ? 2 * hs : (hs?.top ?? 0) + (hs?.bottom ?? 0);
      if (!Number.isNaN(h) && h + extra < 44) out.small.push(`${name.slice(0, 30) || p.testID} (${h}+${extra})`);
    }
    if (o.type === "TextInput") { out.inputs++; if (!inScroll) out.inputsOutsideScroll.push(String(p.accessibilityLabel ?? p.placeholder ?? p.testID ?? "?")); }
    (o.children ?? []).forEach((x) => walk(x, inScroll));
  };
  walk(screen.toJSON(), false);
  return out;
}
async function settle(ms: number) { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); }

const LOADING_WORDS = /loading|checking|reading|opening|getting|one moment|…|\[.*loading.*\]|\[.*skeleton.*\]/i;
const WAY_ON = /try again|retry|pull down|check (your|the) connection|reload|refresh|go back|back to|open the website|sign in|offline|no connection|couldn't|could not|can't|cannot|not available|isn't available/i;

jest.setTimeout(20_000);
describe.each(Object.keys(ROUTES))("C6 screen %s", (route) => {
  it.each(["loading", "error", "offline", "empty", "then"] as Mode[])("%s", async (mode) => {
    mockNet.mode = mode; mockNet.online = mode !== "offline" && mode !== "then";
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } } });
    const Screen = ROUTES[route]().default;
    const desk = route.startsWith("desk/");
    const { DeskProvider } = require("../lib/desk/context") as typeof import("../lib/desk/context");
    // the tab screens are rendered by app/desk/(ws)/_layout.tsx only once the server confirmed a club (else Redirect):
    // the same guard as requireClub, so the screen is judged where the app can show it
    const { requireClub } = require("../components/desk/RequireClub") as typeof import("../components/desk/RequireClub");
    const Inner = route.startsWith("desk/(ws)/") ? requireClub(Screen) : Screen;
    const tree = (
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 740 }, insets: { top: 24, left: 0, right: 0, bottom: 16 } }}>
        <QueryClientProvider client={qc}>{desk ? <DeskProvider><Inner /></DeskProvider> : <Screen />}</QueryClientProvider>
      </SafeAreaProvider>
    );
    let crash: string | null = null;
    mockNet.calls = [];
    const errs = jest.spyOn(console, "error").mockImplementation(() => {});
    try { await render(tree); await settle(mode === "loading" ? 50 : ["game/[id]", "chat/[id]", "games/edit"].includes(route) && mode === "error" ? 9000 : 400); } catch (e) { crash = String((e as Error).message ?? e).slice(0, 200); }
    let after: string | null = null;
    const before = crash ? "" : texts();
    if (!crash && mode === "then") {
      // the connection returns: the app's own refresh (online manager / pull) is simulated by refetching active queries
      mockNet.online = true;
      const ni = require("@react-native-community/netinfo") as { __emit: () => void };
      await act(async () => { ni.__emit(); await Promise.race([qc.refetchQueries({ type: "active" }), new Promise((r) => setTimeout(r, 2000))]); });
      await settle(400);
      after = texts();
    }
    const t = crash ? "" : mode === "then" ? before : texts();
    const reactErrors = errs.mock.calls.map((c) => String(c[0])).filter((s) => /The above error|Uncaught|Error: /.test(s)).slice(0, 2);
    errs.mockRestore();
    const row = {
      crash, reactErrors, chars: t.length, sample: t.slice(0, 160),
      loadingShown: mode === "loading" ? LOADING_WORDS.test(t) : undefined,
      wayOn: mode === "error" || mode === "offline" ? WAY_ON.test(t) : undefined,
      a11y: mode === "empty" && !crash ? audit() : undefined,
      calls: mode === "empty" ? (() => { const c: Record<string, number> = {}; for (const f of mockNet.calls) c[f] = (c[f] ?? 0) + 1; return { total: mockNet.calls.length, repeated: Object.fromEntries(Object.entries(c).filter(([, n]) => n > 1)) }; })() : undefined,
      recovered: mode === "then" ? { before: before.slice(0, 120), after: (after ?? "").slice(0, 160), changed: after !== null && after !== before } : undefined,
    };
    (results[route] ??= {})[mode] = row;
    expect(crash).toBeNull();
    expect(t.length).toBeGreaterThan(0);
    qc.clear();
  });
});
it("test-only screens are excluded from judgement", () => { expect(TEST_ONLY.size).toBe(2); });
