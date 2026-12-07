/** Contract tests for one club's slots (lib/queries.ts useClubDaySlots) with synthetic server answers:
 *  a server with p_club, an older server without it, a broken answer, and a real failure. */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn() } }));
import type { ReactNode } from "react";
import { renderHook, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import { CLUB_SLOTS_CONTRACT, __resetClubParam, useClubDaySlots } from "../lib/queries";

const rpc = supabase.rpc as jest.Mock;
const row = (club: string, court: string) => ({ club_id: club, club_name: club === "k1" ? "Batroun Padel" : "Other", court_id: court, start_at: "2026-12-08T16:00:00Z", free_minutes: 90 });
const info = { isFetched: true, isError: false, data: { club: { name: "Batroun Padel" } } };
const MISSING = { data: null, error: { code: "PGRST202", message: "Could not find the function public.club_day_slots(p_club, p_date, ...)" } };
const run = async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  const { result } = await renderHook(() => useClubDaySlots("k1", "2026-12-08", "padel", info), { wrapper });
  await waitFor(() => expect(result.current.isSuccess || result.current.isError).toBe(true));
  return result.current;
};
beforeEach(() => { rpc.mockReset(); __resetClubParam(); });

it("server with p_club: one call for this club only; the rows are shown", async () => {
  rpc.mockResolvedValue({ data: [row("k1", "c1"), row("k1", "c2")], error: null });
  const r = await run();
  expect(r.data).toHaveLength(2);
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc.mock.calls[0][1]).toEqual({ p_date: "2026-12-08", p_sport: "padel", p_governorate: null, p_district: null, p_query: null, p_club: "k1" });
});
it("older server (no p_club): narrows by the club's name, keeps only this club's rows, and doesn't ask with p_club again", async () => {
  rpc.mockImplementation(async (_fn: string, a: { p_club?: string }) => (a.p_club ? MISSING : { data: [row("k1", "c1"), row("k2", "x1")], error: null }));
  const r = await run();
  expect(r.data!.map((x) => x.court_id)).toEqual(["c1"]);
  expect(rpc.mock.calls[1][1]).toMatchObject({ p_query: "Batroun Padel" });
  expect(rpc.mock.calls[1][1]).not.toHaveProperty("p_club");
  rpc.mockClear();
  await run();
  expect(rpc.mock.calls.every((c) => !("p_club" in c[1]))).toBe(true);
});
it("a p_club answer holding another club's row is a broken answer: an error, nothing shown", async () => {
  rpc.mockResolvedValue({ data: [row("k1", "c1"), row("k2", "x1")], error: null });
  const r = await run();
  expect(r.isError).toBe(true);
  expect((r.error as Error).message).toBe(CLUB_SLOTS_CONTRACT);
  expect(r.data).toBeUndefined();
});
it("a real failure (not a missing function) is an error; no silent fallback to another read", async () => {
  rpc.mockResolvedValue({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } });
  const r = await run();
  expect(r.isError).toBe(true);
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("older server and the club's name not read yet: never every club's slots; waits for the name, then narrows", async () => {
  rpc.mockImplementation(async (_fn: string, a: { p_club?: string; p_query?: string }) => (a.p_club ? MISSING : { data: [row("k1", "c1")], error: null }));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  let inf: Parameters<typeof useClubDaySlots>[3] = { isFetched: false, isError: false };
  const { result, rerender } = await renderHook(() => useClubDaySlots("k1", "2026-12-08", "padel", inf), { wrapper });
  await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
  expect(rpc.mock.calls.some((c) => !("p_club" in c[1]) && c[1].p_query == null)).toBe(false);   // no unnarrowed read
  inf = info;
  await rerender({});
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(rpc.mock.calls[rpc.mock.calls.length - 1][1]).toMatchObject({ p_query: "Batroun Padel" });
});
