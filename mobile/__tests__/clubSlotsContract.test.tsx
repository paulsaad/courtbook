/** Contract tests for one club's slots (lib/queries.ts useClubDaySlots) with synthetic server answers:
 *  a 0129 server (club_slots), an older server without it, a broken answer, a court added since Info, a real failure. */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn() } }));
import type { ReactNode } from "react";
import { renderHook, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import { CLUB_SLOTS_CONTRACT, __resetClubParam, useClubDaySlots, type ClubSlotsInfo } from "../lib/queries";

const rpc = supabase.rpc as jest.Mock;
const AT = "2026-12-08T16:00:00Z";
const slot = (court: string, free = 90) => ({ court_id: court, start_at: AT, free_minutes: free });
const old = (club: string, court: string) => ({ club_id: club, club_name: club === "k1" ? "Batroun Padel" : "Other", court_id: court, court_name: `Court ${court}`, start_at: AT, free_minutes: 90, slot_minutes: 30 });
const CLUB = { name: "Batroun Padel", timezone: "Asia/Beirut", slot_minutes: 30, min_booking_minutes: 60, max_booking_minutes: 120, cancel_cutoff_hours: 24, service_fee_usd: "1.50", is_demo: false, town: { name_en: "Batroun" } };
const COURTS = [{ id: "c1", name: "Court 1", sport: "padel" }, { id: "c2", name: "Court 2", sport: "padel" }];
const info: ClubSlotsInfo = { isFetched: true, isError: false, data: { club: CLUB, courts: COURTS } };
const MISSING = { data: null, error: { code: "PGRST202", message: "Could not find the function public.club_slots(p_club, p_date, p_sport)" } };
const setup = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return { qc, wrapper };
};
const run = async (inf: ClubSlotsInfo = info) => {
  const { qc, wrapper } = setup();
  const { result } = await renderHook(() => useClubDaySlots("k1", "2026-12-08", "padel", inf), { wrapper });
  await waitFor(() => expect(result.current.isSuccess || result.current.isError).toBe(true));
  return { r: result.current, qc };
};
beforeEach(() => { rpc.mockReset(); __resetClubParam(); });

it("0129 server: one club_slots call for this club; rows completed from the club's Info (names, grid, timezone)", async () => {
  rpc.mockResolvedValue({ data: [slot("c1"), slot("c2", 60)], error: null });
  const { r } = await run();
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc.mock.calls[0]).toEqual(["club_slots", { p_club: "k1", p_date: "2026-12-08", p_sport: "padel" }]);
  expect(r.data).toEqual([
    expect.objectContaining({ club_id: "k1", club_name: "Batroun Padel", court_id: "c1", court_name: "Court 1", court_sport: "padel", start_at: AT, free_minutes: 90, slot_minutes: 30, min_minutes: 60, max_minutes: 120, timezone: "Asia/Beirut", cancel_cutoff_hours: 24 }),
    expect.objectContaining({ court_id: "c2", court_name: "Court 2", free_minutes: 60 }),
  ]);
});
it("waits for the club's Info: no slots read before the club and its courts are known", async () => {
  rpc.mockResolvedValue({ data: [slot("c1")], error: null });
  const { wrapper } = setup();
  let inf: ClubSlotsInfo = { isFetched: false, isError: false };
  const { result, rerender } = await renderHook(() => useClubDaySlots("k1", "2026-12-08", "padel", inf), { wrapper });
  await new Promise((r) => setTimeout(r, 30));
  expect(rpc).not.toHaveBeenCalled();
  inf = info;
  await rerender({});
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(rpc).toHaveBeenCalledTimes(1);
});
it("a row for a court that is not one of this club's courts: an error, nothing shown, and Info is read again", async () => {
  rpc.mockResolvedValue({ data: [slot("c1"), slot("x9")], error: null });
  const { r, qc } = await run();
  expect(r.isError).toBe(true);
  expect((r.error as Error).message).toBe(CLUB_SLOTS_CONTRACT);
  expect(r.data).toBeUndefined();
  expect(qc.getQueryCache().findAll().map((q) => q.queryKey[0])).toContain("day-slots");
});
it("older server (no club_slots): narrows club_day_slots by the club's name, keeps only this club's rows, never asks club_slots again", async () => {
  rpc.mockImplementation(async (fn: string) => (fn === "club_slots" ? MISSING : { data: [old("k1", "c1"), old("k2", "x1")], error: null }));
  const { r } = await run();
  expect(r.data!.map((x) => x.court_id)).toEqual(["c1"]);
  expect(rpc.mock.calls[1]).toEqual(["club_day_slots", expect.objectContaining({ p_query: "Batroun Padel" })]);
  rpc.mockClear();
  await run();
  expect(rpc.mock.calls.map((c) => c[0])).toEqual(["club_day_slots"]);
});
it("a real failure (not a missing function) is an error; no silent fallback to another read", async () => {
  rpc.mockResolvedValue({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } });
  const { r } = await run();
  expect(r.isError).toBe(true);
  expect(rpc).toHaveBeenCalledTimes(1);
});
it("0129 server and the club's Info failed: no slots read at all (the page shows the Info error and its retry)", async () => {
  rpc.mockResolvedValue({ data: [slot("c1")], error: null });
  const { wrapper } = setup();
  await renderHook(() => useClubDaySlots("k1", "2026-12-08", "padel", { isFetched: true, isError: true }), { wrapper });
  await new Promise((r) => setTimeout(r, 30));
  expect(rpc).not.toHaveBeenCalled();
});
