// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * 28 Dec (Paul: a deleted account reads nothing; "do not assume that checking Supabase Auth alone proves the account is
 * still active"). The website's routes that act for a signed-in person WITH THE SERVER KEY check the database too
 * (accountOpen), the same states as the database's gate (supabase/migrations/0175_closed_account_reads.sql).
 */
vi.mock("server-only", () => ({}));
let authUser: string | null = "u-1";
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { getUser: async () => ({ data: { user: authUser ? { id: authUser } : null }, error: null }) } }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
const { accountOpen } = await import("@/lib/supabase/accountOpen");
const real = await vi.importActual<typeof import("@/lib/supabase/accountOpen")>("@/lib/supabase/accountOpen");
const { playerFromBearer } = await import("@/lib/supabase/bearer");
const GOOD = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJtZSJ9.c2lnbmF0dXJl";
const req = () => new Request("https://x.example/api", { method: "POST", headers: { authorization: `Bearer ${GOOD}` } });

beforeEach(() => { vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://p.supabase.co"); vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon"); authUser = "u-1"; vi.mocked(accountOpen).mockReset(); vi.mocked(accountOpen).mockResolvedValue("open"); });

describe("accountOpen (the database's answer, fail closed)", () => {
  const reader = (answer: { data: unknown; error: unknown } | Error) => {
    const seen: Record<string, unknown> = {};
    return { seen, db: { from: (t: string) => { seen.table = t; return { select: (c: string) => { seen.select = c; return { eq: (k: string, v: string) => { seen.eq = [k, v]; return { in: (k2: string, v2: readonly string[]) => { seen.in = [k2, v2]; return { limit: async () => { if (answer instanceof Error) throw answer; return answer; } }; } }; } }; } }; } } };
  };
  it("no open deletion record: open; a record: blocked; a failed read or a throw: unknown; no id: unknown", async () => {
    const r1 = reader({ data: [], error: null });
    expect(await real.accountOpen("u-1", r1.db as never)).toBe("open");
    expect(r1.seen).toEqual({ table: "account_deletions", select: "status", eq: ["subject_id", "u-1"], in: ["status", real.BLOCKED_STATES] });
    expect(await real.accountOpen("u-1", reader({ data: [{ status: "requested" }], error: null }).db as never)).toBe("blocked");
    expect(await real.accountOpen("u-1", reader({ data: null, error: { message: "timeout" } }).db as never)).toBe("unknown");
    expect(await real.accountOpen("u-1", reader(new Error("network")).db as never)).toBe("unknown");
    expect(await real.accountOpen("", reader({ data: [], error: null }).db as never)).toBe("unknown");
  });
  it("the blocked states are exactly the database gate's (draft 128: the reversible 24 hours included)", () => {
    const sql = readFileSync("supabase/migrations/0175_closed_account_reads.sql", "utf8");
    const m = /d\.status in \(([^)]*)\)/.exec(sql);
    expect(m).not.toBeNull();
    const db = m![1].split(",").map((x) => x.trim().replace(/'/g, ""));
    expect([...real.BLOCKED_STATES]).toEqual(db);
  });
});

describe("playerFromBearer: Auth AND the database", () => {
  it("open: the player; blocked or unknown: refused (null), even though Auth accepted the token", async () => {
    expect((await playerFromBearer(req()))?.userId).toBe("u-1");
    for (const s of ["blocked", "unknown"] as const) {
      vi.mocked(accountOpen).mockResolvedValueOnce(s);
      expect(await playerFromBearer(req())).toBeNull();
    }
    expect(vi.mocked(accountOpen)).toHaveBeenCalledWith("u-1");
  });
  it("the deletion routes (deletionFlow) are reached by a closing account: the database is not asked", async () => {
    vi.mocked(accountOpen).mockResolvedValue("blocked");
    expect((await playerFromBearer(req(), { deletionFlow: true }))?.userId).toBe("u-1");
    expect(vi.mocked(accountOpen)).not.toHaveBeenCalled();
  });
});

describe("every route that acts with the server key for a signed-in person checks the database (source scan)", () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const routes = walk("src/app/api").filter((p) => p.endsWith("route.ts"));
  // the deletion flow itself (Paul's allowlist): reached by a closing account on purpose
  const DELETION = new Set(["src/app/api/account/apple-delete/route.ts", "src/app/api/account/apple-token/route.ts", "src/app/api/account/close/route.ts"]);
  it("a route that identifies a person (getUser / playerFromBearer / photoCaller) and uses the server key checks accountOpen, or is a deletion route", () => {
    const offenders: string[] = [];
    for (const p of routes) {
      const s = readFileSync(p, "utf8");
      const identifies = /auth\.getUser\(|playerFromBearer\(|photoCaller\(/.test(s);
      const serverKey = /createAdminClient\(/.test(s) || /playerFromBearer\(|photoCaller\(/.test(s);
      if (!identifies || !serverKey || DELETION.has(p)) continue;
      const checked = /accountOpen\(/.test(s)
        || (/playerFromBearer\(request\)/.test(s) && !/deletionFlow/.test(s))      // bearer.ts checks by default
        || /photoCaller\(/.test(s);                                               // caller.ts checks (both branches)
      if (!checked) offenders.push(p);
    }
    expect(offenders).toEqual([]);
  });
  it("only the deletion routes opt out of the database check (deletionFlow)", () => {
    const optOut = routes.filter((p) => /deletionFlow/.test(readFileSync(p, "utf8")));
    expect(optOut.sort()).toEqual(["src/app/api/account/apple-delete/route.ts", "src/app/api/account/apple-token/route.ts"]);
  });
  it("bearer.ts and the photo caller check the database themselves", () => {
    expect(readFileSync("src/lib/supabase/bearer.ts", "utf8")).toMatch(/!opts\.deletionFlow && \(await accountOpen\(user\.id\)\) !== "open"/);
    expect(readFileSync("src/lib/playerPhoto/caller.ts", "utf8")).toMatch(/accountOpen\(user\.id\)\) !== "open"/);
  });
});

describe("which routes a closing account may still reach", () => {
  // every route under api/account that takes the app's token is a step of deleting the account: each must say so, or a
  // person whose request runs is refused "Delete my account now…" at that step (found 28 Dec: the intent route)
  it("every api/account route with the app's token is marked as part of the deletion; no other route is", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const files = (readdirSync("src", { recursive: true }) as string[]).map((f) => f.replace(/\\/g, "/"))
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f) && f !== "lib/supabase/bearer.ts");
    const uses = files.map((f) => ({ f, calls: readFileSync(`src/${f}`, "utf8").match(/playerFromBearer\([^)]*\)/g) ?? [] })).filter((x) => x.calls.length);
    const flow = uses.filter((x) => x.calls.every((c) => /deletionFlow: true/.test(c))).map((x) => x.f).sort();
    expect(flow).toEqual(uses.filter((x) => x.f.startsWith("app/api/account/")).map((x) => x.f).sort());
    expect(flow).toEqual(["app/api/account/apple-delete/intent/route.ts", "app/api/account/apple-delete/route.ts", "app/api/account/apple-token/route.ts"]);
  });
});
