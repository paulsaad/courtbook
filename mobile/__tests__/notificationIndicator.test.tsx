/**
 * 5 Dec decisions and Main's contract (docs/notifications/CONTRACT.md): the Home bell is the only unread indicator; its
 * count is the server's (every unread notice); opening a game or chat marks ALL its unread notices read on the server;
 * booking notices open Bookings; everything stays per account.
 */
const mockFrom = jest.fn();
jest.mock("../lib/supabase", () => ({ supabase: { from: (...a: unknown[]) => mockFrom(...a), rpc: jest.fn() } }));
import { QueryClient } from "@tanstack/react-query";
import { fetchUnreadCount, markGameRead, markRead, noticeTarget, unreadKey, activityKey, type Notice } from "../lib/activity";
import fs from "node:fs";
import path from "node:path";

it("the bell's count is the server's, for every unread notice except chat messages (count-only, no rows sent)", async () => {
  const neq = jest.fn(async () => ({ count: 137, error: null }));
  const is = jest.fn(() => ({ neq }));
  const select = jest.fn(() => ({ is }));
  mockFrom.mockReturnValue({ select });
  await expect(fetchUnreadCount()).resolves.toBe(137);
  expect(mockFrom).toHaveBeenCalledWith("notifications");
  expect(select).toHaveBeenCalledWith("id", { count: "exact", head: true });
  expect(is).toHaveBeenCalledWith("read_at", null);
  expect(neq).toHaveBeenCalledWith("kind", "match_message");   // the bell never counts chat messages (Messages does)
});

describe("marking read", () => {
  const deps = (o: Partial<Parameters<typeof markGameRead>[2]> = {}) => ({
    unreadIds: jest.fn(async () => ["n1", "n2", "n60"]),
    rpc: jest.fn(async () => ({ error: null })),
    generation: () => 1,
    ...o,
  });
  it("opening a game marks all its unread notices (also beyond the loaded 50), then the count is read again", async () => {
    const qc = new QueryClient();
    const inv = jest.spyOn(qc, "invalidateQueries").mockResolvedValue();
    const d = deps();
    await markGameRead(qc, "m1", d);
    expect(d.unreadIds).toHaveBeenCalledWith("m1", "game");
    expect(d.rpc).toHaveBeenCalledWith("mark_notifications_read", { p_ids: ["n1", "n2", "n60"] });
    expect(inv).toHaveBeenCalledWith({ queryKey: unreadKey });
  });
  it("nothing unread: nothing sent", async () => {
    const d = deps({ unreadIds: jest.fn(async () => []) });
    await markGameRead(new QueryClient(), "m1", d);
    expect(d.rpc).not.toHaveBeenCalled();
  });
  it("the account changed while reading the ids: nothing is marked (an old answer never acts for another account)", async () => {
    let gen = 1;
    const d = deps({ generation: () => gen, unreadIds: jest.fn(async () => { gen = 2; return ["n1"]; }) });
    await markGameRead(new QueryClient(), "m1", d);
    expect(d.rpc).not.toHaveBeenCalled();
  });
  it("a failed read of the ids: nothing sent, nothing thrown (the next visit tries again)", async () => {
    const d = deps({ unreadIds: jest.fn(async () => { throw new Error("network"); }) });
    await expect(markGameRead(new QueryClient(), "m1", d)).resolves.toBeUndefined();
    expect(d.rpc).not.toHaveBeenCalled();
  });
  it("Activity's own marking updates the list at once and reads the count again; a refusal changes nothing", async () => {
    const qc = new QueryClient();
    qc.setQueryData<Notice[]>(activityKey, [{ id: "a", kind: "join_request", match_id: "m1", body: "", created_at: "", read_at: null }]);
    const inv = jest.spyOn(qc, "invalidateQueries").mockResolvedValue();
    await markRead(qc, ["a"], (async () => ({ error: null })) as never);
    expect(qc.getQueryData<Notice[]>(activityKey)![0].read_at).not.toBeNull();
    expect(inv).toHaveBeenCalledWith({ queryKey: unreadKey });
    inv.mockClear();
    await markRead(qc, ["a"], (async () => ({ error: { message: "x" } })) as never);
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
  expect(read("components/ActivityBell.tsx")).toMatch(/useUnreadCount/);
});

// 5 Dec decision: chat messages belong to Messages only.
import { fetchActivity, fetchUnreadChatGames, unreadConversations } from "../lib/activity";
describe("Messages and the bell never count the same thing", () => {
  it("Activity's list leaves chat messages out", async () => {
    const neq = jest.fn(() => ({ order: () => ({ limit: async () => ({ data: [], error: null }) }) }));
    mockFrom.mockReturnValue({ select: () => ({ neq }) });
    await fetchActivity();
    expect(neq).toHaveBeenCalledWith("kind", "match_message");
  });
  it("unread conversations: one per game, whatever the number of notices", async () => {
    const is = jest.fn(async () => ({ data: [{ match_id: "g1" }, { match_id: "g1" }, { match_id: "g2" }, { match_id: null }], error: null }));
    const eq = jest.fn(() => ({ is }));
    mockFrom.mockReturnValue({ select: () => ({ eq }) });
    await expect(fetchUnreadChatGames()).resolves.toEqual(["g1", "g2"]);
    expect(eq).toHaveBeenCalledWith("kind", "match_message");
    expect(is).toHaveBeenCalledWith("read_at", null);
  });
  it("only conversations the player can open count (organiser or accepted)", () => {
    const agenda = [{ kind: "match", id: "g1", role: "accepted" }, { kind: "match", id: "g2", role: "organizer" }, { kind: "match", id: "g3", role: "pending" }, { kind: "booking", id: "g4", role: "player" }];
    expect(unreadConversations(["g1", "g2", "g3", "g4", "g9"], agenda)).toBe(2);
    expect(unreadConversations(["g1"], undefined)).toBe(0);   // not known yet: no number guessed
  });
  it("the chat marks only its messages; the game screen everything else about the game", async () => {
    for (const scope of ["chat", "game"] as const) {
      const d = { unreadIds: jest.fn(async () => ["n1"]), rpc: jest.fn(async () => ({ error: null })), generation: () => 1 };
      await markGameRead(new QueryClient(), "m1", d, scope);
      expect(d.unreadIds).toHaveBeenCalledWith("m1", scope);
    }
  });
  it("marking read refreshes both counts", async () => {
    const qc = new QueryClient(); const inv = jest.spyOn(qc, "invalidateQueries").mockResolvedValue();
    await markRead(qc, ["a"], (async () => ({ error: null })) as never);
    expect(inv).toHaveBeenCalledWith({ queryKey: unreadKey });
    expect(inv).toHaveBeenCalledWith({ queryKey: ["activity", "chats"] });
  });
});
