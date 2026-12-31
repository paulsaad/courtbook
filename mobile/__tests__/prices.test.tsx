jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { supabase } from "../lib/supabase";
import { __resetBatchQuotes, money, tilePriceLabel, useTilePrices } from "../lib/queries";

const rpc = supabase.rpc as jest.Mock;

describe("money", () => {
  it("drops cents only when there are none", () => {
    expect(money(30)).toBe("$30");
    expect(money(30.5)).toBe("$30.50");
  });
});

describe("tilePriceLabel", () => {
  it("shows one price when every free court costs the same, and 'from' when they differ", () => {
    expect(tilePriceLabel(new Map([["a", { price: 30, error: null }], ["b", { price: 30, error: null }]]))).toBe("$30");
    expect(tilePriceLabel(new Map([["a", { price: 36, error: null }], ["b", { price: 24, error: null }]]))).toBe("from $24");
  });
  it("shows nothing rather than a guess when no price is known", () => {
    expect(tilePriceLabel(undefined)).toBeNull();
    expect(tilePriceLabel(new Map([["a", { price: null, error: "no_price_rule" }]]))).toBeNull();
  });
});

describe("useTilePrices", () => {
  beforeEach(() => { rpc.mockReset(); __resetBatchQuotes(); });
  const MISSING = { data: null, error: { code: "PGRST202", message: "Could not find the function public.quote_prices(p_items)" } };
  const tiles = [
    { start: "2026-11-14T16:00:00.000Z", freeCourts: [{ id: "c1" }, { id: "c3" }] },
    { start: "2026-11-14T16:30:00.000Z", freeCourts: [{ id: "c2" }] },
  ];
  const run = async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = await renderHook(() => useTilePrices("club", 90, tiles), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    return result.current.data!;
  };
  it("with quote_prices: ONE call carrying every (court, start, end); each price and error lands on its own tile", async () => {
    rpc.mockImplementation((fn: string, a: { p_items: { court: string; start: string; end: string }[] }) => Promise.resolve(fn !== "quote_prices" ? { data: null, error: { message: "unexpected" } }
      : { data: a.p_items.map((i) => ({ court_id: i.court, start_at: i.start.replace("Z", "+00:00"), end_at: i.end, price: i.court === "c2" ? null : i.court === "c1" ? "30.00" : 24, error: i.court === "c2" ? "no_price_rule" : null })), error: null }));
    const m = await run();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0][1].p_items).toEqual([
      { court: "c1", start: "2026-11-14T16:00:00.000Z", end: "2026-11-14T17:30:00.000Z" },
      { court: "c3", start: "2026-11-14T16:00:00.000Z", end: "2026-11-14T17:30:00.000Z" },
      { court: "c2", start: "2026-11-14T16:30:00.000Z", end: "2026-11-14T18:00:00.000Z" },
    ]);
    expect(m.get("2026-11-14T16:00:00.000Z")!.get("c1")).toEqual({ price: 30, error: null });
    expect(tilePriceLabel(m.get("2026-11-14T16:00:00.000Z"))).toBe("from $24");
    expect(m.get("2026-11-14T16:30:00.000Z")!.get("c2")).toEqual({ price: null, error: "no_price_rule" });
  });
  it("a batch answer that does not match the items one for one is never used: each tile is priced on its own", async () => {
    rpc.mockImplementation((fn: string, a: { p_court: string }) => Promise.resolve(fn === "quote_prices"
      ? { data: [{ court_id: "c3", start_at: "2026-11-14T16:00:00Z", price: 1, error: null }], error: null }
      : { data: a.p_court === "c1" ? 30 : 24, error: null }));
    const m = await run();
    expect(m.get("2026-11-14T16:00:00.000Z")!.get("c1")).toEqual({ price: 30, error: null });
    expect(rpc.mock.calls.filter((c) => c[0] === "quote_price")).toHaveLength(3);
  });
  it("an older server (no quote_prices): asks once, then prices each tile as before, and does not ask again", async () => {
    rpc.mockImplementation((fn: string, a: { p_court: string; p_start: string; p_end: string }) => Promise.resolve(fn === "quote_prices" ? MISSING
      : a.p_court === "c2" ? { data: null, error: { message: "no_price_rule" } } : { data: a.p_court === "c1" ? 30 : 24, error: null }));
    await run();
    rpc.mockClear();
    await run();
    expect(rpc.mock.calls.some((c) => c[0] === "quote_prices")).toBe(false);
  });
  it("asks the server for the exact court, start and end of every free court at every time", async () => {
    rpc.mockImplementation((fn: string, a: { p_court: string; p_start: string; p_end: string }) => Promise.resolve(fn === "quote_prices" ? MISSING
      : a.p_court === "c2" ? { data: null, error: { message: "no_price_rule" } } : { data: a.p_court === "c1" ? 30 : 24, error: null }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const tiles = [
      { start: "2026-11-14T16:00:00.000Z", freeCourts: [{ id: "c1" }, { id: "c3" }] },
      { start: "2026-11-14T16:30:00.000Z", freeCourts: [{ id: "c2" }] },
    ];
    const { result } = await renderHook(() => useTilePrices("club", 90, tiles), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(rpc).toHaveBeenCalledWith("quote_price", { p_court: "c1", p_start: "2026-11-14T16:00:00.000Z", p_end: "2026-11-14T17:30:00.000Z" });
    expect(rpc.mock.calls.filter((c) => c[0] === "quote_price")).toHaveLength(3);
    const m = result.current.data!;
    expect(m.get("2026-11-14T16:00:00.000Z")!.get("c3")).toEqual({ price: 24, error: null });
    expect(tilePriceLabel(m.get("2026-11-14T16:00:00.000Z"))).toBe("from $24");
    expect(m.get("2026-11-14T16:30:00.000Z")!.get("c2")).toEqual({ price: null, error: "no_price_rule" });
  });
});
