// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * The payments CSV is financial data for one signed-in staff member. These tests pin three things: no answer from this
 * route may be stored by a browser or a shared cache; database error text reaches neither the client nor the server log; and authorization
 * and the CSV itself are unchanged (the session's RPC decides which rows exist).
 */

const CLUB = "11111111-2222-4333-8444-555555555555";
let user: { id: string } | null = { id: "staff-1" };
let result: { data: unknown; error: { code?: string; message: string } | null } = { data: [], error: null };
const rpc = vi.fn(async () => result);

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) }, rpc }),
}));

const { GET } = await import("./route");
const get = (qs: string) => GET(new Request(`https://courtbook.test/api/payments.csv${qs}`));

function expectNoStore(res: Response) {
  const cc = res.headers.get("cache-control") ?? "";
  expect(cc).toContain("no-store");
  expect(cc).toContain("private");
  expect(cc).not.toMatch(/\bpublic\b|s-maxage|stale-while-revalidate/);
  expect(res.headers.get("pragma")).toBe("no-cache");
}

let logged: string[] = [];
beforeEach(() => {
  user = { id: "staff-1" }; result = { data: [], error: null }; rpc.mockClear(); logged = [];
  vi.spyOn(console, "error").mockImplementation((m: unknown) => { logged.push(String(m)); });
});
afterEach(() => vi.restoreAllMocks());

describe("/api/payments.csv", () => {
  it("returns the CSV, not storable, with the same columns, escaping and filename as before", async () => {
    result = { data: [{
      payment_id: "p1", booking_id: "b1", status: "paid", provider: "simulated", provider_ref: "r1",
      player_name: "=HYPERLINK(\"x\")", court_name: "Court, 1", start_at: "2026-12-01T10:00:00Z", end_at: "2026-12-01T11:00:00Z",
      amount_usd: -5, fee_usd: 1, total_usd: 6, paid_at: "2026-12-01T09:00:00Z", refunded_at: null, note: "line1\nline2",
    }], error: null };
    const res = await get(`?club=${CLUB}&month=2026-12`);
    expect(res.status).toBe(200);
    expectNoStore(res);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="payments-2026-12.csv"');
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const [head, row] = (await res.text()).split(/\n(?=p1)/);
    expect(head).toBe("payment_id,booking_id,status,provider,provider_ref,player_name,court_name,start_at,end_at,amount_usd,fee_usd,total_usd,paid_at,refunded_at,note");
    expect(row).toBe('p1,b1,paid,simulated,r1,"\'=HYPERLINK(""x"")","Court, 1",2026-12-01T10:00:00Z,2026-12-01T11:00:00Z,-5,1,6,2026-12-01T09:00:00Z,,"line1\nline2"');
    expect(rpc).toHaveBeenCalledWith("payments_list", { p_club: CLUB, p_month: "2026-12-01" });
  });

  it("an empty month is a header-only CSV (non-staff callers get no rows from the RPC: authorization stays in the database)", async () => {
    const res = await get(`?club=${CLUB}&month=2026-11`);
    expect(res.status).toBe(200);
    expectNoStore(res);
    expect((await res.text()).split("\n")).toHaveLength(1);
  });

  it("refuses a signed-out caller, not storable, without calling the database", async () => {
    user = null;
    const res = await get(`?club=${CLUB}&month=2026-12`);
    expect(res.status).toBe(401);
    expectNoStore(res);
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["no parameters", ""],
    ["a club that is not a UUID", "?club=not-a-uuid&month=2026-12"],
    ["a month that does not exist", `?club=${CLUB}&month=2026-13`],
    ["a month in another format", `?club=${CLUB}&month=2026-1`],
  ])("refuses %s with 400, not storable, without calling the database", async (_name, qs) => {
    const res = await get(qs);
    expect(res.status).toBe(400);
    expectNoStore(res);
    expect(await res.text()).toBe("club and month=YYYY-MM required");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("database error text reaches neither the client nor the server log; the log gets a fixed message and the code", async () => {
    const secret = 'relation "payments" does not exist at character 42 (internal detail)';
    result = { data: null, error: { code: "42P01", message: secret } };
    const res = await get(`?club=${CLUB}&month=2026-12`);
    expect(res.status).toBe(500);
    expectNoStore(res);
    const body = await res.text();
    expect(body).toBe("Could not load payments. Please try again.");
    expect(body).not.toContain("relation");
    expect(body).not.toContain("42P01");
    expect(logged).toEqual(["payments.csv: payments_list failed (code 42P01)"]);
    expect(logged.join("\n")).not.toContain("relation");
    expect(logged.join("\n")).not.toContain("internal detail");
  });

  it("an error without a code still logs only the fixed message", async () => {
    result = { data: null, error: { message: "column p.secret_note does not exist" } };
    const res = await get(`?club=${CLUB}&month=2026-12`);
    expect(res.status).toBe(500);
    expectNoStore(res);
    expect(await res.text()).toBe("Could not load payments. Please try again.");
    expect(logged).toEqual(["payments.csv: payments_list failed (code none)"]);
  });
});
