import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { markGameNoticesRead } from "./noticeRead";

// H11 (Paul, 26 Nov): opening game A marks only game A's notices read; game B's stay unread.
// 0121 (Paul, 6 Dec): only NON-chat notices (the chat has its own read state), and version-aware: (id, rev) as loaded.
type N = { id: string; profile_id: string; match_id: string | null; kind: string; rev: number; read_at: string | null };
function fake(rows: N[], opts: { failRead?: boolean; failMark?: boolean; refreshBeforeMark?: string } = {}) {
  const calls: { fn: string; args: { p_items: { id: string; rev: number }[] } }[] = [];
  const client = {
    from: () => ({ select: () => ({ eq: (c1: string, v1: string) => ({ eq: (c2: string, v2: string) => ({ neq: (_k: string, notKind: string) => ({ is: async () => {
      if (opts.failRead) return { data: null, error: { message: "TypeError: Failed to fetch" } };
      const f: Record<string, string> = { [c1]: v1, [c2]: v2 };
      return { data: rows.filter((r) => r.profile_id === f.profile_id && r.match_id === f.match_id && r.kind !== notKind && r.read_at === null).map((r) => ({ id: r.id, rev: r.rev })), error: null };
    } }) }) }) }) }),
    rpc: async (fn: string, args: { p_items: { id: string; rev: number }[] }) => {
      calls.push({ fn, args });
      if (opts.failMark) return { data: null, error: { message: "x" } };
      if (opts.refreshBeforeMark) { const r = rows.find((x) => x.id === opts.refreshBeforeMark)!; r.rev += 1; }   // refreshed in place meanwhile
      const stale: string[] = [];
      // mark_notices_read_v (0121): the caller's own unread rows with that id AND that version
      for (const it of args.p_items) {
        const r = rows.find((x) => x.id === it.id && x.profile_id === "rana");
        if (r && r.read_at === null) { if (r.rev === it.rev) r.read_at = "now"; else stale.push(r.id); }
      }
      return { data: { marked: 0, stale, unknown: [] }, error: null };
    },
  };
  return { client: client as never, calls };
}
const rows = (): N[] => [
  { id: "a1", profile_id: "rana", match_id: "A", kind: "join_request", rev: 1, read_at: null },
  { id: "a2", profile_id: "rana", match_id: "A", kind: "player_joined", rev: 1, read_at: null },
  { id: "ac", profile_id: "rana", match_id: "A", kind: "match_message", rev: 1, read_at: null },   // A's chat notice
  { id: "a0", profile_id: "rana", match_id: "A", kind: "player_left", rev: 1, read_at: "earlier" },
  { id: "b1", profile_id: "rana", match_id: "B", kind: "join_request", rev: 1, read_at: null },
  { id: "n1", profile_id: "rana", match_id: null, kind: "booking_changed", rev: 1, read_at: null },
  { id: "k1", profile_id: "karim", match_id: "A", kind: "join_request", rev: 1, read_at: null },
];

describe("markGameNoticesRead (H11, 0121)", () => {
  it("opening game A marks exactly A's own unread non-chat notices, with their versions", async () => {
    const t = rows(); const { client, calls } = fake(t);
    expect(await markGameNoticesRead(client, "rana", "A")).toEqual(["a1", "a2"]);
    expect(calls).toEqual([{ fn: "mark_notices_read_v", args: { p_items: [{ id: "a1", rev: 1 }, { id: "a2", rev: 1 }] } }]);
    for (const id of ["ac", "b1", "n1", "k1"]) expect(t.find((r) => r.id === id)!.read_at).toBeNull();
  });
  it("opening a game never clears its chat (the chat notice and the conversation stay unread)", async () => {
    const t = rows(); const { client } = fake(t);
    await markGameNoticesRead(client, "rana", "A");
    expect(t.find((r) => r.id === "ac")!.read_at).toBeNull();
  });
  it("a notice refreshed between loading and marking stays unread and is not reported as marked", async () => {
    const t = rows(); const { client } = fake(t, { refreshBeforeMark: "a2" });
    expect(await markGameNoticesRead(client, "rana", "A")).toEqual(["a1"]);
    expect(t.find((r) => r.id === "a2")!.read_at).toBeNull();
  });
  it("a second visit with nothing new calls nothing", async () => {
    const t = rows(); const { client, calls } = fake(t);
    await markGameNoticesRead(client, "rana", "A");
    calls.length = 0;
    expect(await markGameNoticesRead(client, "rana", "A")).toEqual([]);
    expect(calls).toEqual([]);
  });
  it("a failed read or mark marks nothing and reports nothing marked (retried on the next visit)", async () => {
    for (const o of [{ failRead: true }, { failMark: true }]) {
      const t = rows(); const { client } = fake(t, o);
      expect(await markGameNoticesRead(client, "rana", "A")).toEqual([]);
    }
  });
  it("a thrown error (no connection on the server) never breaks the page", async () => {
    const client = { from: () => { throw new Error("boom"); }, rpc: vi.fn() } as never;
    expect(await markGameNoticesRead(client, "rana", "A")).toEqual([]);
  });
  it("the game page uses it with its own game id and never the unversioned calls", () => {
    const page = readFileSync("src/app/matches/[id]/page.tsx", "utf8");
    expect(page).toContain("markGameNoticesRead(supabase as never, user.id, id)");
    expect(page).not.toMatch(/mark_notifications_read|mark_notices_read_for|mark_messages_read/);
    expect(page).toContain("<NoticesRead marked={marked.join(\",\")} />");
  });
});
