import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const run = vi.fn();
vi.mock("@/lib/push/sender", () => ({ runPushSender: (...a: unknown[]) => run(...a) }));
const client = vi.fn();
vi.mock("@/lib/push/client", () => ({ createPushSenderClient: (...a: unknown[]) => client(...a) }));
vi.mock("@/lib/report", () => ({ report: vi.fn(async () => {}) }));
const checkIns: { status: string }[] = [];
vi.mock("@sentry/nextjs", () => ({ captureCheckIn: (c: { status: string }) => { checkIns.push(c); return "ci-1"; }, flush: async () => true }));
const admin = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: (...a: unknown[]) => admin(...a) }));

const SECRET = "s".repeat(40);
const req = (auth?: string) => new Request("http://localhost/api/internal/push/send", { headers: auth ? { authorization: auth } : {} });
const env = { ...process.env };

describe("/api/internal/push/send (0124 sender route)", () => {
  beforeEach(() => { checkIns.length = 0; run.mockReset(); client.mockReset(); admin.mockReset(); run.mockResolvedValue({ claimed: 0 }); client.mockReturnValue({ rpc: vi.fn() }); });
  afterEach(() => { process.env = { ...env }; });
  const GET = async (h?: string) => (await import("./route")).GET(req(h));

  it("no CRON_SECRET: not configured; a wrong bearer: 401; nothing runs", async () => {
    delete process.env.CRON_SECRET;
    expect((await GET(`Bearer ${SECRET}`)).status).toBe(503);
    process.env.CRON_SECRET = SECRET;
    expect((await GET("Bearer nope")).status).toBe(401);
    expect(run).not.toHaveBeenCalled();
  });
  it("0158: the database tick's HMAC token is accepted when fresh, refused when stale, forged or for another secret", async () => {
    const { tickTokenMac } = await import("@/lib/push/tickToken");
    process.env.CRON_SECRET = SECRET; process.env.PUSH_ENABLED = "0";
    const now = Math.floor(Date.now() / 1000);
    const tok = (e: number, k = SECRET) => `Bearer v1.${e}.${tickTokenMac(k, e)}`;
    expect(await (await GET(tok(now))).json()).toEqual({ skipped: "disabled" });          // authorized, then the kill switch
    expect((await GET(tok(now - 121))).status).toBe(401);                                 // older than the window
    expect((await GET(tok(now + 121))).status).toBe(401);                                 // from the future
    expect((await GET(tok(now, "t".repeat(40)))).status).toBe(401);                       // signed with another secret
    expect((await GET(`Bearer v1.${now}.${"0".repeat(64)}`)).status).toBe(401);           // forged
    expect(run).not.toHaveBeenCalled();
  });
  it("the kill switch: PUSH_ENABLED off answers skipped and sends nothing", async () => {
    process.env.CRON_SECRET = SECRET; process.env.PUSH_ENABLED = "0"; process.env.EXPO_ACCESS_TOKEN = "x";
    expect(await (await GET(`Bearer ${SECRET}`)).json()).toEqual({ skipped: "disabled" });
    expect(run).not.toHaveBeenCalled();
  });
  it("enabled without the Expo token or the push_sender credential: not configured, never the service role", async () => {
    process.env.CRON_SECRET = SECRET; process.env.PUSH_ENABLED = "1"; process.env.SUPABASE_SERVICE_ROLE_KEY = "service";
    delete process.env.EXPO_ACCESS_TOKEN;
    expect((await GET(`Bearer ${SECRET}`)).status).toBe(503);
    process.env.EXPO_ACCESS_TOKEN = "x"; client.mockReturnValue(null);
    expect((await GET(`Bearer ${SECRET}`)).status).toBe(503);
    expect(run).not.toHaveBeenCalled();
    expect(admin).not.toHaveBeenCalled();
  });
  it("configured: runs once with the push_sender client and answers the counts", async () => {
    process.env.CRON_SECRET = SECRET; process.env.PUSH_ENABLED = "1"; process.env.EXPO_ACCESS_TOKEN = "x";
    run.mockResolvedValue({ claimed: 3, sent: 3 });
    const res = await GET(`Bearer ${SECRET}`);
    expect(await res.json()).toEqual({ claimed: 3, sent: 3 });
    expect(run).toHaveBeenCalledTimes(1);
    expect(admin).not.toHaveBeenCalled();
  });

  describe("monitoring (0.9.0): scheduler failure and a scheduler that stops", () => {
    it("unauthorized, unconfigured secret or push off: no check-in at all (no monitor exists while push is off)", async () => {
      delete process.env.CRON_SECRET; await GET(`Bearer ${SECRET}`);
      process.env.CRON_SECRET = SECRET; await GET("Bearer nope");
      process.env.PUSH_ENABLED = "0"; await GET(`Bearer ${SECRET}`);
      expect(checkIns).toEqual([]);
    });
    it("enabled but not configured: in_progress then error (a misconfigured sender alerts)", async () => {
      process.env.CRON_SECRET = SECRET; process.env.PUSH_ENABLED = "1"; delete process.env.EXPO_ACCESS_TOKEN;
      await GET(`Bearer ${SECRET}`);
      expect(checkIns.map((c) => c.status)).toEqual(["in_progress", "error"]);
    });
    it("a healthy run: in_progress then ok; another run holding the lock (busy) is healthy too", async () => {
      process.env.CRON_SECRET = SECRET; process.env.PUSH_ENABLED = "1"; process.env.EXPO_ACCESS_TOKEN = "x";
      run.mockResolvedValue({ prepared: { busy: false }, claimed: 1, sent: 1 });
      await GET(`Bearer ${SECRET}`);
      run.mockResolvedValue({ prepared: { busy: true }, claimed: 0 });
      await GET(`Bearer ${SECRET}`);
      expect(checkIns.map((c) => c.status)).toEqual(["in_progress", "ok", "in_progress", "ok"]);
    });
    it("a step that failed (prepare unreadable, or a reported run failure) or a thrown run: error", async () => {
      process.env.CRON_SECRET = SECRET; process.env.PUSH_ENABLED = "1"; process.env.EXPO_ACCESS_TOKEN = "x";
      run.mockResolvedValue({ prepared: null, claimed: 0 });
      await GET(`Bearer ${SECRET}`);
      run.mockImplementation(async (_db: unknown, _post: unknown, rep: (k: string, c?: string) => Promise<void>) => { await rep("pushRunFailed", "claim"); return { prepared: { busy: false }, claimed: 0 }; });
      await GET(`Bearer ${SECRET}`);
      run.mockRejectedValue(new Error("boom"));
      await expect(GET(`Bearer ${SECRET}`)).rejects.toThrow("boom");
      expect(checkIns.map((c) => c.status)).toEqual(["in_progress", "error", "in_progress", "error", "in_progress", "error"]);
    });
  });
});

