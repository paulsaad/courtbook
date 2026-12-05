import { describe, expect, it, vi } from "vitest";
import { countLabel, readNoticeCounts } from "./noticeCounts";

type R = { data: unknown; error: { code?: string; message?: string } | null };
function client(rpc: R, heads: { notices?: number | null; messages?: number | null; error?: unknown } = {}) {
  const head = (k: "neq" | "eq") => async () => ({ count: k === "neq" ? heads.notices ?? null : heads.messages ?? null, error: heads.error ?? null });
  return {
    rpc: vi.fn(async () => rpc),
    from: vi.fn(() => ({ select: () => ({ eq: () => ({ is: () => ({ neq: head("neq"), eq: head("eq") }) }) }) })),
  };
}

describe("readNoticeCounts (Bell and Messages)", () => {
  it("reads unread_notice_counts (0119)", async () => {
    expect(await readNoticeCounts(client({ data: { notices: 3, messages: 1 }, error: null }) as never, "u")).toEqual({ notices: 3, messages: 1 });
    expect(await readNoticeCounts(client({ data: [{ notices: 0, messages: 0 }], error: null }) as never, "u")).toEqual({ notices: 0, messages: 0 });
  });
  it("before 0119 (function missing): the same two numbers from count-only reads", async () => {
    const c = client({ data: null, error: { code: "PGRST202" } }, { notices: 4, messages: 2 });
    expect(await readNoticeCounts(c as never, "u")).toEqual({ notices: 4, messages: 2 });
    expect(c.from).toHaveBeenCalledTimes(2);
  });
  it("a failed or malformed read answers null (the caller keeps what it shows), never zero", async () => {
    expect(await readNoticeCounts(client({ data: null, error: { message: "Failed to fetch" } }) as never, "u")).toBeNull();
    expect(await readNoticeCounts(client({ data: { notices: "3", messages: 0 }, error: null }) as never, "u")).toBeNull();
    expect(await readNoticeCounts(client({ data: null, error: { code: "PGRST202" } }, { notices: 1, messages: null }) as never, "u")).toBeNull();
    expect(await readNoticeCounts(client({ data: null, error: { code: "PGRST202" } }, { notices: 1, messages: 1, error: { message: "x" } }) as never, "u")).toBeNull();
    const throwing = { rpc: () => { throw new Error("offline"); }, from: vi.fn() };
    expect(await readNoticeCounts(throwing as never, "u")).toBeNull();
  });
  it("labels cap at 99+", () => { expect(countLabel(7)).toBe("7"); expect(countLabel(99)).toBe("99"); expect(countLabel(100)).toBe("99+"); });
});
