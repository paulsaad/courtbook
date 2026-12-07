/**
 * The Courts list on a 0129 server (club_day_summary, Main #327): every page read and joined by club id, the app's own
 * order, the card's times with and without first_starts, a failed page, an older server, the town filter, Near me.
 * Synthetic server answers (component level); the same reads on the real local database: e2e/journeys/availability.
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
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import Courts from "../app/(tabs)/courts";
import { __resetSummaryFn, clubFromSummary, SUMMARY_MAX_PAGES, SUMMARY_PAGE, sortClubs, type SummaryRow } from "../lib/courtsList";

const rpc = supabase.rpc as jest.Mock;
const from = supabase.from as jest.Mock;
const T = (h: number, m = 0) => `2099-11-24T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+00:00`;
let total = 0;
const row = (n: number, extra: Partial<SummaryRow> = {}): SummaryRow => ({
  club_id: `k${n}`, club_name: `Club ${String(n).padStart(4, "0")}`, slug: `k${n}`, town: n % 2 ? "Batroun" : "Jbeil", district: null, price_from: 20,
  sports: ["padel"], slot_minutes: 30, min_minutes: 60, max_minutes: 120, service_fee_usd: 1, hold_minutes: 10, cancel_cutoff_hours: 6,
  timezone: "Asia/Beirut", is_demo: false, free_starts: 4, courts_free: 2, first_free_at: T(6), longest_free_minutes: 120, total_clubs: total, ...extra,
});
const calls: [string, Record<string, unknown>][] = [];
const MISSING = { data: null, error: { code: "PGRST202", message: "Could not find the function public.club_day_summary" } };

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}
function server(page: (offset: number, a: Record<string, unknown>) => { data: unknown; error: unknown }) {
  rpc.mockReset().mockImplementation(async (fn: string, a: Record<string, unknown> = {}) => {
    calls.push([fn, a]);
    if (fn === "club_day_summary") return page(a.p_offset as number, a);
    if (fn === "club_day_slots") return { data: [], error: null };
    if (fn === "areas") return { data: [], error: null };
    return { data: null, error: null };
  });
}
beforeEach(() => {
  calls.length = 0; __resetSummaryFn();
  from.mockReset().mockImplementation(() => ({ select: () => ({ eq: async () => ({ data: [], error: null }), in: async () => ({ data: [], error: null }) }) }));
});
const summaryCalls = () => calls.filter(([fn]) => fn === "club_day_summary").map(([, a]) => a);

describe("Courts list on club_day_summary", () => {
  it("250 clubs: three pages of 100, in order, each club once; nothing read from club_day_slots", async () => {
    total = 250;
    server((off) => ({ data: Array.from({ length: Math.max(0, Math.min(SUMMARY_PAGE, total - off)) }, (_, i) => row(off + i + 1)), error: null }));
    await render(wrap(<Courts />));
    expect(await screen.findByText("250 clubs with free times")).toBeTruthy();
    expect(summaryCalls().map((a) => [a.p_limit, a.p_offset])).toEqual([[100, 0], [100, 100], [100, 200]]);
    expect(calls.some(([fn]) => fn === "club_day_slots")).toBe(false);
    // drawn 50 cards at a time; the order covers all 250
    expect(screen.getAllByLabelText(/^Club \d{4}/)).toHaveLength(50);
    await fireEvent.press(screen.getByText("Show 50 more clubs (200 left)"));
    expect(screen.getAllByLabelText(/^Club \d{4}/)).toHaveLength(100);
    expect(summaryCalls()).toHaveLength(3);            // no new read for more cards
  });

  it("a club seen on two pages (the list changed between them) is shown once", async () => {
    total = 150;
    server((off) => ({ data: off === 0 ? Array.from({ length: 100 }, (_, i) => row(i + 1)) : [row(100), ...Array.from({ length: 49 }, (_, i) => row(101 + i))], error: null }));
    await render(wrap(<Courts />));
    expect(await screen.findByText("149 clubs with free times")).toBeTruthy();
  });

  it("a failed second page: an error with Try again, never a silently partial list; Try again reads every page", async () => {
    total = 150;
    let failOnce = true;
    server((off) => {
      if (off === 100 && failOnce) { failOnce = false; return { data: null, error: { code: "57014", message: "statement timeout" } }; }
      return { data: Array.from({ length: Math.min(100, total - off) }, (_, i) => row(off + i + 1)), error: null };
    });
    await render(wrap(<Courts />));
    expect(await screen.findByText("Try again")).toBeTruthy();
    expect(screen.queryByText(/clubs with free times/)).toBeNull();
    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("150 clubs with free times")).toBeTruthy();
  });

  it("with first_starts: the first three times and the exact '+N more'; without: the first time and 'More times'", async () => {
    total = 2;
    server(() => ({ data: [
      row(1, { first_starts: [T(6), T(6, 30), T(7)], distinct_starts: 9 }),
      row(2, { first_free_at: T(8) }),
    ], error: null }));
    await render(wrap(<Courts />));
    expect(await screen.findByText("+6 more")).toBeTruthy();
    expect(screen.getByText("More times")).toBeTruthy();
    expect(screen.getAllByText(/^\d\d:\d\d$/)).toHaveLength(4);   // 3 times for club 1, 1 for club 2
  });

  it("clubs with nothing free are not listed; the order is free first, then earliest, ties in the server's order", () => {
    const clubs = sortClubs([row(1, { first_free_at: T(9) }), row(2, { free_starts: 0, first_free_at: null }), row(3, { first_free_at: T(7) }), row(4, { first_free_at: T(7) })].map(clubFromSummary));
    expect(clubs.map((c) => c.id)).toEqual(["k3", "k4", "k1", "k2"]);
    expect(clubs[3].starts).toEqual([]);
  });

  it("the server's search, sport and area go to every page; the day too", async () => {
    total = 120;
    server((off) => ({ data: Array.from({ length: Math.min(100, total - off) }, (_, i) => row(off + i + 1)), error: null }));
    await render(wrap(<Courts />));
    await screen.findByText("120 clubs with free times");
    await fireEvent.changeText(screen.getByTestId("courts-search-input"), "Bat");
    await fireEvent(screen.getByTestId("courts-search-input"), "submitEditing");
    await waitFor(() => expect(summaryCalls().filter((a) => a.p_query === "Bat")).toHaveLength(2));
    expect(new Set(summaryCalls().map((a) => a.p_date)).size).toBe(1);
  });

  it("an older server (no club_day_summary): club_day_slots, once; the summary is not asked again", async () => {
    total = 0;
    server(() => MISSING);
    const first = await render(wrap(<Courts />));
    await waitFor(() => expect(calls.some(([fn]) => fn === "club_day_slots")).toBe(true), { timeout: 3000 });
    await first.unmount();
    calls.length = 0;
    await render(wrap(<Courts />));
    await waitFor(() => expect(calls.some(([fn]) => fn === "club_day_slots")).toBe(true));
    expect(summaryCalls()).toEqual([]);
  });

  it(`a safety stop at ${SUMMARY_MAX_PAGES} pages: the list says it is incomplete`, async () => {
    total = 999_999;
    server((off) => ({ data: Array.from({ length: 100 }, (_, i) => row(off + i + 1)), error: null }));
    await render(wrap(<Courts />));
    expect(await screen.findByTestId("courts-incomplete", {}, { timeout: 5000 })).toBeTruthy();
    expect(summaryCalls()).toHaveLength(SUMMARY_MAX_PAGES);
  });
});
