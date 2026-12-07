import { describe, expect, it } from "vitest";
import { ALREADY_SAVED, bookWalkIn, requestFor, requestLanded, type WalkIn } from "./walkInRequest";

const w: WalkIn = { club: "c", court: "k", start: "2026-12-09T08:00:00.000Z", end: "2026-12-09T09:00:00.000Z", name: "Ali  Haddad", phone: "" };
let n = 0; const id = () => `id-${++n}`;

describe("requestFor: one id per submission", () => {
  it("a retry of the same submission keeps its id", () => {
    const a = requestFor(null, w, id); expect(requestFor(a, { ...w }, id).id).toBe(a.id);
  });
  it("spacing in the name does not make a new submission", () => {
    const a = requestFor(null, w, id); expect(requestFor(a, { ...w, name: " Ali Haddad " }, id).id).toBe(a.id);
  });
  it("any changed detail is a new submission (new id)", () => {
    const a = requestFor(null, w, id);
    for (const c of [{ court: "k2" }, { start: "2026-12-09T08:30:00.000Z" }, { end: "x" }, { name: "Ali H" }, { phone: "70" }, { club: "c2" }])
      expect(requestFor(a, { ...w, ...c }, id).id).not.toBe(a.id);
  });
});

describe("bookWalkIn", () => {
  it("sends the request id and reports a replay", async () => {
    const calls: [string, Record<string, unknown>][] = [];
    const r = await bookWalkIn(async (fn, a) => { calls.push([fn, a]); return { data: [{ booking_id: "b", replayed: true }], error: null }; }, w, "rid");
    expect(calls).toEqual([["staff_book_req", expect.objectContaining({ p_request: "rid", p_club: "c", p_court: "k", p_phone: null })]]);
    expect(r.replayed).toBe(true); expect(ALREADY_SAVED).toMatch(/Nothing was booked twice/);
  });
  it("falls back to staff_book only when the function does not exist (before 0128)", async () => {
    const fns: string[] = [];
    const r = await bookWalkIn(async (fn) => { fns.push(fn); return fn === "staff_book_req" ? { data: null, error: { message: "not found", code: "PGRST202" } } : { data: "b", error: null }; }, w, "rid");
    expect(fns).toEqual(["staff_book_req", "staff_book"]); expect(r.legacy).toBe(true); expect(r.error).toBeNull();
  });
  it("never falls back on a refusal (slot_taken, forbidden, request_conflict)", async () => {
    for (const m of ["slot_taken", "forbidden", "request_conflict"]) {
      const fns: string[] = [];
      const r = await bookWalkIn(async (fn) => { fns.push(fn); return { data: null, error: { message: m, code: "P0001" } }; }, w, "rid");
      expect(fns).toEqual(["staff_book_req"]); expect(r.error?.message).toBe(m);
    }
  });
});

describe("requestLanded: only this submission, never another desk's booking", () => {
  it("true when the request has its booking, false when not, null when it cannot tell", async () => {
    expect(await requestLanded(async () => ({ data: [{ booking_id: "b" }], error: null }), "c", "r")).toBe(true);
    expect(await requestLanded(async () => ({ data: [], error: null }), "c", "r")).toBe(false);
    expect(await requestLanded(async () => ({ data: null, error: { message: "x" } }), "c", "r")).toBeNull();
    expect(await requestLanded(async () => { throw new Error("offline"); }, "c", "r")).toBeNull();
    expect(await requestLanded(async () => ({ data: null, error: { message: "nf", code: "PGRST202" } }), "c", "r")).toBeNull();
  });
});
