/**
 * Date rollover (device test 12 Dec, Galaxy A17 and iPhone 11: Courts showed "Today 11" on the 12th until the app was
 * closed and reopened). Courts memoised its date strip once and set its selected day once. Now the strip follows
 * useToday (midnight while open, the return to the foreground), a selected day that has passed moves to today, and a
 * later day the player chose stays. Beirut time decides, whatever the phone's own time zone.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn(), navigate: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/courts", useLocalSearchParams: () => ({}), useFocusEffect: jest.fn() }));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}), notificationAsync: jest.fn(async () => {}), NotificationFeedbackType: { Success: "success" } }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-out" }) }));
jest.mock("expo-location", () => ({
  Accuracy: { Low: 2 },
  getForegroundPermissionsAsync: async () => ({ status: "undetermined", canAskAgain: true }),
  requestForegroundPermissionsAsync: async () => ({ status: "undetermined", canAskAgain: true }),
  getCurrentPositionAsync: async () => ({ coords: { latitude: 33.8886, longitude: 35.4955 } }),
  hasServicesEnabledAsync: async () => true,
}));
jest.mock("expo-secure-store", () => ({ getItemAsync: async () => null, setItemAsync: async () => {} }));

import type { ReactNode } from "react";
import { AppState } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import Courts from "../app/(tabs)/courts";
import { __setSummaryFn } from "../lib/courtsList";
import { todayIn } from "@shared/time";

const rpc = supabase.rpc as jest.Mock, from = supabase.from as jest.Mock;
const asked: string[] = [];
let slow: Record<string, number> = {};
// one club per date, named after it, so a late answer for another day is visible if it were ever shown
const slot = (date: string) => ({ club_id: `c-${date}`, club_name: `Club of ${date}`, slug: `c-${date}`, town: null, district: null, price_from: null, sports: ["padel"], slot_minutes: 30, min_minutes: 60, max_minutes: 120,
  service_fee_usd: 1, hold_minutes: 10, cancel_cutoff_hours: 6, timezone: "Asia/Beirut", court_id: `c-${date}-k`, court_name: "Court 1", court_sport: "padel", start_at: `${date}T18:00:00Z`, free_minutes: 120, is_demo: false });
const listeners: ((s: string) => void)[] = [];
let appState: jest.SpyInstance;
const ORIGINAL_TZ = process.env.TZ;

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}
beforeEach(() => {
  __setSummaryFn(false);
  asked.length = 0; slow = {}; listeners.length = 0;
  appState = jest.spyOn(AppState, "addEventListener").mockImplementation(((_e: string, cb: (s: string) => void) => { listeners.push(cb); return { remove: () => {} }; }) as never);
  rpc.mockReset().mockImplementation(async (fn: string, a?: { p_date?: string }) => {
    if (fn === "club_day_slots") {
      asked.push(a!.p_date!);
      if (slow[a!.p_date!]) await new Promise((r) => setTimeout(r, slow[a!.p_date!]));
      return { data: [slot(a!.p_date!)], error: null };
    }
    if (fn === "areas") return { data: [], error: null };
    return { data: null, error: null };
  });
  from.mockReset().mockImplementation(() => ({ select: () => ({ eq: async () => ({ data: [], error: null }), in: async () => ({ data: [], error: null }) }) }));
});
afterEach(() => { appState.mockRestore(); jest.useRealTimers(); process.env.TZ = ORIGINAL_TZ; });

const selected = () => screen.getAllByTestId(/^day-\d{4}-\d{2}-\d{2}$/).filter((e) => e.props.accessibilityState?.selected).map((e) => e.props.testID.slice(4));
const first = () => screen.getAllByTestId(/^day-\d{4}-\d{2}-\d{2}$/)[0].props.testID.slice(4);
const todayLabel = () => screen.getAllByTestId(/^day-\d{4}-\d{2}-\d{2}$/)[0].props.accessibilityLabel as string;
const minute = async () => { await act(async () => { jest.advanceTimersByTime(60_000); }); };
const open = async (iso: string) => { jest.useFakeTimers({ now: new Date(iso), doNotFake: ["queueMicrotask", "nextTick"] }); await render(wrap(<Courts />)); await act(async () => { jest.advanceTimersByTime(10); }); };

describe("Courts follows the day", () => {
  it("R1 open across midnight (23:59:30 Beirut): within a minute Today and the selection move to the 12th; the 12th is read", async () => {
    await open("2026-12-11T21:59:30Z");
    expect([first(), selected()[0]]).toEqual(["2026-12-11", "2026-12-11"]);
    expect(todayLabel()).toMatch(/^Today, Fri 11 December/);
    await minute();
    expect([first(), selected()[0]]).toEqual(["2026-12-12", "2026-12-12"]);
    expect(todayLabel()).toMatch(/^Today, Sat 12 December/);
    expect(screen.queryByTestId("day-2026-12-11")).toBeNull();          // the past day is no longer offered
    expect(screen.getByTestId("day-2026-12-26")).toBeTruthy();          // the window's end moved on too (15 days)
    expect(asked).toContain("2026-12-12");
    expect(await screen.findByText("Club of 2026-12-12")).toBeTruthy();
  });
  it("R2 a later day the player chose stays across midnight", async () => {
    await open("2026-12-11T21:59:30Z");
    await act(async () => { fireEvent.press(screen.getByTestId("day-2026-12-15")); });
    await minute();
    expect([first(), selected()[0]]).toEqual(["2026-12-12", "2026-12-15"]);
  });
  it("R3 left in the background overnight: on return to the foreground, today and the selection move on at once", async () => {
    await open("2026-12-11T20:00:00Z");
    jest.setSystemTime(new Date("2026-12-12T07:00:00Z"));             // timers do not run in the background
    await act(async () => { listeners.forEach((l) => l("active")); });
    expect([first(), selected()[0]]).toEqual(["2026-12-12", "2026-12-12"]);
  });
  it("R4 month and year end: 31 December → 1 January 2027; the strip reaches 15 January", async () => {
    await open("2026-12-31T21:59:30Z");
    await minute();
    expect([first(), selected()[0]]).toEqual(["2027-01-01", "2027-01-01"]);
    expect(screen.getByTestId("day-2027-01-15")).toBeTruthy();
  });
  it("R5 Beirut summer time starts (29 March 2026, 00:00 → 01:00): the day changes at Beirut midnight", async () => {
    await open("2026-03-28T21:59:30Z");                                 // 23:59:30 winter time
    expect(first()).toBe("2026-03-28");
    await minute();                                                     // 01:00:30 summer time, 29 March
    expect([first(), selected()[0]]).toEqual(["2026-03-29", "2026-03-29"]);
  });
  it("R6 Beirut summer time ends (25 October 2026, 00:00 → 23:00 on the 24th): the day changes once, at the second midnight", async () => {
    await open("2026-10-24T20:59:30Z");                                 // 23:59:30 summer time, 24 October
    await minute();                                                     // 23:00:30 winter time: still the 24th
    expect(first()).toBe("2026-10-24");
    jest.setSystemTime(new Date("2026-10-24T21:59:30Z"));
    await minute();                                                     // 00:00:30, 25 October
    expect([first(), selected()[0]]).toEqual(["2026-10-25", "2026-10-25"]);
  });
  it.each(["America/Los_Angeles", "Europe/Stockholm", "Pacific/Kiritimati", "UTC"])("R7 the phone set to %s: Beirut's day decides, and it moves at Beirut midnight", async (tz) => {
    process.env.TZ = tz;
    await open("2026-12-11T21:59:30Z");
    expect(first()).toBe("2026-12-11");
    await minute();
    expect(first()).toBe("2026-12-12");
  });
  it("R8 a slow answer for the old day, arriving after midnight, is never shown for the new day", async () => {
    slow = { "2026-12-11": 120_000 };                                   // the 11th's answer takes 2 minutes
    await open("2026-12-11T21:59:30Z");
    await minute();                                                     // midnight passes while it is out
    expect(selected()[0]).toBe("2026-12-12");
    await act(async () => { jest.advanceTimersByTime(120_000); });      // the late answer for the 11th arrives
    expect(await screen.findByText("Club of 2026-12-12")).toBeTruthy();
    expect(screen.queryByText("Club of 2026-12-11")).toBeNull();
  });
  it("R9 the minute check is cheap: no new read while the day has not changed", async () => {
    await open("2026-12-11T10:00:00Z");
    const n = asked.length;
    await minute(); await minute(); await minute();
    expect(asked.length).toBe(n);
    expect(todayIn("Asia/Beirut")).toBe("2026-12-11");
  });
});
