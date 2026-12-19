import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ANDROID_CHANNEL_BY_TEXT, EXPO_RECEIPTS_URL, EXPO_SEND_URL, PUSH_TEXTS, checkReceipts, classifyTickets, sendBatch, toExpoMessage, type Claimed } from "./expo";

const job = (id: number, o: Partial<Claimed> = {}): Claimed => ({
  job_id: id, token: `ExponentPushToken[tok-${id}-xxxxxxxx]`, platform: "ios", title: "MatchSlot", body: "You have a booking update.",
  data: { v: 1, t: "n", id: "n1", r: 1, k: "booking_changed", b: "b1", p: "p1", g: 3 }, ttl: 86400, collapse: "n:n1", badge: 2, ...o,
});
const sync = (id: number, platform: "ios" | "android" = "ios"): Claimed => job(id, { platform, title: null, body: null, ttl: 0, collapse: null, data: { v: 1, t: "r", p: "p1", g: 4, badge: 1, clear: [] }, badge: 1 });

describe("toExpoMessage (D10 texts, TTL, collapse)", () => {
  it("an alert: fixed title and one of the four texts, high priority, TTL 24 h, collapseId and tag, iOS badge", () => {
    const m = toExpoMessage(job(1));
    expect(m).toEqual({ to: job(1).token, data: job(1).data, priority: "high", ttl: 86400, title: "MatchSlot", body: "You have a booking update.",
                        sound: "default", collapseId: "n:n1", tag: "n:n1", badge: 2 });
  });
  it("Android: no badge in the message (the app sets it), and the channel of the text (Aux, #461)", () => {
    const m = toExpoMessage(job(1, { platform: "android" }));
    expect(m.badge).toBeUndefined();
    expect(m.channelId).toBe("bookings");
    const ch = (body: string) => toExpoMessage(job(1, { platform: "android", body })).channelId;
    expect(ch("You have a new message.")).toBe("messages");
    expect(ch("You have new messages.")).toBe("messages");
    expect(ch("You have a game update.")).toBe("games");
    expect(ch("You have a booking update.")).toBe("bookings");
  });
  it("Android: never the old 'default' channel; iOS, badge syncs and token challenges carry no channel", () => {
    for (const body of PUSH_TEXTS) {
      expect(toExpoMessage(job(1, { platform: "android", body })).channelId).not.toBe("default");
      expect(toExpoMessage(job(1, { platform: "ios", body }))).not.toHaveProperty("channelId");
    }
    expect(toExpoMessage(sync(2, "android"))).not.toHaveProperty("channelId");
    const v = job(3, { platform: "android", title: null, body: null, ttl: 600, collapse: null, badge: null, data: { v: 1, t: "v", i: "inst", n: "a".repeat(64) } });
    expect(toExpoMessage(v)).not.toHaveProperty("channelId");
  });
  it("the mapping is total over the six texts and names only channels the app creates (mobile/lib/push/PushRoot.tsx)", () => {
    expect(Object.keys(ANDROID_CHANNEL_BY_TEXT).sort()).toEqual([...PUSH_TEXTS].sort());
    const src = readFileSync(join(__dirname, "..", "..", "..", "mobile", "lib", "push", "PushRoot.tsx"), "utf8");
    const block = src.match(/ANDROID_CHANNELS = \[([\s\S]*?)\] as const;/);
    expect(block).not.toBeNull();
    const appIds = [...block![1].matchAll(/id: "([a-z]+)"/g)].map((x) => x[1]).sort();
    expect(appIds).toEqual(["account", "bookings", "games", "lessons", "messages"]);   // 0157: account (#514); 0159: lessons
    for (const c of Object.values(ANDROID_CHANNEL_BY_TEXT)) expect(appIds).toContain(c);
  });
  it("an Android alert whose text has no channel is refused, not sent to a fallback channel", () => {
    expect(() => toExpoMessage(job(1, { platform: "android", body: "You have an update." }))).toThrow("push_text_refused");
  });
  it("0135: a token challenge is data-only (no title, body, sound or badge) with its own TTL; text on it is refused", () => {
    const v = job(3, { title: null, body: null, ttl: 600, collapse: null, badge: null, data: { v: 1, t: "v", i: "inst", n: "a".repeat(64) } });
    expect(toExpoMessage(v)).toEqual({ to: v.token, data: v.data, priority: "high", ttl: 600, ...(v.platform === "ios" ? { _contentAvailable: true } : {}) });
    const va = { ...v, platform: "android" as const };
    expect(toExpoMessage(va)).toEqual({ to: va.token, data: va.data, priority: "high", ttl: 600 });
    expect(() => toExpoMessage({ ...v, title: "MatchSlot", body: "You have a booking update." })).toThrow("push_text_refused");
    expect(() => toExpoMessage({ ...v, badge: 2 })).toThrow("push_text_refused");
  });
  it("a badge sync: no title or body, TTL 0; iOS carries the badge, Android only data", () => {
    expect(toExpoMessage(sync(2))).toEqual({ to: sync(2).token, data: sync(2).data, priority: "high", ttl: 0, badge: 1 });
    expect(toExpoMessage(sync(2, "android"))).toEqual({ to: sync(2).token, data: sync(2, "android").data, priority: "high", ttl: 0 });
  });
  it("refuses any text outside the six (defence in depth: a name, a club, an amount never reaches a lock screen)", () => {
    for (const body of ["Jana sent you a message", "Your booking at Batroun is confirmed", "", null]) {
      expect(() => toExpoMessage(job(1, { body }))).toThrow("push_text_refused");
    }
    expect(() => toExpoMessage(job(1, { title: "Batroun Club" }))).toThrow("push_text_refused");
    expect([...PUSH_TEXTS].sort()).toEqual(["You have a booking update.", "You have a game update.", "You have a lesson update.", "You have a new message.", "You have an account update.", "You have new messages."]);   // 0157: account; 0159: lesson
  });
});

describe("classifyTickets (Expo's per-message answers)", () => {
  it("ok tickets, permanent and transient errors, unknown codes", () => {
    const jobs = [job(1), job(2), job(3), job(4), job(5)];
    const body = { data: [
      { status: "ok", id: "XXXX-1" },
      { status: "error", message: "token for Jana", details: { error: "DeviceNotRegistered" } },
      { status: "error", details: { error: "MessageRateExceeded" } },
      { status: "error", details: { error: "InvalidCredentials" } },
      { status: "error", details: { error: "<script>" } },
    ] };
    expect(classifyTickets(jobs, body)).toEqual([
      { job: 1, ok: true, ticket: "XXXX-1" },
      { job: 2, ok: false, error: "DeviceNotRegistered", transient: false },
      { job: 3, ok: false, error: "MessageRateExceeded", transient: true },
      { job: 4, ok: false, error: "InvalidCredentials", transient: true },   // 19 Dec: our credentials: retried and reported, not dropped
      { job: 5, ok: false, error: "unknown", transient: true },
    ]);
  });
  it("a list of the wrong length or shape: every job transient, never ok", () => {
    for (const body of [{ data: [] }, { data: [{ status: "ok", id: "a" }] }, {}, null, { data: "x" }]) {
      expect(classifyTickets([job(1), job(2)], body).every((r) => !r.ok && r.transient)).toBe(true);
    }
  });
});

describe("sendBatch (one Expo request)", () => {
  it("posts the batch to Expo's send endpoint and maps the answers", async () => {
    const post = vi.fn(async () => ({ status: 200, json: { data: [{ status: "ok", id: "T1" }, { status: "ok", id: "T2" }] } }));
    expect(await sendBatch(post, [job(1), sync(2)], 1000)).toEqual([{ job: 1, ok: true, ticket: "T1" }, { job: 2, ok: true, ticket: "T2" }]);
    expect(post).toHaveBeenCalledWith(EXPO_SEND_URL, [toExpoMessage(job(1)), toExpoMessage(sync(2))], expect.any(AbortSignal));
  });
  it("a partial batch failure: only the refused jobs fail", async () => {
    const post = vi.fn(async () => ({ status: 200, json: { data: [{ status: "ok", id: "T1" }, { status: "error", details: { error: "DeviceNotRegistered" } }] } }));
    const r = await sendBatch(post, [job(1), job(2)], 1000);
    expect(r.map((x) => x.ok)).toEqual([true, false]);
  });
  it("rate limit (429), outage (5xx), network error, timeout and a lost answer: every job transient (retried, bounded by the database)", async () => {
    for (const post of [
      vi.fn(async () => ({ status: 429, json: null })),
      vi.fn(async () => ({ status: 503, json: null })),
      vi.fn(async () => { throw new TypeError("fetch failed"); }),
      vi.fn(async () => { throw new DOMException("timeout", "TimeoutError"); }),
    ]) {
      const r = await sendBatch(post, [job(1), job(2)], 1000);
      expect(r.every((x) => !x.ok && x.transient)).toBe(true);
    }
  });
  it("a 4xx other than 429 (our request is wrong): permanent, not retried", async () => {
    const r = await sendBatch(vi.fn(async () => ({ status: 400, json: { errors: [{ code: "VALIDATION_ERROR" }] } })), [job(1)], 1000);
    expect(r).toEqual([{ job: 1, ok: false, error: "http_400", transient: false }]);
  });
  it("19 Dec: our push access token refused (401/403): retried (not dropped), whole batch", async () => {
    for (const status of [401, 403]) {
      const r = await sendBatch(vi.fn(async () => ({ status, json: null })), [job(1), job(2)], 1000);
      expect(r).toEqual([1, 2].map((j) => ({ job: j, ok: false, error: `http_${status}`, transient: true })));
    }
  });
  it("a job whose text is refused is failed for good and never sent; the rest go out", async () => {
    const post = vi.fn(async () => ({ status: 200, json: { data: [{ status: "ok", id: "T2" }] } }));
    const r = await sendBatch(post, [job(1, { body: "Jana: see you at 6" }), job(2)], 1000);
    expect(r).toEqual([{ job: 1, ok: false, error: "text_refused", transient: false }, { job: 2, ok: true, ticket: "T2" }]);
    expect((post.mock.calls[0] as unknown[])[1]).toHaveLength(1);
  });
  it("never more than 100 per request", async () => {
    await expect(sendBatch(vi.fn(), Array.from({ length: 101 }, (_, i) => job(i)), 1000)).rejects.toThrow("batch_too_large");
  });
});

describe("checkReceipts", () => {
  it("asks for the tickets and maps ok and errors; a missing receipt is asked again later", async () => {
    const post = vi.fn(async () => ({ status: 200, json: { data: { T1: { status: "ok" }, T2: { status: "error", details: { error: "DeviceNotRegistered" } } } } }));
    const r = await checkReceipts(post, [{ job_id: 1, ticket: "T1" }, { job_id: 2, ticket: "T2" }, { job_id: 3, ticket: "T3" }], 1000);
    expect(r).toEqual([{ job: 1, ok: true }, { job: 2, ok: false, error: "DeviceNotRegistered" }]);
    expect(post).toHaveBeenCalledWith(EXPO_RECEIPTS_URL, { ids: ["T1", "T2", "T3"] }, expect.any(AbortSignal));
  });
  it("an outage records nothing (checked again later)", async () => {
    expect(await checkReceipts(vi.fn(async () => ({ status: 503, json: null })), [{ job_id: 1, ticket: "T1" }], 1000)).toEqual([]);
    expect(await checkReceipts(vi.fn(async () => { throw new Error("x"); }), [{ job_id: 1, ticket: "T1" }], 1000)).toEqual([]);
  });
});
