// useCourtTerms: the Bookings list's payment words come from each booking's OWN payment record (review of #234, 5 Dec),
// never from the club's current payment mode. 0.8.0 (M1): read through my_bookings_money (CONTRACT-080 §1), owner-only,
// one read; a failed read makes no line at all (never a payment claim).
const mockRpc = jest.fn();
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (fn: string, args: unknown) => mockRpc(fn, args), from: () => { throw new Error("no table reads"); } } }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react-native";
import React from "react";
import { useCourtTerms } from "../lib/bookings";

const clients = new Map<unknown, QueryClient>();
const qcOf = (h: unknown) => clients.get(h)!;
type Pay = { payment_kind?: string | null; payment_status?: string | null };
const row = (id: string, price: unknown, fee: number, pay: Pay = {}) =>
  ({ id, player_id: "me", price_usd: price, fee_usd: fee, cancel_cutoff_hours: 6, payment_kind: null, payment_status: null, ...pay });

async function run(result: { data: unknown; error: unknown }) {
  mockRpc.mockReset();
  mockRpc.mockImplementation(async () => result);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  const hook = await renderHook(() => useCourtTerms(["a", "f", "o", "z"]), { wrapper });
  clients.set(hook, qc);
  return { hook };
}

it("no record = at the club; fee_only = fee online; another record (or one without kind, pre-0105) = paid in the app; club mode is not read", async () => {
  const { hook } = await run({ data: [
    row("a", "30", 0),
    row("f", 25, 1, { payment_kind: "fee_only", payment_status: "paid" }),
    row("o", 40, 0, { payment_kind: "court_and_fee", payment_status: "paid" }),
    row("z", 20, 0, { payment_kind: "fee_only", payment_status: "paid" }),
  ], error: null });
  await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
  expect(hook.result.current.data).toEqual({
    a: { price: 30, cutoffHours: 6, pay: "at_club" },
    f: { price: 25, cutoffHours: 6, pay: "fee_only" },
    o: { price: 40, cutoffHours: 6, pay: "online" },
    z: { price: 20, cutoffHours: 6, pay: "at_club" }, // fee_only with a $0 fee: nothing kept
  });
  expect(mockRpc).toHaveBeenCalledWith("my_bookings_money", { p_ids: ["a", "f", "o", "z"] });
  expect(JSON.stringify(mockRpc.mock.calls)).not.toMatch(/payment_mode/);
});

it("a fee_only record is not proof of payment: pending, failed, expired, refund_due, refunded or an unknown status make no fee claim", async () => {
  // (a payment always has a status: a fee_only row without one is unreadable, see m1OwnerReads)
  for (const status of ["pending", "failed", "expired", "refund_due", "refunded", "something_new"]) {
    const { hook } = await run({ data: [row("f", 25, 1, { payment_kind: "fee_only", payment_status: status })], error: null });
    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
    expect(hook.result.current.data?.f.pay).toBe("fee_unsettled");
  }
});

it("the terms live under the agenda key, so every agenda refresh (payment, cancel, reserve) refreshes them", async () => {
  const { hook } = await run({ data: [], error: null });
  await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
  mockRpc.mockClear();
  await qcOf(hook).invalidateQueries({ queryKey: ["my-agenda"] });
  await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("my_bookings_money", expect.anything()));
});

it("the read fails: no terms at all (no line, so no payment claim)", async () => {
  const { hook } = await run({ data: null, error: { message: "denied" } });
  await waitFor(() => expect(hook.result.current.isError).toBe(true));
  expect(hook.result.current.data).toBeUndefined();
});

it("M1: a row of another player in the answer: refused as a whole, nothing shown", async () => {
  const { hook } = await run({ data: [row("a", 30, 0), { ...row("f", 25, 1), player_id: "someone-else" }], error: null });
  await waitFor(() => expect(hook.result.current.isError).toBe(true));
  expect(hook.result.current.data).toBeUndefined();
});
