// @vitest-environment node
/**
 * The deletion retry route with the REAL server SDK and the real options (baseOptions, environment "production"), and a
 * transport that records the bytes that would go to Sentry. The database is a mock whose errors and rows carry fake
 * personal data. Proves, on the wire (not on a mocked SDK):
 *   - the cron check-ins: in_progress then ok/error, slug "deletion-retry", the monitor schedule, environment production;
 *   - deletion reports: only the fixed messages with a code tag; no account id, email, name or error text;
 *   - an exception thrown out of the run, as Next.js reports it (captureRequestError): message withheld.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as Sentry from "@sentry/nextjs";
import { createTransport, type BaseTransportOptions } from "@sentry/core";
import { baseOptions, WITHHELD } from "@/lib/monitoring";
import { reportsSettled } from "@/lib/report";
import { RETRY_SCHEDULE } from "./monitor";

const SUBJECT = "d8600000-0000-4000-8000-0000000000aa";   // an account id: must never be sent
const PII = `Jana Probe probe@example.invalid +961 70 123 456 ${SUBJECT}`;
const SECRETS = ["Jana", "probe@example.invalid", "70 123 456", SUBJECT, "d8600000", "Bearer", "s".repeat(40)];
const SECRET = "s".repeat(40);

type Rpc = (args: Record<string, unknown>) => { data?: unknown; error?: { message: string; code?: string; details?: string; hint?: string } | null };
let rpc: Record<string, Rpc>;
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => ({ data: null, error: null, ...(rpc[fn]?.(args) ?? (fn === "deliver_pending_notices" || fn === "recover_booking_confirmation" ? { error: { code: "PGRST202" } } : {})) }),   // 0119 and 0123 not applied unless a test says so
    // 0119's "is the queue here?" probe: absent unless a test says so (then a missing function means before 0119)
    from: () => ({ select: async () => ({ data: null, count: null, error: { code: "PGRST205", message: "not found" } }) }),
    auth: { admin: { updateUserById: async () => ({ error: null }), deleteUser: async () => ({ error: null }) } },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));

const wire: string[] = [];
beforeAll(() => {
  Sentry.init({
    ...baseOptions("https://publickey@o1.ingest.sentry.io/1", "production"),
    release: "0123abc",
    transport: (o: BaseTransportOptions) => createTransport(o, async (req) => {
      wire.push(typeof req.body === "string" ? req.body : new TextDecoder().decode(req.body));
      return { statusCode: 200 };
    }),
  });
});
afterAll(async () => { await Sentry.close(); });
beforeEach(() => { wire.length = 0; process.env.CRON_SECRET = SECRET; rpc = {}; });

const retry = await import("@/app/api/internal/deletions/retry/route");
const req = (auth = `Bearer ${SECRET}`) => new Request("https://courtbook.example/api/internal/deletions/retry", { headers: { authorization: auth } });

/** Every JSON line of every envelope sent so far, with the envelope item type it follows. */
function items(): Array<{ type: string; body: Record<string, unknown> }> {
  const out: Array<{ type: string; body: Record<string, unknown> }> = [];
  for (const env of wire) {
    const lines = env.split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
    for (let i = 1; i + 1 < lines.length; i += 2) out.push({ type: String(lines[i].type), body: lines[i + 1] });
  }
  return out;
}
const checkIns = () => items().filter((i) => i.type === "check_in").map((i) => i.body);
const events = () => items().filter((i) => i.type === "event").map((i) => i.body);
async function settle() { await reportsSettled(); expect(await Sentry.flush(10000)).toBe(true); }
function leaks() { const all = wire.join("\n"); return SECRETS.filter((s) => all.includes(s)); }

describe("deletion retry monitoring, real SDK on the wire (environment production)", () => {
  it("a successful run with one account needing attention: in_progress → ok, one fixed report, no account id", { timeout: 20000 }, async () => {
    rpc = {
      deletions_due: () => ({ data: [] }),
      deletions_needing_attention: () => ({ data: [{ subject_id: SUBJECT, reason: "held", email: "probe@example.invalid" }] }),
    };
    const res = await retry.GET(req());
    expect(res.status).toBe(200);
    await settle();

    const c = checkIns();
    expect(c.map((x) => x.status)).toEqual(["in_progress", "ok"]);
    expect(c.every((x) => x.monitor_slug === "deletion-retry" && x.environment === "production" && x.release === "0123abc")).toBe(true);
    expect(c[1].check_in_id).toBe(c[0].check_in_id);
    expect(c[0].monitor_config).toMatchObject({ schedule: { type: "crontab", value: RETRY_SCHEDULE }, checkin_margin: 20, max_runtime: 2, timezone: "Etc/UTC" });
    expect(typeof c[1].duration).toBe("number");
    // a check-in carries the monitor fields only
    for (const x of c) expect(Object.keys(x).every((k) => ["check_in_id", "monitor_slug", "status", "duration", "monitor_config", "release", "environment", "contexts"].includes(k))).toBe(true);

    const e = events();
    expect(e.map((x) => `${x.message} | ${(x.tags as Record<string, string>).area} ${(x.tags as Record<string, string>).code}`)).toEqual(["account: deletion needs attention | account held"]);
    expect(e[0].environment).toBe("production");
    expect(leaks()).toEqual([]);
  });

  it("a failing run whose database errors carry personal data: error check-in, reports by code only", { timeout: 20000 }, async () => {
    rpc = {
      deletions_due: () => ({ data: [SUBJECT] }),
      claim_deletion: () => ({ error: { message: PII, details: PII, hint: PII, code: "23505" } }),
      deletions_needing_attention: () => ({ error: { message: PII, code: "42501" } }),
      record_deletion_worker_run: () => ({ error: { message: PII, code: "57014" } }),
    };
    const res = await retry.GET(req());
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain(SUBJECT);
    await settle();

    expect(checkIns().map((x) => x.status)).toEqual(["in_progress", "error"]);
    expect(events().map((x) => `${x.message} | ${(x.tags as Record<string, string>).code}`).sort()).toEqual([
      "account: deletion step failed | 42501",
      "account: deletion step failed | 57014",
    ]);
    expect(leaks()).toEqual([]);
  });

  it("an exception thrown out of the run (reported by Next.js): error check-in, message withheld", { timeout: 20000 }, async () => {
    rpc = { promote_due_requests: () => { throw new Error(`connection to ${PII} failed`); } };
    let thrown: unknown;
    await retry.GET(req()).catch((e) => { thrown = e; });
    expect(thrown).toBeInstanceOf(Error);
    // what instrumentation.ts's onRequestError does with it
    Sentry.captureRequestError(thrown, { path: "/api/internal/deletions/retry?account=" + SUBJECT, method: "GET", headers: { authorization: `Bearer ${SECRET}` } },
      { routerKind: "App Router", routePath: "/api/internal/deletions/retry", routeType: "route" });
    await settle();

    expect(checkIns().map((x) => x.status)).toEqual(["in_progress", "error"]);
    const e = events();
    expect(e).toHaveLength(1);
    expect((e[0].exception as { values: { value: string }[] }).values.map((v) => v.value)).toEqual([WITHHELD]);
    expect((e[0].request as { url?: string } | undefined)?.url ?? "").not.toContain("?");
    expect(leaks()).toEqual([]);
  });

  it("unauthenticated and unconfigured calls send nothing at all (a stopped schedule shows as missed)", { timeout: 20000 }, async () => {
    expect((await retry.GET(req("Bearer wrong"))).status).toBe(401);
    delete process.env.CRON_SECRET;
    expect((await retry.GET(req())).status).toBe(503);
    await settle();
    expect(wire).toEqual([]);
  });
});
