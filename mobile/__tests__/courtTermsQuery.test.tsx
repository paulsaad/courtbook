// useCourtTerms: the Bookings list's payment words come from each booking's OWN payment record (review of #234, 5 Dec),
// never from the club's current payment mode. A failed payments read makes no payment claim.
const mockFrom = jest.fn();
jest.mock("../lib/supabase", () => ({ supabase: { from: (t: string) => mockFrom(t) } }));
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react-native";
import React from "react";
import { useCourtTerms } from "../lib/bookings";

const table = (result: { data: unknown; error: unknown }, seen: string[]) => ({
  select: (cols: string) => { seen.push(cols); return { in: async () => result }; },
});

const clients = new Map<unknown, QueryClient>();
const qcOf = (h: unknown) => clients.get(h)!;

async function run(payments: { data: unknown; error: unknown }) {
  const seen: string[] = [];
  mockFrom.mockImplementation((t: string) => t === "bookings"
    ? table({ data: [
        { id: "a", price_usd: "30", fee_usd: 0, clubs: { cancel_cutoff_hours: 6 } },
        { id: "f", price_usd: 25, fee_usd: 1, clubs: { cancel_cutoff_hours: 6 } },
        { id: "o", price_usd: 40, fee_usd: 0, clubs: { cancel_cutoff_hours: 6 } },
        { id: "z", price_usd: 20, fee_usd: 0, clubs: { cancel_cutoff_hours: 6 } },
      ], error: null }, seen)
    : table(payments, seen));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  const hook = await renderHook(() => useCourtTerms(["a", "f", "o", "z"]), { wrapper });
  clients.set(hook, qc);
  return { seen, hook };
}

it("no record = at the club; fee_only = fee online; another record (or one without kind, pre-0105) = paid in the app; club mode is not read", async () => {
  const { seen, hook } = await run({ data: [{ booking_id: "f", kind: "fee_only", status: "paid" }, { booking_id: "o" }, { booking_id: "z", kind: "fee_only", status: "paid" }], error: null });
  await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
  expect(hook.result.current.data).toEqual({
    a: { price: 30, cutoffHours: 6, pay: "at_club" },
    f: { price: 25, cutoffHours: 6, pay: "fee_only" },
    o: { price: 40, cutoffHours: 6, pay: "online" },
    z: { price: 20, cutoffHours: 6, pay: "at_club" }, // fee_only with a $0 fee: nothing kept
  });
  expect(seen.join(" ")).not.toMatch(/payment_mode/);
});

it("a fee_only record is not proof of payment: pending, failed, expired, refund_due, refunded or an unknown status make no fee claim", async () => {
  for (const status of ["pending", "failed", "expired", "refund_due", "refunded", "something_new", undefined]) {
    const { hook } = await run({ data: [{ booking_id: "f", kind: "fee_only", status }], error: null });
    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
    expect(hook.result.current.data?.f.pay).toBe("fee_unsettled");
  }
});

it("the terms live under the agenda key, so every agenda refresh (payment, cancel, reserve) refreshes them", async () => {
  const { hook } = await run({ data: [], error: null });
  await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
  mockFrom.mockClear();
  await qcOf(hook).invalidateQueries({ queryKey: ["my-agenda"] });
  await waitFor(() => expect(mockFrom).toHaveBeenCalledWith("payments"));
});

it("payments read fails: every line is 'unknown' (no payment claim)", async () => {
  const { hook } = await run({ data: null, error: { message: "denied" } });
  await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
  for (const id of ["a", "f", "o", "z"]) expect(hook.result.current.data?.[id].pay).toBe("unknown");
});
