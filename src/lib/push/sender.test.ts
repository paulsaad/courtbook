import { describe, expect, it, vi } from "vitest";
import { runPushSender, type PushDb } from "./sender";
import type { Post } from "./expo";

const PREP = { events: 2, notice_jobs: 1, chat_jobs: 0, syncs: 1, busy: false };
const claimed = (id: number, t: "n" | "r" = "n") => ({
  job_id: id, token: `ExponentPushToken[tok-${id}-xxxxxxxx]`, platform: "ios",
  title: t === "n" ? "MatchSlot" : null, body: t === "n" ? "You have a game update." : null,
  data: t === "n" ? { v: 1, t: "n", id: "x", r: 1, k: "join_request", m: "g", p: "p", g: 1 } : { v: 1, t: "r", p: "p", g: 2, badge: 0, clear: [] },
  ttl: t === "n" ? 86400 : 0, collapse: t === "n" ? "n:x" : null, badge: 0,
});

function fakeDb(o: { prep?: unknown; claims?: unknown[][]; claimError?: string; recordError?: string; due?: unknown[]; prepError?: string; remindersError?: string } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  let c = 0;
  const db: PushDb = {
    rpc: (fn, args) => {
      calls.push({ fn, args });
      const a = (() => {
        if (fn === "reminders_tick" && o.remindersError) return { data: null, error: { code: o.remindersError } };
        if (fn === "push_prepare") return o.prepError ? { data: null, error: { code: o.prepError } } : { data: [o.prep ?? PREP], error: null };
        if (fn === "claim_push_work") return o.claimError ? { data: null, error: { code: o.claimError } } : { data: o.claims?.[c++] ?? [], error: null };
        if (fn === "record_push_results") return o.recordError ? { data: null, error: { code: o.recordError } } : { data: 1, error: null };
        if (fn === "push_receipts_due") return { data: o.due ?? [], error: null };
        if (fn === "record_push_receipts") return { data: 1, error: null };
        if (fn === "push_maintenance") return { data: {}, error: null };
        return { data: null, error: { code: "PGRST202" } };
      })();
      return Promise.resolve(a);
    },
  };
  return { db, calls };
}
const okPost: Post = async (_u, body) => ({ status: 200, json: { data: (body as unknown[]).map((_, i) => ({ status: "ok", id: `T${i}` })) } });

describe("runPushSender (one run)", () => {
  it("prepare, claim, send, record, receipts, maintenance, in that order; only the sender's seven functions", async () => {
    const { db, calls } = fakeDb({ claims: [[claimed(1), claimed(2, "r")]] });
    const report = vi.fn(async () => {});
    const run = await runPushSender(db, okPost, report);
    expect(run).toMatchObject({ prepared: PREP, claimed: 2, sent: 2, retrying: 0, failed: 0, maintenance: true });
    expect(calls.map((c) => c.fn)).toEqual(["reminders_tick", "push_prepare", "claim_push_work", "record_push_results", "push_receipts_due", "push_maintenance"]);
    expect(calls[3].args).toEqual({ p_results: [{ job: 1, ok: true, ticket: "T0" }, { job: 2, ok: true, ticket: "T1" }] });
    expect(new Set(calls.map((c) => c.fn))).toEqual(new Set(["reminders_tick", "push_prepare", "claim_push_work", "record_push_results", "push_receipts_due", "push_maintenance"]));
    expect(report).not.toHaveBeenCalled();
  });
  it("another run holds the lock (busy): stops after prepare", async () => {
    const { db, calls } = fakeDb({ prep: { ...PREP, busy: true } });
    await runPushSender(db, okPost, vi.fn(async () => {}));
    expect(calls.map((c) => c.fn)).toEqual(["reminders_tick", "push_prepare"]);
  });
  it("Expo down: results recorded as transient (bounded retries in the database), the run goes on", async () => {
    const { db, calls } = fakeDb({ claims: [[claimed(1)]] });
    const run = await runPushSender(db, async () => ({ status: 503, json: null }), vi.fn(async () => {}));
    expect(run).toMatchObject({ claimed: 1, sent: 0, retrying: 1 });
    expect(calls.find((c) => c.fn === "record_push_results")?.args).toEqual({ p_results: [{ job: 1, ok: false, error: "http_503", transient: true }] });
  });
  it("a permanent refusal is reported by code only; DeviceNotRegistered as a disabled device", async () => {
    const report = vi.fn(async () => {});
    const { db } = fakeDb({ claims: [[claimed(1), claimed(2)]] });
    const post: Post = async () => ({ status: 200, json: { data: [{ status: "error", message: "ExponentPushToken[tok-1] is not registered", details: { error: "DeviceNotRegistered" } }, { status: "error", details: { error: "InvalidCredentials" } }] } });
    await runPushSender(db, post, report);
    // 19 Dec: InvalidCredentials is ours (retried); still reported, once per run
    expect(report.mock.calls).toEqual([["pushDeviceDisabled", "DeviceNotRegistered"], ["pushSendFailed", "InvalidCredentials"]]);
    expect(JSON.stringify(report.mock.calls)).not.toContain("ExponentPushToken");
  });
  it("recording fails after Expo accepted (a lost record): reported; the jobs stay claimed and are sent again later (at least once)", async () => {
    const report = vi.fn(async () => {});
    const { db, calls } = fakeDb({ claims: [[claimed(1)], [claimed(2)]], recordError: "57014" });
    await runPushSender(db, okPost, report);
    expect(report).toHaveBeenCalledWith("pushRunFailed", "57014");
    expect(calls.filter((c) => c.fn === "claim_push_work")).toHaveLength(1);   // no further claims in this run
  });
  it("a full batch claims again within the budget, at most maxBatches", async () => {
    const full = Array.from({ length: 100 }, (_, i) => claimed(i + 1));
    const { db, calls } = fakeDb({ claims: [full, full, full, full, full, full] });
    await runPushSender(db, okPost, vi.fn(async () => {}), { maxBatches: 3 });
    expect(calls.filter((c) => c.fn === "claim_push_work")).toHaveLength(3);
  });
  it("starts no claim once the budget is spent", async () => {
    let t = 0;
    const full = Array.from({ length: 100 }, (_, i) => claimed(i + 1));
    const { db, calls } = fakeDb({ claims: [full, full, full] });
    const post: Post = async (u, b) => { t += 30_000; return okPost(u, b, new AbortController().signal); };
    await runPushSender(db, post, vi.fn(async () => {}), { budgetMs: 40_000, now: () => t });
    expect(calls.filter((c) => c.fn === "claim_push_work")).toHaveLength(2);
  });
  it("malformed answers are failures, never treated as empty", async () => {
    for (const o of [{ prep: { events: "1" } }, { claims: [[{ job_id: 1 }]] }]) {
      const report = vi.fn(async () => {});
      await runPushSender(fakeDb(o).db, okPost, report);
      expect((report.mock.calls as unknown[][])[0]?.[0]).toBe("pushRunFailed");
    }
  });
  it("receipts: DeviceNotRegistered recorded and reported", async () => {
    const report = vi.fn(async () => {});
    const { db, calls } = fakeDb({ due: [{ job_id: 9, ticket: "T9" }] });
    const post: Post = async (url) => url.includes("getReceipts")
      ? { status: 200, json: { data: { T9: { status: "error", details: { error: "DeviceNotRegistered" } } } } }
      : { status: 200, json: { data: [] } };
    await runPushSender(db, post, report);
    expect(calls.find((c) => c.fn === "record_push_receipts")?.args).toEqual({ p_receipts: [{ job: 9, ok: false, error: "DeviceNotRegistered" }] });
    expect(report).toHaveBeenCalledWith("pushDeviceDisabled", "DeviceNotRegistered");
  });
  it("reminders (draft): absent before the stage → ignored; a failure is reported and the push run still goes on", async () => {
    const quiet = fakeDb({ claims: [[]] });
    const r1: string[] = [];
    await runPushSender(quiet.db, async () => ({ status: 200, json: async () => ({ data: [] }) }) as never, async (k: string) => { r1.push(k); });
    expect(r1).toEqual([]);
    const failing = fakeDb({ claims: [[]], remindersError: "42501" });
    const r2: string[] = [];
    await runPushSender(failing.db, async () => ({ status: 200, json: async () => ({ data: [] }) }) as never, async (k: string, c?: string) => { r2.push(`${k}:${c}`); });
    expect(r2).toContain("pushRunFailed:42501");
    expect(failing.calls.map((c) => c.fn)).toContain("push_prepare");
  });
});
