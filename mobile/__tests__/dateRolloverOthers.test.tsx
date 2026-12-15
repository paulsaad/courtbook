/**
 * Date rollover (12 Dec), the other date-dependent screens: Post a game's date strip, Home's "Free times today", and a
 * coach's next 7 days. Courts is in dateRollover.test.tsx; the club page in dateWindowExpiry.test.tsx.
 */
jest.mock("../components/NameSheet", () => ({ useNameGate: () => ({ check: () => true, sheet: null }) }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { getUser: jest.fn(), onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({}) }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("../lib/online", () => ({ useOnline: () => true }));
jest.mock("../lib/gameActions", () => ({ ...jest.requireActual("../lib/gameActions"), GAME_WRITES_AVAILABLE: true }));
jest.mock("../lib/authRecovery", () => ({ recoverFromAuthFailure: jest.fn(async () => {}), trackPath: jest.fn() }));
jest.mock("../lib/postGame", () => ({ ...jest.requireActual("../lib/postGame"), usePostGame: () => ({ post: jest.fn(), check: jest.fn(async () => ({ kind: "none" })), busy: false }), POST_TOKEN_AVAILABLE: true }));

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";
import { AppState } from "react-native";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import PostGame from "../app/games/post";
import { useOnNewDay, useToday } from "../lib/days";
import { useCoachWeek } from "../lib/coaches";

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const CLUBS = [{ id: "c1", name: "Batroun Padel & Tennis Club", town: "Batroun", timezone: "Asia/Beirut", openTime: "00:00:00", closeTime: "23:59:00", slotMinutes: 30, sports: ["padel"] }];
let appState: jest.SpyInstance;
const listeners: ((s: string) => void)[] = [];
beforeEach(() => {
  listeners.length = 0;
  appState = jest.spyOn(AppState, "addEventListener").mockImplementation(((_e: string, cb: (s: string) => void) => { listeners.push(cb); return { remove: () => {} }; }) as never);
});
afterEach(() => { appState.mockRestore(); jest.useRealTimers(); });
const minute = async () => { await act(async () => { jest.advanceTimersByTime(60_000); }); };

describe("Post a game", () => {
  const show = async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, staleTime: Infinity, retry: false } } });
    const far = Date.now() + 864e5;
    qc.setQueryData(["post-clubs"], CLUBS, { updatedAt: far });
    qc.setQueryData(["post-bookings", "me"], [], { updatedAt: far });
    await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}><PostGame /></QueryClientProvider></SafeAreaProvider>);
    await fireEvent.press(screen.getByTestId("club-c1"));
  };
  const strip = () => screen.getAllByLabelText(/^(Today, )?(Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d+ \w+$/).map((e) => e.props.accessibilityLabel as string);
  const selectedDay = () => screen.getAllByLabelText(/^(Today, )?(Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d+ \w+$/).find((e) => e.props.accessibilityState?.selected)?.props.accessibilityLabel;

  it("P1 open across midnight: Today moves to the 12th, a chosen day that passed goes to today and its time is cleared", async () => {
    jest.useFakeTimers({ now: new Date("2026-12-11T18:00:00Z"), doNotFake: ["queueMicrotask", "nextTick"] });   // 20:00 Beirut
    await show();
    expect(strip()[0]).toBe("Today, Fri 11 December");
    expect(selectedDay()).toBe("Today, Fri 11 December");
    await fireEvent.press(screen.getByText("22:00"));
    expect(screen.getByRole("button", { name: "22:00", selected: true })).toBeTruthy();
    jest.setSystemTime(new Date("2026-12-11T21:59:30Z"));
    await minute();
    expect(strip()[0]).toBe("Today, Sat 12 December");
    expect(selectedDay()).toBe("Today, Sat 12 December");
    expect(screen.queryByLabelText("Fri 11 December")).toBeNull();
    expect(screen.queryByRole("button", { name: "22:00", selected: true })).toBeNull();   // the time is cleared, not carried to the 12th
  });
  it("P2 a later day the player chose stays across midnight", async () => {
    jest.useFakeTimers({ now: new Date("2026-12-11T21:59:30Z"), doNotFake: ["queueMicrotask", "nextTick"] });
    await show();
    await fireEvent.press(screen.getByLabelText("Tue 15 December"));
    await minute();
    expect(strip()[0]).toBe("Today, Sat 12 December");
    expect(selectedDay()).toBe("Tue 15 December");
  });
});

describe("Home and a coach's week", () => {
  it("H1 useOnNewDay runs once per new day, not on the first read nor while the day stays the same", async () => {
    jest.useFakeTimers({ now: new Date("2026-12-11T21:58:30Z") });
    const fn = jest.fn();
    await renderHook(() => { const t = useToday("Asia/Beirut"); useOnNewDay(t, fn); return t; });
    await minute();
    expect(fn).not.toHaveBeenCalled();                                // 23:59:30
    await minute();                                                   // 00:00:30
    expect(fn).toHaveBeenCalledTimes(1);
    await minute(); await minute();
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it("H2 Home reads today with useToday and re-reads the clubs' next free times when the day changes", () => {
    const src = readFileSync(join(__dirname, "../app/(tabs)/index.tsx"), "utf8");
    expect(src).toMatch(/const today = useToday\(BEIRUT\);/);
    expect(src).toMatch(/useOnNewDay\(today, \(\) => \{ void slots\.refetch\(\); if \(userId\) void games\.refetch\(\); \}\);/);
    expect(src).not.toMatch(/todayIn\(/);
  });
  it("H4 Find a game reads today with useToday and re-reads the board when the day changes", () => {
    const src = readFileSync(join(__dirname, "../components/game/FindAGameScreen.tsx"), "utf8");
    expect(src).toMatch(/const today = useToday\(BEIRUT\);/);
    expect(src).toMatch(/useOnNewDay\(today, \(\) => \{ void board\.refetch\(\); \}\);/);
  });
  it("H3 a coach's next 7 days start again from the new day at midnight (a new read, keyed by the day)", async () => {
    jest.useFakeTimers({ now: new Date("2026-12-11T21:59:30Z"), doNotFake: ["queueMicrotask", "nextTick"] });
    const rpc = supabase.rpc as jest.Mock;
    const froms: string[] = [];
    rpc.mockReset().mockImplementation(async (_fn: string, a: { p_from?: string; p_start?: string; p_date?: string }) => { froms.push(JSON.stringify(a)); return { data: [], error: null }; });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    await renderHook(() => useCoachWeek("coach1", { id: "c1", timezone: "Asia/Beirut" } as never, { signedIn: true }), { wrapper });
    await act(async () => { jest.advanceTimersByTime(10); });
    expect(froms.some((f) => f.includes("2026-12-11"))).toBe(true);
    await minute();
    expect(froms.some((f) => f.includes("2026-12-12"))).toBe(true);
  });
});
