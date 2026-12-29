/**
 * The Courts list on Main's final 0129 (#339 2eb23f7a: club_day_summary with the keyset cursor p_after, first_starts,
 * start_times, bad_cursor). Synthetic server answers (component and function level); the same reads on the real
 * local database at stage 080c4: e2e/journeys/availability. Mocks prove the app's handling, not the deployed backend.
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
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import Courts from "../app/(tabs)/courts";
import {


  __resetSummaryFn, __setSummaryFn, clubFromSummary, readOrdered, readSummary, SUMMARY_MAX_PAGES, SUMMARY_PAGE, SUMMARY_RESTARTS, SummaryContractError,
  sortClubs, type SummaryRow,
} from "../lib/courtsList";

/** UX 26 Dec: sport, area and search choices sit in the Filters panel; open it (once) before using them. */
const openFilters = async () => {
  const { fireEvent: fe, screen: sc } = jest.requireActual("@testing-library/react-native") as typeof import("@testing-library/react-native");
  if (!sc.queryByTestId("map-filters-panel")) await fe.press(await sc.findByTestId("map-filters-toggle"));
};

const rpc = supabase.rpc as jest.Mock;
const from = supabase.from as jest.Mock;
const T = (h: number, m = 0) => `2099-11-24T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+00:00`;
let total = 0;
const row = (n: number, extra: Partial<SummaryRow> = {}): SummaryRow => ({
  club_id: `k${String(n).padStart(5, "0")}`, club_name: `Club ${String(n).padStart(4, "0")}`, slug: `k${n}`, town: n % 2 ? "Batroun" : "Jbeil", district: null, price_from: 20,
  sports: ["padel"], slot_minutes: 30, min_minutes: 60, max_minutes: 120, service_fee_usd: 1, hold_minutes: 10, cancel_cutoff_hours: 6,
  timezone: "Asia/Beirut", is_demo: false, free_starts: 4, courts_free: 2, first_free_at: T(6), longest_free_minutes: 120, total_clubs: total,
  first_starts: [T(6), T(6, 30), T(7), T(7, 30)], start_times: 4, ...extra,
});
const calls: [string, Record<string, unknown>][] = [];
const MISSING = { data: null, error: { code: "PGRST202", message: "Could not find the function public.club_day_summary(p_after, p_date) in the schema cache" } };
const BAD_CURSOR = { data: null, error: { code: "P0001", message: "bad_cursor" } };
const filters = { p_date: "2099-11-24", p_sport: null, p_governorate: null, p_district: null, p_query: null };

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}
/** A keyset server over the list `clubs()` (re-read on every call, so a test can change it between pages). */
function keyset(clubs: () => SummaryRow[], a: Record<string, unknown>) {
  const all = clubs().map((r) => ({ ...r, total_clubs: clubs().length }));
  let i = 0;
  if (a.p_after != null) { i = all.findIndex((r) => r.club_id === a.p_after) + 1; if (i === 0) return BAD_CURSOR; }
  return { data: all.slice(i, i + (a.p_limit as number)), error: null };
}
/** club_day_order / club_day_summary_for (Main's §5): absent by default (the keyset tests: an earlier 0129). */
let ordered: { order: (a: Record<string, unknown>) => unknown; rows: (a: Record<string, unknown>) => unknown } | null = null;
function server(page: (a: Record<string, unknown>) => { data: unknown; error: unknown } | Promise<{ data: unknown; error: unknown }>) {
  rpc.mockReset().mockImplementation(async (fn: string, a: Record<string, unknown> = {}) => {
    calls.push([fn, a]);
    if (fn === "club_day_order") return ordered ? ordered.order(a) : { data: null, error: { code: "PGRST202", message: "Could not find the function public.club_day_order" } };
    if (fn === "club_day_summary_for") return ordered ? ordered.rows(a) : { data: null, error: { code: "PGRST202", message: "x" } };
    if (fn === "club_day_summary") return page(a);
    if (fn === "club_day_slots") return { data: [], error: null };
    if (fn === "areas") return { data: [], error: null };
    return { data: null, error: null };
  });
}
const many = (n: number) => () => Array.from({ length: n }, (_, i) => row(i + 1));
beforeEach(() => {
  calls.length = 0; __resetSummaryFn(); ordered = null;
  from.mockReset().mockImplementation(() => ({ select: () => ({ eq: async () => ({ data: [], error: null }), in: async () => ({ data: [], error: null }) }) }));
});
const summaryCalls = () => calls.filter(([fn]) => fn === "club_day_summary").map(([, a]) => a);
const forCalls = () => calls.filter(([fn]) => fn === "club_day_summary_for").map(([, a]) => a);
const slotsRead = () => calls.some(([fn]) => fn === "club_day_slots");

describe("Courts list on club_day_summary (keyset pages)", () => {
  it("250 clubs: three pages joined by the cursor, in order, each club once; nothing read from club_day_slots", async () => {
    const list = many(250);
    server((a) => keyset(list, a));
    await render(wrap(<Courts />));
    expect(await screen.findByText("250 clubs with free times")).toBeTruthy();
    expect(summaryCalls().map((a) => [a.p_limit, a.p_after])).toEqual([[100, null], [100, "k00100"], [100, "k00200"]]);
    expect(summaryCalls().every((a) => !("p_offset" in a))).toBe(true);
    expect(slotsRead()).toBe(false);
    expect(screen.getAllByLabelText(/^Club \d{4}/)).toHaveLength(50);
    await fireEvent.press(screen.getByText("Show 50 more clubs (200 left)"));
    expect(screen.getAllByLabelText(/^Club \d{4}/)).toHaveLength(100);
    expect(summaryCalls()).toHaveLength(3);
  });

  it("exactly 100 clubs: total_clubs ends the read after one page; 0 clubs: one read", async () => {
    let list = many(100);
    server((a) => keyset(list, a));
    expect((await readSummary(filters))!.rows).toHaveLength(100);
    expect(summaryCalls()).toHaveLength(1);
    calls.length = 0; list = many(0);
    expect((await readSummary(filters))!.rows).toEqual([]);
    expect(summaryCalls()).toHaveLength(1);
  });

  it("a club seen twice (a duplicate answer) is kept once", async () => {
    total = 150;
    server((a) => ({ data: a.p_after == null ? Array.from({ length: 100 }, (_, i) => row(i + 1, { total_clubs: 150 })) : [row(100, { total_clubs: 150 }), ...Array.from({ length: 49 }, (_, i) => row(101 + i, { total_clubs: 150 }))], error: null }));
    const got = (await readSummary(filters))!;
    expect(got.rows).toHaveLength(149);
    expect(new Set(got.rows.map((r) => r.club_id)).size).toBe(149);
  });

  it("availability changing between pages does not move or lose clubs (the order is by place and name, not by free times)", async () => {
    let n = 0;
    const list = () => Array.from({ length: 230 }, (_, i) => row(i + 1, n > 0 && i < 100 ? { free_starts: 0, first_starts: [], start_times: 0, first_free_at: null } : {}));
    server((a) => { const r = keyset(list, a); n++; return r; });
    const got = (await readSummary(filters))!;
    expect(got.rows.map((r) => r.club_id)).toEqual(many(230)().map((r) => r.club_id));
  });

  it("the cursor's club removed between pages (bad_cursor): read again from the first page, no club missing or twice", async () => {
    let list = many(230);
    let reads = 0;
    server((a) => { reads++; if (reads === 2) list = () => many(230)().filter((r) => r.club_id !== "k00100"); return keyset(list, a); });
    const got = (await readSummary(filters))!;
    expect(got.rows).toHaveLength(229);
    expect(got.rows.some((r) => r.club_id === "k00100")).toBe(false);
    expect(summaryCalls().map((a) => a.p_after)).toEqual([null, "k00100", null, "k00101", "k00201"]);
  });

  it("a club added before the cursor between pages (a different total): read again, so it is not missed", async () => {
    let list = many(150);
    server((a) => { const r = keyset(list, a); if (a.p_after == null && summaryCalls().length === 1) list = () => [row(0), ...many(150)()]; return r; });
    const got = (await readSummary(filters))!;
    expect(got.rows).toHaveLength(151);
    expect(got.rows[0].club_id).toBe("k00000");
  });

  it(`a list that keeps changing: an error after ${SUMMARY_RESTARTS} restarts, never a partial list`, async () => {
    server((a) => (a.p_after == null ? keyset(many(150), a) : BAD_CURSOR));
    await expect(readSummary(filters)).rejects.toBeInstanceOf(SummaryContractError);
    expect(summaryCalls().filter((a) => a.p_after == null)).toHaveLength(SUMMARY_RESTARTS + 1);
  });

  it("a failed second page: an error with Try again, never a silently partial list; Try again reads every page", async () => {
    let failOnce = true;
    server((a) => {
      if (a.p_after != null && failOnce) { failOnce = false; return { data: null, error: { code: "57014", message: "statement timeout" } }; }
      return keyset(many(150), a);
    });
    await render(wrap(<Courts />));
    expect(await screen.findByText("Try again")).toBeTruthy();
    expect(screen.queryByText(/clubs with free times/)).toBeNull();
    expect(slotsRead()).toBe(false);
    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("150 clubs with free times")).toBeTruthy();
  });

  it("the card: the first three of the six times and the exact '+N more' from start_times", async () => {
    server(() => ({ data: [
      row(1, { total_clubs: 2, first_starts: [T(6), T(6, 30), T(7), T(7, 30), T(8), T(8, 30)], start_times: 9 }),
      row(2, { total_clubs: 2, first_starts: [T(8)], start_times: 1 }),
    ], error: null }));
    await render(wrap(<Courts />));
    expect(await screen.findByText("+6 more")).toBeTruthy();
    expect(screen.getAllByText(/^\d\d:\d\d$/)).toHaveLength(4);
    expect(clubFromSummary(row(1, { first_starts: [T(6), T(7), T(8), T(9), T(10), T(11)], start_times: 6 })).starts).toHaveLength(3);
  });

  it("clubs with nothing free are not listed; the order is free first, then earliest, ties in the server's order", () => {
    const clubs = sortClubs([row(1, { first_starts: [T(9)] }), row(2, { free_starts: 0, first_starts: [], start_times: 0, first_free_at: null }), row(3, { first_starts: [T(7)] }), row(4, { first_starts: [T(7)] })].map(clubFromSummary));
    expect(clubs.map((c) => c.id)).toEqual(["k00003", "k00004", "k00001", "k00002"]);
    expect(clubs[3].starts).toEqual([]);
    expect(clubs[3].startCount).toBe(0);
  });

  it("the server's search, sport and area go to every page; the day too", async () => {
    server((a) => keyset(many(120), a));
    await render(wrap(<Courts />));
    await screen.findByText("120 clubs with free times");
    await openFilters();
    await fireEvent.changeText(screen.getByTestId("courts-search-input"), "Bat");
    await fireEvent(screen.getByTestId("courts-search-input"), "submitEditing");
    await waitFor(() => expect(summaryCalls().filter((a) => a.p_query === "Bat")).toHaveLength(2));
    expect(new Set(summaryCalls().map((a) => a.p_date)).size).toBe(1);
  });

  it("a filter changed while pages are being read: the old read stops at its next page, its result is never shown", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    server(async (a) => {
      if (a.p_query == null && a.p_after != null) await gate;      // the unfiltered read waits on its second page
      return keyset(a.p_query === "Bat" ? () => many(3)() : many(150), a);
    });
    await render(wrap(<Courts />));
    await waitFor(() => expect(summaryCalls().length).toBe(2));
    await openFilters();
    await fireEvent.changeText(screen.getByTestId("courts-search-input"), "Bat");
    await fireEvent(screen.getByTestId("courts-search-input"), "submitEditing");
    expect(await screen.findByText("3 clubs with free times")).toBeTruthy();
    await act(async () => { release(); await gate; });
    expect(screen.queryByText("150 clubs with free times")).toBeNull();
    expect(summaryCalls().filter((a) => a.p_query == null)).toHaveLength(2);   // no third unfiltered page
  });

  it("an aborted read (date or filter changed) stops before its next page", async () => {
    const ctl = new AbortController();
    server((a) => { if (a.p_after != null) ctl.abort(); return keyset(many(350), a); });
    await expect(readSummary(filters, ctl.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(summaryCalls()).toHaveLength(2);
  });

  it("an older server (no club_day_summary at all): club_day_slots, decided once; the summary is not asked again", async () => {
    server(() => MISSING);
    const first = await render(wrap(<Courts />));
    await waitFor(() => expect(slotsRead()).toBe(true), { timeout: 3000 });
    expect(summaryCalls()).toHaveLength(2);                  // the read, and one probe without the new parameters
    await first.unmount();
    calls.length = 0;
    await render(wrap(<Courts />));
    await waitFor(() => expect(slotsRead()).toBe(true));
    expect(summaryCalls()).toEqual([]);
  });

  it("a server with a club_day_summary that is not this contract (no p_after): an error, not the legacy read", async () => {
    server((a) => ("p_after" in a ? MISSING : { data: [row(1)], error: null }));
    await expect(readSummary(filters)).rejects.toBeInstanceOf(SummaryContractError);
    await render(wrap(<Courts />));
    expect(await screen.findByText("Try again")).toBeTruthy();
    expect(slotsRead()).toBe(false);
  });

  it("rows without first_starts / start_times (an older 0129): a contract error, not a guess", async () => {
    const { first_starts: _f, start_times: _s, ...old } = row(1, { total_clubs: 1 });
    server(() => ({ data: [old], error: null }));
    await expect(readSummary(filters)).rejects.toBeInstanceOf(SummaryContractError);
  });

  it("once the summary has been seen, a later 'function not found' is an error: never the expensive legacy read", async () => {
    __setSummaryFn(true);
    server(() => MISSING);
    await render(wrap(<Courts />));
    expect(await screen.findByText("Try again")).toBeTruthy();
    expect(slotsRead()).toBe(false);
    expect(summaryCalls()).toHaveLength(1);
  });

  it("a timeout or lost connection on the first page: an error with Try again, not the legacy read", async () => {
    server(() => ({ data: null, error: { code: "", message: "TypeError: Network request failed" } }));
    await render(wrap(<Courts />));
    expect(await screen.findByText("Try again")).toBeTruthy();
    expect(slotsRead()).toBe(false);
  });

  it(`a safety stop at ${SUMMARY_MAX_PAGES} pages: the list says it is incomplete`, async () => {
    const big = many(SUMMARY_PAGE * SUMMARY_MAX_PAGES + 5)();
    server((a) => keyset(() => big, a));
    await render(wrap(<Courts />));
    expect(await screen.findByTestId("courts-incomplete", {}, { timeout: 15000 })).toBeTruthy();
    expect(summaryCalls()).toHaveLength(SUMMARY_MAX_PAGES);
  }, 30000);
});

describe("Main's final 0129 (§5, d12d4d31): one frozen listing (club_day_order), rows for the next ids (club_day_summary_for)", () => {
  /** A server whose listing is `list()` when the order is read and `now()` when each page is read. */
  function snapshot(list: () => SummaryRow[], now: () => SummaryRow[] = list) {
    ordered = {
      order: () => ({ data: [{ ids: list().map((r) => r.club_id), total: list().length, as_of: "t" }], error: null }),
      rows: (a) => { const ids = a.p_ids as string[]; if (ids.length > 100) return { data: null, error: { code: "P0001", message: "bad_ids" } };
        const m = new Map(now().map((r) => [r.club_id, { ...r, total_clubs: null }])); return { data: ids.filter((i) => m.has(i)).map((i) => m.get(i)), error: null }; },
    };
    server(() => { throw new Error("the keyset summary must not be read when the listing exists"); });
  }
  it("250 clubs: the order once, then three pages of ids (≤ 100 each), in the listing's order; no keyset or legacy read", async () => {
    snapshot(many(250));
    await render(wrap(<Courts />));
    expect(await screen.findByText("250 clubs with free times")).toBeTruthy();
    expect(calls.filter(([fn]) => fn === "club_day_order")).toHaveLength(1);
    expect(forCalls().map((a) => (a.p_ids as string[]).length)).toEqual([100, 100, 50]);
    expect(summaryCalls()).toEqual([]);
    expect(slotsRead()).toBe(false);
  });
  it("a club renamed (moving in the order) while the pages are read keeps its place: nothing skipped or repeated", async () => {
    const base = many(230)();
    let pages = 0;
    snapshot(() => base, () => (pages++ > 0 ? base.map((r) => (r.club_id === "k00050" ? { ...r, club_name: "AAA Renamed" } : r)) : base));
    const got = (await readOrdered(filters))!;
    expect(got.rows.map((r) => r.club_id)).toEqual(base.map((r) => r.club_id));
    expect(new Set(got.rows.map((r) => r.club_id)).size).toBe(230);
  });
  it("a club unpublished meanwhile is left out of its page; one added meanwhile is in the next listing", async () => {
    const base = many(150)();
    snapshot(() => base, () => [row(999), ...base.filter((r) => r.club_id !== "k00120")]);
    const got = (await readOrdered(filters))!;
    expect(got.rows).toHaveLength(149);
    expect(got.rows.some((r) => r.club_id === "k00120" || r.club_id === "k00999")).toBe(false);
  });
  it("a failed page fails the whole read (never a partial list); the summary_for function missing beside the order is a contract error", async () => {
    snapshot(many(150));
    const rows = ordered!.rows;
    let n = 0;
    ordered!.rows = (a) => (n++ === 1 ? { data: null, error: { code: "57014", message: "statement timeout" } } : rows(a));
    await expect(readOrdered(filters)).rejects.toMatchObject({ code: "57014" });
    ordered!.rows = () => ({ data: null, error: { code: "PGRST202", message: "x" } });
    await expect(readOrdered(filters)).rejects.toBeInstanceOf(SummaryContractError);
  });
  it("a malformed order is a contract error; a server without club_day_order (earlier 0129) uses the keyset pages", async () => {
    ordered = { order: () => ({ data: [{ ids: "k1", total: 1 }], error: null }), rows: () => ({ data: [], error: null }) };
    await expect(readOrdered(filters)).rejects.toBeInstanceOf(SummaryContractError);
    ordered = null;
    server((a) => keyset(many(120), a));
    expect(await readOrdered(filters)).toBeNull();
    await render(wrap(<Courts />));
    expect(await screen.findByText("120 clubs with free times")).toBeTruthy();
    expect(summaryCalls().length).toBe(2);
  });
  it("past 2,000 clubs: only the first 2,000 are read and the list says it is incomplete", async () => {
    const big = many(SUMMARY_PAGE * SUMMARY_MAX_PAGES + 5)();
    snapshot(() => big);
    const got = (await readOrdered(filters))!;
    expect(got.incomplete).toBe(true);
    expect(got.rows).toHaveLength(SUMMARY_PAGE * SUMMARY_MAX_PAGES);
  });
});
