// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 0112 retention in the deletion retry run (review of 5779e43, blocker): tokens past their 72 hours are deleted
 *   - whatever the Apple configuration or the key (Apple off, key missing: still swept, with the service key only);
 *   - FIRST and within their own budget: a slow or unavailable Apple cannot use up the run before the sweep;
 *   - and a sweep that fails is a failed run (500 "apple_tokens"), never silent.
 */
vi.mock("server-only", () => ({}));
const order: string[] = [];
let expireAnswer: () => Promise<{ data: unknown; error: unknown }>;
let configured: boolean;
let appleHangs: boolean;
const reported: unknown[] = [];

vi.mock("@/lib/deletion/pipeline", () => ({
  processDeletion: async () => ({ result: "done" }),
  serviceDeps: async () => ({
    rpc: async (fn: string) => {
      order.push(fn);
      if (fn === "apple_token_expire") return expireAnswer();
      if (fn === "promote_due_requests") return { data: 0, error: null };
      if (fn === "deletions_due") return { data: [], error: null };
      if (fn === "deletions_needing_attention") return { data: [], error: null };
      return { data: null, error: null };
    },
  }),
}));
vi.mock("@/lib/deletion/monitor", () => ({ startRetryCheckIn: () => undefined, finishRetryCheckIn: async () => {} }));
vi.mock("@/lib/report", () => ({ report: async (...a: unknown[]) => { reported.push(a); } }));
vi.mock("@/lib/apple/routeDeps", () => ({
  appleTokenSetup: () => (configured ? {} : null),
  appleTokenRevokeDeps: () => ({
    rpc: async (fn: string) => {
      order.push(`apple:${fn}`);
      if (appleHangs) await new Promise<never>(() => {});
      return { data: [], error: null };
    },
    vault: {}, revoke: async () => ({ ok: true }), alert: async () => {},
  }),
}));
const route = await import("./route");
const call = () => route.GET(new Request("https://x.test/api/internal/deletions/retry", { headers: { authorization: `Bearer ${"s".repeat(40)}` } }));

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "s".repeat(40));
  order.length = 0; reported.length = 0; configured = false; appleHangs = false;
  expireAnswer = async () => ({ data: 0, error: null });
});

describe("deletion retry run: 0112 retention", () => {
  it("Apple NOT configured (or the key missing): expired tokens are still deleted, and alerted", async () => {
    expireAnswer = async () => ({ data: 2, error: null });
    const res = await call();
    expect(res.status).toBe(200);
    expect(order).toContain("apple_token_expire");
    expect(order.some((f) => f.startsWith("apple:"))).toBe(false);          // no Apple work without configuration
    expect((await res.json()).apple).toEqual({ revoked: 0, retry: 0, expired: 2, swept: 2 });
    expect(reported).toContainEqual(["appleRevocationExpired", "account", { code: "sweep" }]);
  });
  it("configured: the sweep runs BEFORE any Apple work", async () => {
    configured = true;
    await call();
    expect(order.indexOf("apple_token_expire")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("apple_token_expire")).toBeLessThan(order.indexOf("apple:apple_token_claim"));
  });
  it("Apple hanging cannot prevent the sweep, and the run still ends (its own budgets)", async () => {
    vi.useFakeTimers();
    try {
      configured = true; appleHangs = true;
      expireAnswer = async () => ({ data: 1, error: null });
      const p = call();
      await vi.advanceTimersByTimeAsync(20_000);
      const res = await p;
      expect(order).toContain("apple_token_expire");
      expect(res.status).toBe(200);                                         // a cut-off revocation pass is not a failure
      expect((await res.json()).apple.swept).toBe(1);
    } finally { vi.useRealTimers(); }
  });
  it("a sweep that hangs is cut off at its own budget, and the run reports the failure", async () => {
    vi.useFakeTimers();
    try {
      expireAnswer = () => new Promise<never>(() => {});
      const p = call();
      await vi.advanceTimersByTimeAsync(20_000);
      const res = await p;
      expect(res.status).toBe(500);
      expect((await res.json()).problems).toContain("apple_tokens");
    } finally { vi.useRealTimers(); }
  });
  it("a sweep the database refuses is a failed run (500 apple_tokens), never silent", async () => {
    expireAnswer = async () => ({ data: null, error: { code: "57014", message: "canceling statement" } });
    const res = await call();
    expect(res.status).toBe(500);
    expect((await res.json()).problems).toContain("apple_tokens");
  });
  it("before 0112 is applied (no function): nothing to sweep and nothing wrong", async () => {
    expireAnswer = async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).apple).toBeUndefined();
  });
});
