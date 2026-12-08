import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const run = vi.fn();
vi.mock("@/lib/push/sender", () => ({ runPushSender: (...a: unknown[]) => run(...a) }));
const client = vi.fn();
vi.mock("@/lib/push/client", () => ({ createPushSenderClient: (...a: unknown[]) => client(...a) }));
vi.mock("@/lib/report", () => ({ report: vi.fn(async () => {}) }));
const admin = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: (...a: unknown[]) => admin(...a) }));

const SECRET = "s".repeat(40);
const req = (auth?: string) => new Request("http://localhost/api/internal/push/send", { headers: auth ? { authorization: auth } : {} });
const env = { ...process.env };

describe("/api/internal/push/send (0124 sender route)", () => {
  beforeEach(() => { run.mockReset(); client.mockReset(); admin.mockReset(); run.mockResolvedValue({ claimed: 0 }); client.mockReturnValue({ rpc: vi.fn() }); });
  afterEach(() => { process.env = { ...env }; });
  const GET = async (h?: string) => (await import("./route")).GET(req(h));

  it("no CRON_SECRET: not configured; a wrong bearer: 401; nothing runs", async () => {
    delete process.env.CRON_SECRET;
    expect((await GET(`Bearer ${SECRET}`)).status).toBe(503);
    process.env.CRON_SECRET = SECRET;
    expect((await GET("Bearer nope")).status).toBe(401);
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
});
