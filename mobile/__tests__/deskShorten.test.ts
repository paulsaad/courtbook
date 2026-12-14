/** Draft 0148 shortening: the choices offered and the server's refusals in words. Money is never computed here. */
import { shortenChoices, shortenErrorText } from "../lib/desk/shorten";
import { serverSource, type RpcClient } from "../lib/desk/source";

const b = { start_at: "2026-12-12T16:00:00Z", end_at: "2026-12-12T18:00:00Z" };   // 18:00–20:00 Beirut, 2 h
const before = Date.parse("2026-12-12T10:00:00Z");

describe("shortenChoices", () => {
  it("before the start: later starts, earlier ends, both; on the grid; at least the minimum; strictly shorter", () => {
    const c = shortenChoices(b, 30, 60, before).map((x) => `${x.start.slice(11, 16)}-${x.end.slice(11, 16)}`);
    expect(c).toEqual(["16:00-17:00", "16:00-17:30", "16:30-17:30", "16:30-18:00", "17:00-18:00"]);
    expect(c).not.toContain("16:00-18:00");
  });
  it("released intervals are exactly the cut parts", () => {
    const x = shortenChoices(b, 30, 60, before).find((y) => y.start.includes("16:30") && y.end.includes("17:30"))!;
    expect(x.releasedBefore).toEqual(["2026-12-12T16:00:00.000Z", "2026-12-12T16:30:00.000Z"]);
    expect(x.releasedAfter).toEqual(["2026-12-12T17:30:00.000Z", "2026-12-12T18:00:00.000Z"]);
  });
  it("started: keeps its start, never ends in the past", () => {
    const c = shortenChoices(b, 30, 60, Date.parse("2026-12-12T17:10:00Z")).map((x) => `${x.start.slice(11, 16)}-${x.end.slice(11, 16)}`);
    expect(c).toEqual(["16:00-17:30"]);
  });
  it("at the minimum already, or ended: nothing", () => {
    expect(shortenChoices({ start_at: b.start_at, end_at: "2026-12-12T17:00:00Z" }, 30, 60, before)).toEqual([]);
    expect(shortenChoices(b, 30, 60, Date.parse("2026-12-12T19:00:00Z"))).toEqual([]);
    expect(shortenChoices(b, 0, 60, before)).toEqual([]);
  });
});

describe("server call and words", () => {
  it("passes the seen times and the request id; an answer without times is an error", async () => {
    const calls: unknown[] = [];
    const db = { rpc: (fn: string, a: unknown) => { calls.push([fn, a]); return Promise.resolve({ data: {}, error: null }); } } as unknown as RpcClient;
    const r = await serverSource(db).shorten("b1", "s", "e", 40, { start: "S0", end: "E0" }, "r1");
    expect(calls).toEqual([["shorten_booking", { p_booking: "b1", p_start: "s", p_end: "e", p_expected_price: 40, p_seen_start: "S0", p_seen_end: "E0", p_request: "r1" }]]);
    expect(r.kind).toBe("error");
  });
  it("D-SH1 refusal says nothing changed and no automatic refund; an unknown failure says check before resending", () => {
    expect(shortenErrorText("collected_exceeds_new_price")).toMatch(/no automatic refund/);
    expect(shortenErrorText("timeout")).toMatch(/Don't send it again before checking/);
  });
});
