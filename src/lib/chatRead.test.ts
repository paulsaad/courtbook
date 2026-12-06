import { describe, expect, it, vi } from "vitest";
import { loadThread, markThreadRead, shownUpTo } from "./chatRead";

const client = (answers: Record<string, { data: unknown; error: { code?: string; message?: string } | null }>) => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  return { calls, rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return answers[fn] ?? { data: null, error: null }; }) };
};
const row = (id: string, seq?: number) => ({ id, seq, profile_id: "p", name: "P", body: "hi", created_at: "2026-12-06T10:00:00Z" });

describe("chat read state (0121)", () => {
  it("reads the numbered thread (newest 200)", async () => {
    const c = client({ conversation_messages: { data: [row("a", 4), row("b", 5)], error: null } });
    expect(await loadThread(c, "G")).toEqual({ rows: [row("a", 4), row("b", 5)], numbered: true });
    expect(c.calls).toEqual([{ fn: "conversation_messages", args: { p_match: "G", p_after_seq: null, p_before_seq: null, p_limit: 200 } }]);
  });
  it("before 0121 falls back to the old list, without numbers", async () => {
    const c = client({ conversation_messages: { data: null, error: { code: "PGRST202" } }, match_messages_list: { data: [row("a")], error: null } });
    expect(await loadThread(c, "G")).toEqual({ rows: [row("a")], numbered: false });
  });
  it("any other failure is a failed read (no fallback that could hide it)", async () => {
    const c = client({ conversation_messages: { data: null, error: { code: "57014" } } });
    expect(await loadThread(c, "G")).toEqual({ rows: null, numbered: false });
    expect(c.calls.map((x) => x.fn)).toEqual(["conversation_messages"]);
  });
  it("the boundary is the highest number SHOWN, never more", () => {
    expect(shownUpTo([row("a", 7), row("b", 9), row("c", 8)])).toBe(9);
    expect(shownUpTo([row("a")])).toBe(0);
  });
  it("marks up to that number; no number, no call", async () => {
    const c = client({ mark_conversation_read: { data: [{ read_seq: 9, unread: false }], error: null } });
    expect(await markThreadRead(c, "G", 9)).toEqual({ ok: true, unread: false });
    expect(c.calls).toEqual([{ fn: "mark_conversation_read", args: { p_match: "G", p_upto_seq: 9 } }]);
    const d = client({});
    expect(await markThreadRead(d, "G", 0)).toEqual({ ok: false });
    expect(d.calls).toEqual([]);
  });
  it("a refused or failed mark reports failure (nothing changed; retried later), and says when access is gone", async () => {
    expect(await markThreadRead(client({ mark_conversation_read: { data: null, error: { message: "no_access" } } }), "G", 3)).toEqual({ ok: false, noAccess: true });
    expect(await markThreadRead(client({ mark_conversation_read: { data: null, error: { message: "Failed to fetch" } } }), "G", 3)).toEqual({ ok: false, noAccess: false });
    expect(await markThreadRead({ rpc: () => { throw new Error("offline"); } }, "G", 3)).toEqual({ ok: false });
  });

  it("review of #288: an explicit no_access is not a failure: an empty thread flagged noAccess, no fallback", async () => {
    const calls: string[] = [];
    const client = { rpc: async (fn: string) => { calls.push(fn); return { data: null, error: { code: "P0001", message: "no_access" } }; } };
    expect(await loadThread(client, "G")).toEqual({ rows: [], numbered: true, noAccess: true });
    expect(calls).toEqual(["conversation_messages"]);
  });
});
