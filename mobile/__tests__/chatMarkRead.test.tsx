/**
 * Review 5 Dec (#281, blocker): a game's messages are marked read only when the chat is visible (focused, app in front),
 * after a read of it that succeeded during this visit, with the player still a member, and only up to the newest
 * message the screen has shown. A notice for a message not yet on screen stays unread.
 */
import React from "react";
const mockFrom = jest.fn();
const mockRpc = jest.fn();
jest.mock("../lib/supabase", () => ({ supabase: { from: (...a: unknown[]) => mockFrom(...a), rpc: (...a: unknown[]) => mockRpc(...a) } }));
const mockFocused = { current: true };
jest.mock("expo-router", () => {
  const R = jest.requireActual("react");
  // focused while mockFocused.current; a re-render after changing it runs the cleanup (blur) or the effect (focus)
  return { useFocusEffect: (cb: () => (() => void) | void) => R.useEffect(() => (mockFocused.current ? cb() : undefined), [cb, mockFocused.current]) };
});
import { AppState } from "react-native";
import { act, render } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { activityKey, markGameRead, markRead, newestShown, useMarkGameRead, MARK_RETRY_MS, type MarkDeps, type Notice, type ReadProof } from "../lib/activity";

const T1 = "2026-12-05T20:00:00.123456+00:00";
const T2 = "2026-12-05T20:00:04.5+00:00";

const deps = (o: Partial<MarkDeps> = {}) => ({
  unreadIds: jest.fn(async () => ["n1"]),
  newerFromOthers: jest.fn(async () => false),
  rpc: jest.fn(async () => ({ error: null })),
  generation: () => 1,
  ...o,
}) as MarkDeps & { unreadIds: jest.Mock; newerFromOthers: jest.Mock; rpc: jest.Mock };

describe("markGameRead, chat", () => {
  it("nothing shown yet (no message loaded): nothing is read or marked", async () => {
    const d = deps();
    await expect(markGameRead(new QueryClient(), "m1", d, "chat", { through: null })).resolves.toBe("not-shown");
    expect(d.unreadIds).not.toHaveBeenCalled();
    expect(d.rpc).not.toHaveBeenCalled();
  });
  it("only notices up to the newest message on screen; marked when no newer message from someone else exists", async () => {
    const d = deps();
    await expect(markGameRead(new QueryClient(), "m1", d, "chat", { through: T1, me: "me" })).resolves.toBe("marked");
    expect(d.unreadIds).toHaveBeenCalledWith("m1", "chat", T1);
    expect(d.newerFromOthers).toHaveBeenCalledWith("m1", T1, "me");
    expect(d.rpc).toHaveBeenCalledWith("mark_notifications_read", { p_ids: ["n1"] });
  });
  it("race: a newer message from someone else is on the server but not on screen: the notice stays unread", async () => {
    const d = deps({ newerFromOthers: jest.fn(async () => true) });
    await expect(markGameRead(new QueryClient(), "m1", d, "chat", { through: T1, me: "me" })).resolves.toBe("not-shown");
    expect(d.rpc).not.toHaveBeenCalled();
  });
  it("the chat was hidden or the app went to the background while checking: nothing is marked", async () => {
    let visible = true;
    const d = deps({ newerFromOthers: jest.fn(async () => { visible = false; return false; }) });
    await expect(markGameRead(new QueryClient(), "m1", d, "chat", { through: T1, stillVisible: () => visible })).resolves.toBe("hidden");
    expect(d.rpc).not.toHaveBeenCalled();
    const d2 = deps({ unreadIds: jest.fn(async () => { visible = false; return ["n1"]; }) });
    visible = true;
    await expect(markGameRead(new QueryClient(), "m1", d2, "chat", { through: T1, stillVisible: () => visible })).resolves.toBe("hidden");
    expect(d2.newerFromOthers).not.toHaveBeenCalled();
    expect(d2.rpc).not.toHaveBeenCalled();
  });
  it("the check fails (network): nothing is marked, nothing thrown", async () => {
    const d = deps({ newerFromOthers: jest.fn(async () => { throw new Error("network"); }) });
    await expect(markGameRead(new QueryClient(), "m1", d, "chat", { through: T1 })).resolves.toBe("failed");
    expect(d.rpc).not.toHaveBeenCalled();
  });
  it("the account changed during the check: nothing is marked", async () => {
    let gen = 1;
    const d = deps({ generation: () => gen, newerFromOthers: jest.fn(async () => { gen = 2; return false; }) });
    await expect(markGameRead(new QueryClient(), "m1", d, "chat", { through: T1 })).resolves.toBe("switched");
    expect(d.rpc).not.toHaveBeenCalled();
  });
});

describe("an accurate outcome (review 5 Dec): a refused or lost mark is 'failed', never 'marked'", () => {
  it.each([
    ["refused", async () => ({ error: { message: "permission denied" } })],
    ["thrown", async () => { throw new Error("network"); }],
  ])("%s", async (_n, rpc) => {
    const qc = new QueryClient();
    const inv = jest.spyOn(qc, "invalidateQueries").mockResolvedValue();
    const d = deps({ rpc: jest.fn(rpc) as never });
    await expect(markGameRead(qc, "m1", d, "chat", { through: T1 })).resolves.toBe("failed");
    await expect(markGameRead(qc, "m1", d, "game", { refresh: async () => true })).resolves.toBe("failed");
    expect(inv).not.toHaveBeenCalled();
  });
  it("markRead: true only when the server accepted; another account's cache is never touched", async () => {
    const qc = new QueryClient();
    qc.setQueryData<Notice[]>(activityKey, [{ id: "a", kind: "join_request", match_id: "m1", body: "", created_at: "", read_at: null }]);
    let gen = 1;
    await expect(markRead(qc, ["a"], (async () => { gen = 2; return { error: null }; }) as never, () => gen)).resolves.toBe(true);
    expect(qc.getQueryData<Notice[]>(activityKey)![0].read_at).toBeNull();   // switched during the call: cache left alone
    await expect(markRead(qc, ["a"], (async () => ({ error: { message: "x" } })) as never, () => gen)).resolves.toBe(false);
  });
});

describe("markGameRead, game", () => {
  it("never without reading the game again; a failed read marks nothing", async () => {
    const d = deps();
    await expect(markGameRead(new QueryClient(), "m1", d, "game", {})).resolves.toBe("not-shown");
    await expect(markGameRead(new QueryClient(), "m1", d, "game", { refresh: async () => false })).resolves.toBe("failed");
    await expect(markGameRead(new QueryClient(), "m1", d, "game", { refresh: async () => { throw new Error("x"); } })).resolves.toBe("failed");
    expect(d.rpc).not.toHaveBeenCalled();
  });
  it("hidden after the read: nothing is marked", async () => {
    let visible = true;
    const d = deps();
    await expect(markGameRead(new QueryClient(), "m1", d, "game", { refresh: async () => { visible = false; return true; }, stillVisible: () => visible })).resolves.toBe("hidden");
    expect(d.rpc).not.toHaveBeenCalled();
  });
});

describe("the live queries (server side of the race)", () => {
  beforeEach(() => { mockFrom.mockReset(); mockRpc.mockReset(); });
  it("chat ids: this game's unread chat notices stamped no later than the newest message shown", async () => {
    const calls: unknown[][] = [];
    const chain: Record<string, unknown> = {};
    for (const k of ["select", "eq", "is"]) chain[k] = (...a: unknown[]) => { calls.push([k, ...a]); return chain; };
    chain.lte = async (...a: unknown[]) => { calls.push(["lte", ...a]); return { data: [], error: null }; };
    mockFrom.mockReturnValue(chain);
    await markGameRead(new QueryClient(), "m1", undefined, "chat", { through: T1 });
    expect(calls).toEqual([["select", "id"], ["eq", "match_id", "m1"], ["eq", "kind", "match_message"], ["is", "read_at", null], ["lte", "created_at", T1]]);
  });
  it("newer messages: match_messages_list after the newest shown; my own newer messages do not hold the mark back", async () => {
    const chain: Record<string, unknown> = {};
    for (const k of ["select", "eq", "is"]) chain[k] = () => chain;
    chain.lte = async () => ({ data: [{ id: "n1" }], error: null });
    mockFrom.mockReturnValue(chain);
    mockRpc.mockImplementation(async (fn: string) => fn === "match_messages_list" ? { data: [{ id: "x", profile_id: "me" }], error: null } : { error: null });
    await expect(markGameRead(new QueryClient(), "m1", undefined, "chat", { through: T1, me: "me" })).resolves.toBe("marked");
    expect(mockRpc).toHaveBeenCalledWith("match_messages_list", { p_match: "m1", p_after: T1 });
    expect(mockRpc).toHaveBeenCalledWith("mark_notifications_read", { p_ids: ["n1"] });
    mockRpc.mockClear();
    mockRpc.mockImplementation(async (fn: string) => fn === "match_messages_list" ? { data: [{ id: "y", profile_id: "rana" }], error: null } : { error: null });
    await expect(markGameRead(new QueryClient(), "m1", undefined, "chat", { through: T1, me: "me" })).resolves.toBe("not-shown");
    expect(mockRpc).not.toHaveBeenCalledWith("mark_notifications_read", expect.anything());
  });
});

it("newest shown: the server's own stamp (microseconds kept), never a message still being sent", () => {
  expect(newestShown(undefined)).toBeNull();
  expect(newestShown([{ created_at: "2026-12-05T21:00:00.000Z", local: "sending" }])).toBeNull();
  expect(newestShown([{ created_at: T1 }, { created_at: T2 }, { created_at: "2026-12-05T23:00:00.000Z", local: "failed" }])).toBe(T2);
  // same millisecond, more microseconds
  expect(newestShown([{ created_at: "2026-12-05T20:00:00.123456+00:00" }, { created_at: "2026-12-05T20:00:00.1234+00:00" }])).toBe("2026-12-05T20:00:00.123456+00:00");
});

describe("useMarkGameRead on the chat screen", () => {
  let appListeners: ((s: string) => void)[] = [];
  let pending: string[] = [];   // the server's unread chat notices (marking clears them, as the server does)
  beforeEach(() => {
    pending = ["n1"];
    mockFrom.mockReset(); mockRpc.mockReset();
    appListeners = [];
    jest.spyOn(AppState, "addEventListener").mockImplementation(((_e: string, cb: (s: string) => void) => { appListeners.push(cb); return { remove: () => {} }; }) as never);
    Object.defineProperty(AppState, "currentState", { value: "active", configurable: true });
    mockFocused.current = true;
    // ids: one unread chat notice up to `through`; no newer messages; the counts: zero
    const chain: Record<string, unknown> = {};
    for (const k of ["select", "eq", "is", "neq"]) chain[k] = () => chain;
    chain.lte = async () => ({ data: pending.map((id) => ({ id })), error: null });
    chain.then = (r: (v: unknown) => unknown) => r({ data: [], count: 0, error: null });
    mockFrom.mockReturnValue(chain);
    mockRpc.mockImplementation(async (fn: string) => { if (fn === "mark_notifications_read") pending = []; return { data: [], error: null }; });
  });
  afterEach(() => jest.restoreAllMocks());
  const marked = () => mockRpc.mock.calls.filter((c) => c[0] === "mark_notifications_read").length;
  function Screen({ proof }: { proof: ReadProof }) { useMarkGameRead("m1", proof, true, "chat", "me"); return null; }
  const setup = async (proof: ReadProof) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ui = (p: ReadProof) => <QueryClientProvider client={qc}><Screen proof={p} /></QueryClientProvider>;
    const r = await render(ui(proof));
    return { rerender: async (p: ReadProof) => { await r.rerender(ui(p)); }, unmount: async () => { await r.unmount(); qc.clear(); } };
  };
  const flush = () => act(async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0)); });

  it("cached messages from an earlier visit are not enough: a read during this visit is", async () => {
    const s = await setup({ ok: true, at: 1, through: T1 });   // data read long ago (cached)
    await flush();
    expect(marked()).toBe(0);
    await s.rerender({ ok: true, at: Date.now() + 60_000, through: T1 });   // a read finished now
    await flush();
    expect(marked()).toBe(1);
    await s.unmount();
  });
  it("the latest read failed, or the player is not a member (ok false): nothing is marked", async () => {
    const s = await setup({ ok: false, at: Date.now() + 60_000, through: T1 });
    await flush();
    expect(marked()).toBe(0);
    await s.unmount();
  });
  it("chat not focused (another screen on top): nothing is marked", async () => {
    mockFocused.current = false;
    const s = await setup({ ok: true, at: Date.now() + 60_000, through: T1 });
    await flush();
    expect(marked()).toBe(0);
    await s.unmount();
  });
  it("app in the background: nothing is marked, also when a read finishes there", async () => {
    Object.defineProperty(AppState, "currentState", { value: "background", configurable: true });
    const s = await setup({ ok: true, at: Date.now() + 60_000, through: T1 });
    await flush();
    expect(marked()).toBe(0);
    await s.rerender({ ok: true, at: Date.now() + 60_000, through: T2 });
    await flush();
    expect(marked()).toBe(0);
    await s.unmount();
  });
  it("a failed mark is tried again (2 s, 8 s, 30 s) while the chat stays visible", async () => {
    let fail = true;
    mockRpc.mockImplementation(async (fn: string) => {
      if (fn !== "mark_notifications_read") return { data: [], error: null };
      if (fail) return { data: null, error: { message: "network" } };
      pending = []; return { data: null, error: null };
    });
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
    try {
      const s = await setup({ ok: true, at: Date.now() + 60_000, through: T1 });
      await act(async () => { await jest.advanceTimersByTimeAsync(50); });
      const tried = marked();
      expect(tried).toBeGreaterThanOrEqual(1);
      expect(pending).toEqual(["n1"]);   // still unread on the server
      fail = false;
      // nothing else changes on screen: only the retry timer can try again
      await act(async () => { await jest.advanceTimersByTimeAsync(MARK_RETRY_MS[MARK_RETRY_MS.length - 1] + 10); });
      expect(marked()).toBeGreaterThan(tried);
      expect(pending).toEqual([]);
      await s.unmount();
    } finally { jest.useRealTimers(); }
  });
  it("a newer message shown while a mark is running is marked after it (never dropped)", async () => {
    let release: () => void = () => {};
    mockRpc.mockImplementation((fn: string, a?: { p_ids?: string[] }) => fn === "mark_notifications_read"
      ? new Promise((r) => { release = () => { pending = pending.filter((id) => !a!.p_ids!.includes(id)); r({ data: null, error: null }); }; })
      : Promise.resolve({ data: [], error: null }));
    const s = await setup({ ok: true, at: Date.now() + 60_000, through: T1 });
    await flush();
    expect(marked()).toBe(1);
    pending = ["n1", "n2"];   // the next message's notice arrives while the first mark is on its way
    await s.rerender({ ok: true, at: Date.now() + 60_001, through: T2 });   // and the chat now shows that message
    await flush();
    expect(marked()).toBe(1);   // one mark at a time
    await act(async () => { release(); });
    await flush();
    expect(marked()).toBe(2);
    expect(mockRpc.mock.calls.filter((c) => c[0] === "mark_notifications_read")[1][1]).toEqual({ p_ids: ["n2"] });
    await act(async () => { release(); });
    await s.unmount();
  });
  it("back to the front: only after the next read of this visit", async () => {
    let clock = 1_000_000;
    jest.spyOn(Date, "now").mockImplementation(() => clock);
    const s = await setup({ ok: true, at: clock, through: T1 });   // visible from clock 1_000_000; read at that moment
    await flush();
    expect(marked()).toBe(1);
    clock += 10_000;
    await act(async () => { appListeners.forEach((f) => f("background")); });
    pending = ["n2"];                                               // a new message's notice
    await s.rerender({ ok: true, at: clock, through: T2 });        // a read that finished in the background
    await flush();
    expect(marked()).toBe(1);
    clock += 10_000;
    await act(async () => { appListeners.forEach((f) => f("active")); });   // visible again from now
    await flush();
    expect(marked()).toBe(1);   // the last read is from before this visit
    clock += 4_000;
    await s.rerender({ ok: true, at: clock, through: T2 });        // the full read made on return
    await flush();
    expect(marked()).toBe(2);
    await s.unmount();
  });
});
