/**
 * Bell and Messages reliability (0.8.0 plan §2.1 T4, §2.2 points 6–11, §2.3 R3):
 *  - triggers are folded: at most one count read in flight, one follow-up, never a queue;
 *  - a failed read keeps the last valid counts and is retried once after 5 s;
 *  - each outcome is reported to the Realtime watcher and to the privacy-safe log.
 */
const mockRpc = jest.fn();
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (fn: string) => mockRpc(fn), from: jest.fn() } }));
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import React from "react";
import { COUNTS_RETRY_MS, refreshCounts, unreadKey, useUnreadCounts } from "../lib/activity";
import { setCountReadListener } from "../lib/realtimeSignals";
import { allowedEntry, readLog, describeReadEvent } from "../lib/readLog";

const ok = (notices: number, messages: number) => ({ data: { notices, messages }, error: null });
const LOST = { data: null, error: { message: "TypeError: Network request failed" } };

beforeEach(() => { mockRpc.mockReset(); readLog.clear(); });

it("a burst of 10 triggers while a read is in flight → exactly 2 reads (the one running, one follow-up)", async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let release!: () => void;
  mockRpc.mockImplementationOnce(() => new Promise((r) => { release = () => r(ok(1, 0)); })).mockResolvedValue(ok(2, 0));
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  await renderHook(() => useUnreadCounts({ signedIn: true }), { wrapper });
  await waitFor(() => expect(mockRpc).toHaveBeenCalledTimes(1));
  for (let i = 0; i < 10; i++) refreshCounts(qc);
  expect(mockRpc).toHaveBeenCalledTimes(1);            // nothing alongside the read in flight
  await act(async () => { release(); });
  await waitFor(() => expect(qc.getQueryData(unreadKey)).toEqual({ notices: 2, messages: 0 }));
  expect(mockRpc).toHaveBeenCalledTimes(2);            // one follow-up, not ten
});

it("a trigger with no read in flight reads at once", async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockRpc.mockResolvedValue(ok(3, 1));
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  await renderHook(() => useUnreadCounts({ signedIn: true }), { wrapper });
  await waitFor(() => expect(mockRpc).toHaveBeenCalledTimes(1));
  await act(async () => { refreshCounts(qc); });
  await waitFor(() => expect(mockRpc).toHaveBeenCalledTimes(2));
});

it("a failed read keeps the last valid counts (never 0) and is retried once after 5 s", async () => {
  jest.useFakeTimers();
  try {
    const qc = new QueryClient();
    mockRpc.mockResolvedValueOnce(ok(4, 2)).mockResolvedValueOnce(LOST).mockResolvedValueOnce(ok(5, 2));
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const h = await renderHook(() => useUnreadCounts({ signedIn: true }), { wrapper });
    await act(async () => { await jest.advanceTimersByTimeAsync(10); });
    expect(h.result.current.data).toEqual({ notices: 4, messages: 2 });
    void qc.refetchQueries({ queryKey: unreadKey });
    await act(async () => { await jest.advanceTimersByTimeAsync(10); });
    expect(mockRpc).toHaveBeenCalledTimes(2);
    expect(h.result.current.data).toEqual({ notices: 4, messages: 2 });   // the failure keeps the last counts
    await act(async () => { await jest.advanceTimersByTimeAsync(COUNTS_RETRY_MS - 100); });
    expect(mockRpc).toHaveBeenCalledTimes(2);                            // not before 5 s
    await act(async () => { await jest.advanceTimersByTimeAsync(200); });
    expect(mockRpc).toHaveBeenCalledTimes(3);                            // one retry
    expect(h.result.current.data).toEqual({ notices: 5, messages: 2 });
    expect(COUNTS_RETRY_MS).toBe(5000);
  } finally { jest.useRealTimers(); }
});

it("before any answer there is no number (no data), never a guessed 0, through the retry and after it", async () => {
  const qc = new QueryClient();
  mockRpc.mockResolvedValue(LOST);
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  const h = await renderHook(() => useUnreadCounts({ signedIn: true }), { wrapper });
  await waitFor(() => expect(mockRpc).toHaveBeenCalledTimes(1));
  expect(h.result.current.data).toBeUndefined();
  await waitFor(() => expect(h.result.current.isError).toBe(true), { timeout: COUNTS_RETRY_MS + 3000 });
  expect(h.result.current.data).toBeUndefined();
  expect(mockRpc).toHaveBeenCalledTimes(2);            // the read and one retry, then the poll's normal 30 s
}, 15_000);

it("each outcome reaches the Realtime watcher and the log (numbers only)", async () => {
  jest.useFakeTimers();
  try {
    const seen: boolean[] = [];
    const off = setCountReadListener((v) => seen.push(v));
    const qc = new QueryClient();
    mockRpc.mockResolvedValueOnce(LOST).mockResolvedValueOnce(ok(1, 0));
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    await renderHook(() => useUnreadCounts({ signedIn: true }), { wrapper });
    await act(async () => { await jest.advanceTimersByTimeAsync(10); });
    expect(seen).toEqual([false]);
    await act(async () => { await jest.advanceTimersByTimeAsync(COUNTS_RETRY_MS + 10); });
    expect(seen).toEqual([false, true]);
    off();
    expect(readLog.entries().map((e) => [e.ev, e.ok, e.notices])).toEqual([["count-read", false, undefined], ["count-read", true, 1]]);
  } finally { jest.useRealTimers(); }
});

describe("diagnostics hold no private data (§2.2 points 8–11)", () => {
  it("every entry the app writes passes the allow-list", () => {
    readLog.add({ ev: "realtime", status: "SUBSCRIBED" });
    readLog.add({ ev: "realtime-retry", attempt: 2, delayS: 2 });
    readLog.add({ ev: "mark-read", scope: "game", marked: 1, outcome: "ok" });
    readLog.add({ ev: "count-read", ok: true, notices: 3, messages: 1 });
    for (const e of readLog.entries()) expect(allowedEntry(e as never)).toBe(true);
    expect(readLog.entries()).toHaveLength(4);
  });
  it.each([
    ["an id field", { ev: "mark-read", scope: "game", id: "9f1c-uuid" }],
    ["a free-text scope", { ev: "mark-read", scope: "game m-123" }],
    ["a name in an outcome", { ev: "mark-read", outcome: "Amira" }],
    ["a URL as a status", { ev: "realtime", status: "wss://x.supabase.co/realtime" }],
    ["a token as a number field", { ev: "count-read", notices: "eyJhbGciOi" }],
    ["an unknown event", { ev: "message-text", ok: true }],
  ])("refused: %s", (_n, e) => {
    readLog.add(e as never);
    expect(readLog.entries()).toHaveLength(0);
  });
  it("in memory only, the last 40", () => {
    for (let i = 0; i < 50; i++) readLog.add({ ev: "count-read", ok: true, notices: i, messages: 0 });
    expect(readLog.entries()).toHaveLength(40);
    expect(readLog.entries()[0].notices).toBe(10);
  });
  it("lines read in plain words", () => {
    expect(describeReadEvent({ at: 0, ev: "realtime-gave-up" }, 5000)).toBe("5 s ago: live updates stopped retrying (counts still refresh every 30 s)");
    expect(describeReadEvent({ at: 0, ev: "count-read", ok: false }, 0)).toBe("0 s ago: counts read failed (last counts kept)");
  });
});
