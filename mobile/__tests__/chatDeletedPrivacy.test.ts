/**
 * WS15 (Main's draft 0171, dev/101-chat-deleted-author c18ce787): a deleted message comes without its author's name for
 * everyone but the author. The app must not give the author away another way: no grouping under the author's run
 * (the run's name would show above it), no author photo; the text is never shown (0042 blanks it; the app shows
 * "Message deleted" even if a stale body were cached).
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn() } }));
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { anonymous, chatRows, mergeMessages, senderKey, type ChatMessage } from "../lib/chat";

const msg = (o: Partial<ChatMessage>): ChatMessage => ({ id: "m", seq: 1, profile_id: "rana", name: "Rana", body: "hi", created_at: "2026-12-24T10:00:00Z", deleted: false, ...o } as ChatMessage);
const rows = (ms: ChatMessage[]) => chatRows(ms, "Asia/Beirut", new Date("2026-12-24T12:00:00Z")).filter((r) => r.kind === "msg") as Extract<ReturnType<typeof chatRows>[number], { kind: "msg" }>[];

describe("deleted by someone else (name withheld by the server)", () => {
  const live1 = msg({ id: "a", seq: 1, created_at: "2026-12-24T10:00:00Z" });
  const gone = msg({ id: "b", seq: 2, created_at: "2026-12-24T10:01:00Z", deleted: true, name: null, body: "" });
  const live2 = msg({ id: "c", seq: 3, created_at: "2026-12-24T10:02:00Z" });
  it("is its own run: never under the author's name above it, and it splits the author's run", () => {
    const r = rows([live1, gone, live2]);
    expect(r.map((x) => [x.key, x.first, x.last])).toEqual([["a", true, true], ["b", true, true], ["c", true, true]]);
    expect(senderKey(gone)).not.toBe(senderKey(live1));
  });
  it("two deleted messages of the same author are not linked to each other either", () => {
    const g2 = msg({ id: "d", seq: 4, created_at: "2026-12-24T10:03:00Z", deleted: true, name: null, body: "" });
    expect(senderKey(gone)).not.toBe(senderKey(g2));
  });
  it("anonymous() only for deleted AND unnamed; the author's own deleted message keeps its run", () => {
    expect(anonymous(gone)).toBe(true);
    const mine = msg({ id: "e", deleted: true, name: "Rana", body: "" });
    expect(anonymous(mine)).toBe(false);
    expect(senderKey(mine)).toBe("rana");
    expect(anonymous(live1)).toBe(false);
  });
  it("a stale cached copy (name and text from before the deletion) is replaced by the server's row on the next read", () => {
    const cached = [msg({ id: "b", seq: 2, name: "Rana", body: "secret", deleted: false })];
    const after = mergeMessages(cached, [{ ...gone }] as never, false);
    expect(after[0]).toMatchObject({ id: "b", deleted: true, name: null, body: "" });
  });
});

describe("the bubble (source checks: the screen file is a route)", () => {
  const src = readFileSync(join(__dirname, "../app/chat/[id].tsx"), "utf8");
  it("no author photo and no author name for an anonymous deleted message", () => {
    expect(src).toContain("id={anonymous(m) ? `#${m.id}` : m.profile_id} name={anonymous(m) ? null : m.name} version={m.blocked || anonymous(m) ? null : photo}");
  });
  it("deleted text is never drawn: 'Message deleted' whatever the body", () => {
    expect(src).toContain('const shown = m.deleted ? "Message deleted"');
  });
  it("the name line falls back to 'Player' (as 0171 expects)", () => {
    expect(src).toContain('const who = mine ? "You" : m.name ?? "Player";');
  });
});

describe("report or block never on a deleted message (Main's review of aux/107, 25 Dec)", () => {
  const { canReportOrBlock } = require("../lib/chat") as typeof import("../lib/chat");
  it("another person's live message: yes; deleted (null author with 0171, or still named before it): no; mine: no; local: no", () => {
    expect(canReportOrBlock({ profile_id: "other", deleted: false }, "me")).toBe(true);
    expect(canReportOrBlock({ profile_id: null, deleted: true }, "me")).toBe(false);
    expect(canReportOrBlock({ profile_id: "other", deleted: true }, "me")).toBe(false);
    expect(canReportOrBlock({ profile_id: "me", deleted: false }, "me")).toBe(false);
    expect(canReportOrBlock({ profile_id: "other", deleted: false, local: true }, "me")).toBe(false);
  });
  it("the screen uses it for both the menu label and the long press", () => {
    const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "../app/chat/[id].tsx"), "utf8");
    expect(src.match(/canReportOrBlock\(m, me\)/g)).toHaveLength(2);
  });
});
