/**
 * 5 Dec decisions and Main's contract (docs/notifications/CONTRACT.md): the Home bell is the only unread indicator; its
 * count is the server's (every unread notice); opening a game or chat marks ALL its unread notices read on the server;
 * booking notices open Bookings; everything stays per account.
 */
const mockFrom = jest.fn();
const mockRpc = jest.fn();
jest.mock("../lib/supabase", () => ({ supabase: { from: (...a: unknown[]) => mockFrom(...a), rpc: (...a: unknown[]) => mockRpc(...a) } }));
import { QueryClient } from "@tanstack/react-query";
import { fetchUnreadCounts, markGameRead, markRead, noticeTarget, unreadKey, activityKey, type MarkDeps, type Notice } from "../lib/activity";
import fs from "node:fs";
import path from "node:path";

describe("the two counts are the server's (unread_notice_counts, Main's contract)", () => {
  it("one call, both numbers; an array or an object answer", async () => {
    mockRpc.mockResolvedValueOnce({ data: { notices: 137, messages: 2 }, error: null });
    await expect(fetchUnreadCounts()).resolves.toEqual({ notices: 137, messages: 2 });
    expect(mockRpc).toHaveBeenCalledWith("unread_notice_counts");
    mockRpc.mockResolvedValueOnce({ data: [{ notices: 1, messages: 0 }], error: null });
    await expect(fetchUnreadCounts()).resolves.toEqual({ notices: 1, messages: 0 });
  });
  it("a refusal or a malformed answer is an error, never a guessed zero", async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: "x" } });
    await expect(fetchUnreadCounts()).rejects.toBeTruthy();
    mockRpc.mockResolvedValueOnce({ data: { notices: 1 }, error: null });
    await expect(fetchUnreadCounts()).rejects.toThrow(/unexpected/);
    mockRpc.mockResolvedValueOnce({ data: { notices: -1, messages: "2" }, error: null });
    await expect(fetchUnreadCounts()).rejects.toThrow(/unexpected/);
  });
});

const seen = [{ id: "n1", rev: 1 }, { id: "n60", rev: 4 }];
const deps = (o: Partial<MarkDeps> = {}) => ({
  unreadSeen: jest.fn(async () => seen),
  markChat: jest.fn(async () => ({ readSeq: 1, unread: false })),
  markSeen: jest.fn(async () => ({ marked: 2, stale: [] as string[], unknown: [] as string[] })),
  generation: () => 1,
  ...o,
}) as MarkDeps & { unreadSeen: jest.Mock; markChat: jest.Mock; markSeen: jest.Mock };

describe("game and booking: the notices seen, the destination read again, exactly those (id, rev) marked (mark_notices_read_v)", () => {
  it.each(["game", "booking"] as const)("%s", async (scope) => {
    const qc = new QueryClient();
    const inv = jest.spyOn(qc, "invalidateQueries").mockResolvedValue();
    const d = deps(); const refresh = jest.fn(async () => true);
    await expect(markGameRead(qc, "x1", d, scope, { refresh })).resolves.toBe("marked");
    expect(d.unreadSeen).toHaveBeenCalledWith("x1", scope);
    expect(d.unreadSeen.mock.invocationCallOrder[0]).toBeLessThan(refresh.mock.invocationCallOrder[0]);
    expect(refresh.mock.invocationCallOrder[0]).toBeLessThan(d.markSeen.mock.invocationCallOrder[0]);
    expect(d.markSeen).toHaveBeenCalledWith(seen);          // ids WITH their versions: a refreshed notice no longer matches
    expect(d.markChat).not.toHaveBeenCalled();
    expect(inv).toHaveBeenCalledWith(expect.objectContaining({ queryKey: activityKey, predicate: expect.any(Function) }));   // the list; counts folded separately
    expect(inv).toHaveBeenCalledWith({ queryKey: ["conversations"] });
  });
  it("nothing unread: nothing read again, nothing sent", async () => {
    const d = deps({ unreadSeen: jest.fn(async () => []) }); const refresh = jest.fn(async () => true);
    await expect(markGameRead(new QueryClient(), "m1", d, "game", { refresh })).resolves.toBe("nothing");
    expect(refresh).not.toHaveBeenCalled(); expect(d.markSeen).not.toHaveBeenCalled();
  });
  it("the read again fails, or is not offered: nothing marked", async () => {
    const d = deps();
    await expect(markGameRead(new QueryClient(), "m1", d, "game", { refresh: async () => false })).resolves.toBe("failed");
    await expect(markGameRead(new QueryClient(), "m1", d, "game", {})).resolves.toBe("not-shown");
    expect(d.markSeen).not.toHaveBeenCalled();
  });
  it("all of them refreshed since (stale): 'not-shown', left unread for the next read", async () => {
    const d = deps({ markSeen: jest.fn(async () => ({ marked: 0, stale: ["n1", "n60"], unknown: [] })) });
    await expect(markGameRead(new QueryClient(), "m1", d, "game", { refresh: async () => true })).resolves.toBe("not-shown");
  });
  it("the mark is refused: 'failed' (tried again), the cache untouched", async () => {
    const qc = new QueryClient(); const inv = jest.spyOn(qc, "invalidateQueries").mockResolvedValue();
    const d = deps({ markSeen: jest.fn(async () => { throw new Error("network"); }) });
    await expect(markGameRead(qc, "m1", d, "game", { refresh: async () => true })).resolves.toBe("failed");
    expect(inv).not.toHaveBeenCalled();
  });
  it("account switched or screen hidden at any step: nothing marked", async () => {
    let gen = 1;
    const d1 = deps({ generation: () => gen, unreadSeen: jest.fn(async () => { gen = 2; return seen; }) });
    await expect(markGameRead(new QueryClient(), "m1", d1, "game", { refresh: async () => true })).resolves.toBe("switched");
    expect(d1.markSeen).not.toHaveBeenCalled();
    let vis = true;
    const d2 = deps();
    await expect(markGameRead(new QueryClient(), "m1", d2, "booking", { refresh: async () => { vis = false; return true; }, stillVisible: () => vis })).resolves.toBe("hidden");
    expect(d2.markSeen).not.toHaveBeenCalled();
  });
  it("the live queries: own unread notices of that destination except chat, with versions; then mark_notices_read_v", async () => {
    const calls: unknown[][] = [];
    const chain: Record<string, unknown> = {};
    for (const k of ["select", "eq", "neq"]) chain[k] = (...a: unknown[]) => { calls.push([k, ...a]); return chain; };
    chain.is = async (...a: unknown[]) => { calls.push(["is", ...a]); return { data: seen, error: null }; };
    mockFrom.mockReturnValue(chain);
    mockRpc.mockResolvedValue({ data: { marked: 2, stale: [], unknown: [] }, error: null });
    await markGameRead(new QueryClient(), "b1", undefined, "booking", { refresh: async () => true });
    expect(calls).toEqual([["select", "id, rev"], ["eq", "booking_id", "b1"], ["neq", "kind", "match_message"], ["is", "read_at", null]]);
    expect(mockRpc).toHaveBeenCalledWith("mark_notices_read_v", { p_items: seen });
    calls.length = 0;
    await markGameRead(new QueryClient(), "m1", undefined, "game", { refresh: async () => true });
    expect(calls[1]).toEqual(["eq", "match_id", "m1"]);
    for (const retired of ["mark_notices_read_for", "mark_notifications_read"]) expect(mockRpc).not.toHaveBeenCalledWith(retired, expect.anything());
  });
});

describe("Activity's own marking", () => {
  it("updates the list at once and reads the counts again; a refusal changes nothing", async () => {
    const qc = new QueryClient();
    qc.setQueryData<Notice[]>(activityKey, [{ id: "a", kind: "join_request", match_id: "m1", body: "", created_at: "", read_at: null, rev: 1 }]);
    const inv = jest.spyOn(qc, "invalidateQueries").mockResolvedValue();
    await expect(markRead(qc, [{ id: "a", rev: 1 }], (async () => ({ data: { marked: 1, stale: [], unknown: [] }, error: null })) as never)).resolves.toBe(true);
    expect(qc.getQueryData<Notice[]>(activityKey)![0].read_at).not.toBeNull();
    expect(inv).toHaveBeenCalledWith({ queryKey: unreadKey, exact: true }, { cancelRefetch: false });   // folded count read
    expect(inv).toHaveBeenCalledWith({ queryKey: ["conversations"] });
    inv.mockClear();
    await expect(markRead(qc, [{ id: "a", rev: 1 }], (async () => ({ data: null, error: { message: "x" } })) as never)).resolves.toBe(false);
    await expect(markRead(qc, [{ id: "a", rev: 1 }], (async () => ({ data: { marked: "1" }, error: null })) as never)).resolves.toBe(false);   // malformed
    expect(inv).not.toHaveBeenCalled();
  });
});

describe("where booking notices open (contract §2)", () => {
  it.each(["booking_cancelled", "booking_changed", "booking_confirmed", "booking_cancelled_platform"])("%s without a game: Bookings", (kind) => {
    expect(noticeTarget({ kind, match_id: null })).toMatchObject({ pathname: "/bookings" });
  });
  it("a booking notice of a game opens the game; a message opens the chat", () => {
    expect(noticeTarget({ kind: "booking_moved", match_id: "m1" })).toMatchObject({ pathname: "/game/[id]", params: { id: "m1" } });
    expect(noticeTarget({ kind: "match_message", match_id: "m1" })).toMatchObject({ pathname: "/chat/[id]" });
    expect(noticeTarget({ kind: "join_request", match_id: "m1" })).toMatchObject({ pathname: "/game/[id]" });
  });
});

it("one indicator: no unread badge on the Profile tab or Profile's Activity row (source check)", () => {
  const read = (p: string) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
  expect(read("app/(tabs)/_layout.tsx")).not.toMatch(/tabBarBadge|unreadCount|useUnreadCount|useActivity/);
  const profile = read("app/(tabs)/profile.tsx");
  expect(profile).not.toMatch(/badgeText|unreadCount|useUnreadCount|useActivity/);
  expect(read("components/ActivityBell.tsx")).toMatch(/useUnreadCounts/);
});

// 5 Dec decision: chat messages belong to Messages only.
import { fetchActivity } from "../lib/activity";
it("Activity's list leaves chat messages out", async () => {
  const neq = jest.fn(() => ({ order: () => ({ limit: async () => ({ data: [], error: null }) }) }));
  mockFrom.mockReturnValue({ select: () => ({ neq }) });
  await fetchActivity();
  expect(neq).toHaveBeenCalledWith("kind", "match_message");
});
