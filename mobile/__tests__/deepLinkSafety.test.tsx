/**
 * Deep-link safety (overnight campaign §21). The app has no custom URL parser: expo-router maps matchslot:// (live) or
 * matchslot-staging:// (staging, a different app at OS level) paths to screens, and notification taps go through
 * pushTarget (pushPayload/pushTaps tests). So the boundary is: every screen a link can open, with any parameter, only
 * READS. A link never cancels, holds, books, pays, joins, posts or deletes; those happen only on the person's press.
 * Inventory: booking/[id], pay/[id], game/[id], with valid, foreign, missing, malformed, encoded, path-like and
 * duplicated ids; the server answers "not found" for anything that isn't the caller's.
 */
jest.setTimeout(20_000);
const mockRpc = jest.fn();
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (fn: string, a: unknown) => mockRpc(fn, a), from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }), then: (r: (v: unknown) => void) => r({ data: [], error: null }) }), in: async () => ({ data: [], error: null }) }) }),
  auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: { access_token: "t", user: { id: "me" } } } })) } } }));
const mockParams = { current: {} as Record<string, unknown> };
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), dismissTo: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/", useLocalSearchParams: () => mockParams.current, useFocusEffect: (cb: () => (() => void) | void) => jest.requireActual("react").useEffect(cb, [cb]), Link: () => null }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" }, access_token: "t" } }) }));

import { act, render } from "@testing-library/react-native";
import type React from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Booking from "../app/booking/[id]";
import Pay from "../app/pay/[id]";
import Game from "../app/game/[id]";

const MUTATION = /^(cancel|hold|book|release|join|request|leave|accept|decline|approve|post|send|delete|block|unblock|report|set_|close|confirm|create|update|remove|start|pay|reopen|open_)/;
const fetched: string[] = [];
const realFetch = global.fetch;
beforeAll(() => { global.fetch = (async (u: unknown) => { fetched.push(String(u)); return { ok: false, status: 404, json: async () => ({}) }; }) as typeof fetch; });
afterAll(() => { global.fetch = realFetch; });
beforeEach(() => { mockRpc.mockReset(); fetched.length = 0; mockRpc.mockResolvedValue({ data: [], error: null }); });

const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
async function open(el: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}>{el}</QueryClientProvider></SafeAreaProvider>);
  await act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); });
}
const IDS: [string, unknown][] = [
  ["a well-formed id that isn't the caller's", "11111111-2222-4333-8444-555555555555"],
  ["missing", undefined], ["empty", ""], ["not a uuid", "hello"], ["path-like", "../../admin"],
  ["encoded", "%2e%2e%2fadmin"], ["null byte", "a%00b"], ["duplicated (array)", ["11111111-2222-4333-8444-555555555555", "x"]],
  ["very long", "x".repeat(5000)],
];
const SCREENS: [string, () => React.ReactElement][] = [["booking/[id]", () => <Booking />], ["pay/[id]", () => <Pay />], ["game/[id]", () => <Game />]];

describe.each(SCREENS)("%s opened by a link", (_s, el) => {
  test.each(IDS)("%s: only reads; no mutation and no payment start", async (_d, id) => {
    mockParams.current = id === undefined ? {} : { id };
    await open(el());
    const called = mockRpc.mock.calls.map((c) => c[0] as string);
    expect(called.filter((fn) => MUTATION.test(fn))).toEqual([]);
    expect(fetched.filter((u) => /\/pay\/start|\/api\/native\/pay\/start/.test(u))).toEqual([]);
  });
});

test("the screens really ran their reads (the checks above are not vacuous)", async () => {
  mockParams.current = { id: "11111111-2222-4333-8444-555555555555" };
  await open(<Booking />);
  expect(mockRpc.mock.calls.map((c) => c[0])).toContain("my_booking");
  expect(MUTATION.test("cancel_booking") && MUTATION.test("hold_slot") && MUTATION.test("join_match") && !MUTATION.test("my_booking")).toBe(true);
});
