/**
 * Review 5 Dec (#281, blocker) on Main's 0121 contract (#199): a game's messages are marked read only when the chat is
 * visible (focused, app in front), after a read of it that succeeded during this visit, with the player still a member,
 * and only up to the highest message number on screen. mark_conversation_read moves the server's read cursor forward
 * atomically (numbers follow commit order; it waits for a message being written) and says whether anything is still
 * unread; not a member → no_access.
 */
import React from "react";
const mockFrom = jest.fn();
const mockRpc = jest.fn();
jest.mock("../lib/supabase", () => ({ supabase: { from: (...a: unknown[]) => mockFrom(...a), rpc: (...a: unknown[]) => mockRpc(...a) } }));
const mockFocused = { current: true };
jest.mock("expo-router", () => {
  const R = jest.requireActual("react");
  return { useFocusEffect: (cb: () => (() => void) | void) => R.useEffect(() => (mockFocused.current ? cb() : undefined), [cb, mockFocused.current]) };
});
import { AppState } from "react-native";
import { act, render } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { activityKey, markGameRead, markRead, useMarkGameRead, MARK_RETRY_MS, NoAccess, type MarkDeps, type Notice, type ReadProof } from "../lib/activity";

const T1 = 11;   // message numbers on screen
const T2 = 14;

const deps = (o: Partial<MarkDeps> = {}) => ({
  unreadSeen: jest.fn(async () => []),
  markChat: jest.fn(async () => ({ readSeq: T1, unread: false })),
  markSeen: jest.fn(async () => ({ marked: 0, stale: [], unknown: [] })),
  generation: () => 1,
  ...o,
}) as MarkDeps & { markChat: jest.Mock; unreadSeen: jest.Mock; markSeen: jest.Mock };

describe("markGameRead, chat (mark_conversation_read)", () => {
  it("nothing shown yet (no message loaded): the server is not asked", async () => {
    const d = deps();
    await expect(markGameRead(new QueryClient(), "m1", d, "chat", { uptoSeq: null })).resolves.toBe("not-shown");
    expect(d.markChat).not.toHaveBeenCalled();
  });
  it("reads through the highest message number on screen", async () => {
    const qc = new QueryClient(); const inv = jest.spyOn(qc, "invalidateQueries").mockResolvedValue();
    const d = deps();
    await expect(markGameRead(qc, "m1", d, "chat", { uptoSeq: T1 })).resolves.toBe("marked");
    expect(d.markChat).toHaveBeenCalledWith("m1", T1);
    expect(d.unreadSeen).not.toHaveBeenCalled();
    expect(inv).toHaveBeenCalledWith(expect.objectContaining({ queryKey: activityKey, predicate: expect.any(Function) }));   // the list (counts excluded)
    expect(inv).toHaveBeenCalledWith({ queryKey: ["activity", "unread"], exact: true }, { cancelRefetch: false });   // the counts, folded
  });
  it("something is still unread after that number (a newer message): 'not-shown' (read through once it is shown)", async () => {
    const d = deps({ markChat: jest.fn(async () => ({ readSeq: T1, unread: true })) });
    await expect(markGameRead(new QueryClient(), "m1", d, "chat", { uptoSeq: T1 })).resolves.toBe("not-shown");
  });
  it("no longer a member (no_access): 'no-access', not retried; the inbox and counts are read again", async () => {
    const qc = new QueryClient(); const inv = jest.spyOn(qc, "invalidateQueries").mockResolvedValue();
    const d = deps({ markChat: jest.fn(async () => { throw new NoAccess(); }) });
    await expect(markGameRead(qc, "m1", d, "chat", { uptoSeq: T1 })).resolves.toBe("no-access");
    expect(inv).toHaveBeenCalledWith({ queryKey: ["conversations"] });
  });
  it("hidden before asking: the server is not asked", async () => {
    const d = deps();
    await expect(markGameRead(new QueryClient(), "m1", d, "chat", { uptoSeq: T1, stillVisible: () => false })).resolves.toBe("hidden");
    expect(d.markChat).not.toHaveBeenCalled();
  });
  it("refused or lost: 'failed', the cache untouched", async () => {
    const qc = new QueryClient(); const inv = jest.spyOn(qc, "invalidateQueries").mockResolvedValue();
    const d = deps({ markChat: jest.fn(async () => { throw new Error("network"); }) });
    await expect(markGameRead(qc, "m1", d, "chat", { uptoSeq: T1 })).resolves.toBe("failed");
    expect(inv).not.toHaveBeenCalled();
  });
  it("the account changed during the call: this phone's cache (another account's now) is left alone", async () => {
    let gen = 1;
    const qc = new QueryClient(); const inv = jest.spyOn(qc, "invalidateQueries").mockResolvedValue();
    const d = deps({ generation: () => gen, markChat: jest.fn(async () => { gen = 2; return { readSeq: T1, unread: false }; }) });
    await expect(markGameRead(qc, "m1", d, "chat", { uptoSeq: T1 })).resolves.toBe("switched");
    expect(inv).not.toHaveBeenCalled();
  });
  it("busy (a removal, leave or cancellation committing): 'failed', so it is tried again; never 'no-access'", async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: "busy", code: "55P03" } });
    await expect(markGameRead(new QueryClient(), "m1", undefined, "chat", { uptoSeq: T1 })).resolves.toBe("failed");
  });
  it("rechecked right before the call: end no longer in view, another account or game, or access lost → not sent", async () => {
    const d = deps();
    await expect(markGameRead(new QueryClient(), "m1", d, "chat", { uptoSeq: T1, stillValid: () => false })).resolves.toBe("hidden");
    expect(d.markChat).not.toHaveBeenCalled();
    let gen = 1;
    const d2 = deps({ generation: () => gen });
    const p = markGameRead(new QueryClient(), "m1", d2, "chat", { uptoSeq: T1, stillValid: () => { gen = 2; return true; } });
    await expect(p).resolves.toBe("switched");   // the account is checked last, immediately before the call
    expect(d2.markChat).not.toHaveBeenCalled();
  });
  it("the live call and its answer: one row or an object; no_access; a malformed answer is a failure", async () => {
    mockRpc.mockResolvedValueOnce({ data: [{ read_seq: 11, unread: false }], error: null });
    await expect(markGameRead(new QueryClient(), "m1", undefined, "chat", { uptoSeq: T1 })).resolves.toBe("marked");
    expect(mockRpc).toHaveBeenCalledWith("mark_conversation_read", { p_match: "m1", p_upto_seq: T1 });
    mockRpc.mockResolvedValueOnce({ data: { read_seq: 11, unread: true }, error: null });
    await expect(markGameRead(new QueryClient(), "m1", undefined, "chat", { uptoSeq: T1 })).resolves.toBe("not-shown");
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: "no_access" } });
    await expect(markGameRead(new QueryClient(), "m1", undefined, "chat", { uptoSeq: T1 })).resolves.toBe("no-access");
    mockRpc.mockResolvedValueOnce({ data: { read_seq: "11" }, error: null });
    await expect(markGameRead(new QueryClient(), "m1", undefined, "chat", { uptoSeq: T1 })).resolves.toBe("failed");
    for (const retired of ["mark_messages_read", "mark_notifications_read", "mark_notices_read_for"]) expect(mockRpc).not.toHaveBeenCalledWith(retired, expect.anything());
  });
});

it("markRead: true only when the server accepted; another account's cache is never touched", async () => {
  const qc = new QueryClient();
  qc.setQueryData<Notice[]>(activityKey, [{ id: "a", kind: "join_request", match_id: "m1", body: "", created_at: "", read_at: null, rev: 1 }]);
  let gen = 1;
  const ok = { data: { marked: 1, stale: [], unknown: [] }, error: null };
  await expect(markRead(qc, [{ id: "a", rev: 1 }], (async () => { gen = 2; return ok; }) as never, () => gen)).resolves.toBe(true);
  expect(qc.getQueryData<Notice[]>(activityKey)![0].read_at).toBeNull();
  await expect(markRead(qc, [{ id: "a", rev: 1 }], (async () => ({ data: null, error: { message: "x" } })) as never, () => gen)).resolves.toBe(false);
});

describe("useMarkGameRead on the chat screen", () => {
  let appListeners: ((s: string) => void)[] = [];
  let unread = true;   // the server: one unread chat notice until marked
  beforeEach(() => {
    mockFrom.mockReset(); mockRpc.mockReset();
    appListeners = []; unread = true;
    jest.spyOn(AppState, "addEventListener").mockImplementation(((_e: string, cb: (s: string) => void) => { appListeners.push(cb); return { remove: () => {} }; }) as never);
    Object.defineProperty(AppState, "currentState", { value: "active", configurable: true });
    mockFocused.current = true;
    mockRpc.mockImplementation(async (fn: string) => {
      if (fn === "unread_notice_counts") return { data: { notices: 0, messages: unread ? 1 : 0 }, error: null };
      if (fn === "mark_conversation_read") { unread = false; return { data: { read_seq: 11, unread: false }, error: null }; }
      return { data: null, error: null };
    });
  });
  afterEach(() => jest.restoreAllMocks());
  const asked = () => mockRpc.mock.calls.filter((c) => c[0] === "mark_conversation_read").length;
  function Screen({ proof }: { proof: ReadProof }) { useMarkGameRead("m1", proof, true, "chat"); return null; }
  const setup = async (proof: ReadProof) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ui = (p: ReadProof) => <QueryClientProvider client={qc}><Screen proof={p} /></QueryClientProvider>;
    const r = await render(ui(proof));
    return { rerender: async (p: ReadProof) => { await r.rerender(ui(p)); }, unmount: async () => { await r.unmount(); qc.clear(); } };
  };
  const flush = () => act(async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0)); });

  it("cached messages from an earlier visit are not enough: a read during this visit is", async () => {
    const s = await setup({ ok: true, at: 1, uptoSeq: T1 });
    await flush();
    expect(asked()).toBe(0);
    await s.rerender({ ok: true, at: Date.now() + 60_000, uptoSeq: T1 });
    await flush();
    expect(asked()).toBeGreaterThanOrEqual(1);
    expect(unread).toBe(false);
    await s.unmount();
  });
  it("the latest read failed, or the player is not a member (ok false): nothing asked", async () => {
    const s = await setup({ ok: false, at: Date.now() + 60_000, uptoSeq: T1 });
    await flush();
    expect(asked()).toBe(0);
    await s.unmount();
  });
  it("chat not focused (another screen on top): nothing asked", async () => {
    mockFocused.current = false;
    const s = await setup({ ok: true, at: Date.now() + 60_000, uptoSeq: T1 });
    await flush();
    expect(asked()).toBe(0);
    await s.unmount();
  });
  it("app in the background: nothing asked, also when a read finishes there", async () => {
    Object.defineProperty(AppState, "currentState", { value: "background", configurable: true });
    const s = await setup({ ok: true, at: Date.now() + 60_000, uptoSeq: T1 });
    await flush();
    await s.rerender({ ok: true, at: Date.now() + 60_001, uptoSeq: T2 });
    await flush();
    expect(asked()).toBe(0);
    await s.unmount();
  });
  it("a failed mark is tried again while the chat stays visible", async () => {
    let fail = true;
    mockRpc.mockImplementation(async (fn: string) => {
      if (fn === "unread_notice_counts") return { data: { notices: 0, messages: 1 }, error: null };
      if (fn === "mark_conversation_read") { if (fail) return { data: null, error: { message: "network" } }; unread = false; return { data: { read_seq: 11, unread: false }, error: null }; }
      return { data: null, error: null };
    });
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
    try {
      const s = await setup({ ok: true, at: Date.now() + 60_000, uptoSeq: T1 });
      await act(async () => { await jest.advanceTimersByTimeAsync(50); });
      const tried = asked();
      expect(tried).toBeGreaterThanOrEqual(1);
      expect(unread).toBe(true);
      fail = false;
      await act(async () => { await jest.advanceTimersByTimeAsync(MARK_RETRY_MS[MARK_RETRY_MS.length - 1] + 10); });
      expect(asked()).toBeGreaterThan(tried);
      expect(unread).toBe(false);
      await s.unmount();
    } finally { jest.useRealTimers(); }
  });
  it("a newer message shown while a mark is running is asked about after it (never dropped)", async () => {
    let release: () => void = () => {};
    const throughs: number[] = [];
    mockRpc.mockImplementation((fn: string, a?: { p_upto_seq?: number }) => {
      if (fn === "mark_conversation_read") { throughs.push(a!.p_upto_seq!); return new Promise((r) => { release = () => r({ data: { read_seq: 11, unread: false }, error: null }); }); }
      if (fn === "unread_notice_counts") return Promise.resolve({ data: { notices: 0, messages: 1 }, error: null });
      return Promise.resolve({ data: null, error: null });
    });
    const s = await setup({ ok: true, at: Date.now() + 60_000, uptoSeq: T1 });
    await flush();
    expect(throughs).toEqual([T1]);
    await s.rerender({ ok: true, at: Date.now() + 60_001, uptoSeq: T2 });   // the next message is now on screen
    await flush();
    expect(throughs).toEqual([T1]);   // one at a time
    await act(async () => { release(); });
    await flush();
    expect(throughs).toEqual([T1, T2]);
    await act(async () => { release(); });
    await s.unmount();
  });
  it("back to the front: only after the next read of this visit", async () => {
    let clock = 1_000_000;
    jest.spyOn(Date, "now").mockImplementation(() => clock);
    const s = await setup({ ok: true, at: clock, uptoSeq: T1 });
    await flush();
    const first = asked();
    expect(first).toBeGreaterThanOrEqual(1);
    clock += 10_000;
    await act(async () => { appListeners.forEach((f) => f("background")); });
    unread = true;
    await s.rerender({ ok: true, at: clock, uptoSeq: T2 });
    await flush();
    expect(asked()).toBe(first);
    clock += 10_000;
    await act(async () => { appListeners.forEach((f) => f("active")); });
    await flush();
    expect(asked()).toBe(first);
    clock += 4_000;
    await s.rerender({ ok: true, at: clock, uptoSeq: T2 });
    await flush();
    expect(asked()).toBeGreaterThan(first);
    expect(unread).toBe(false);
    await s.unmount();
  });
});
