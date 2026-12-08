import { describe, expect, it } from "vitest";
import { ALREADY_SAVED, PENDING_TTL_MS, beginSubmission, forgetAllDeskWalkIns, purgeNotOwnedBy, bookWalkIn, legacyBookingAllowed, readPending, requestFor, requestLanded, resolveSubmission, type Store, type WalkIn } from "./walkInRequest";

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
  it("uses the request call and reports a replay", async () => {
    const calls: string[] = [];
    const r = await bookWalkIn({ bookReq: async () => { calls.push("staff_book_req"); return { data: [{ booking_id: "b", replayed: true }], error: null }; }, bookOld: async () => { calls.push("staff_book"); return { data: null, error: null }; } });
    expect(calls).toEqual(["staff_book_req"]);
    expect(r.replayed).toBe(true); expect(ALREADY_SAVED).toMatch(/Nothing was booked twice/);
  });
  it("a missing staff_book_req is an ERROR unless this deployment is configured for the old call (never a silent fallback)", async () => {
    const fns: string[] = [];
    const calls = { bookReq: async () => { fns.push("staff_book_req"); return { data: null, error: { message: "not found", code: "PGRST202" } }; }, bookOld: async () => { fns.push("staff_book"); return { data: "b", error: null }; } };
    const refused = await bookWalkIn(calls, false);
    expect(fns).toEqual(["staff_book_req"]); expect(refused.error?.message).toBe("desk_update_required");
    fns.length = 0;
    const legacy = await bookWalkIn(calls, true);
    expect(fns).toEqual(["staff_book_req", "staff_book"]); expect(legacy.legacy).toBe(true); expect(legacy.error).toBeNull();
  });
  it("the flag is read from NEXT_PUBLIC_DESK_LEGACY_BOOKING and is off unless exactly '1'", () => {
    for (const [v, want] of [[undefined, false], ["0", false], ["true", false], ["1", true]] as const) {
      if (v === undefined) delete process.env.NEXT_PUBLIC_DESK_LEGACY_BOOKING; else process.env.NEXT_PUBLIC_DESK_LEGACY_BOOKING = v;
      expect(legacyBookingAllowed()).toBe(want);
    }
    delete process.env.NEXT_PUBLIC_DESK_LEGACY_BOOKING;
  });
  it("never falls back on a refusal (slot_taken, forbidden, request_conflict)", async () => {
    for (const m of ["slot_taken", "forbidden", "request_conflict"]) {
      const fns: string[] = [];
      const r = await bookWalkIn({ bookReq: async () => { fns.push("staff_book_req"); return { data: null, error: { message: m, code: "P0001" } }; }, bookOld: async () => { fns.push("staff_book"); return { data: null, error: null }; } });
      expect(fns).toEqual(["staff_book_req"]); expect(r.error?.message).toBe(m);
    }
  });
});

describe("requestLanded: only this submission, never another desk's booking", () => {
  it("true when the request has its booking, false when not, null when it cannot tell", async () => {
    expect(await requestLanded(async () => ({ data: [{ booking_id: "b" }], error: null }))).toBe(true);
    expect(await requestLanded(async () => ({ data: [], error: null }))).toBe(false);
    expect(await requestLanded(async () => ({ data: null, error: { message: "x" } }))).toBeNull();
    expect(await requestLanded(async () => { throw new Error("offline"); })).toBeNull();
    expect(await requestLanded(async () => ({ data: null, error: { message: "nf", code: "PGRST202" } }))).toBeNull();
  });
});

describe("unresolved submissions survive refresh, closing and other tabs (browser storage)", () => {
  const mem = (): Store & { data: Map<string, string> } => { const data = new Map<string, string>(); return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } }; };
  it("the id is recorded BEFORE sending, and the same details reuse it (another tab, or after a reload)", () => {
    const st = mem();
    const a = beginSubmission(st, w, id, 1000);
    expect(readPending(st, "c", 1000).live.map((p) => p.id)).toEqual([a.id]);
    const again = beginSubmission(st, { ...w, name: " Ali Haddad " }, id, 2000);   // a second tab, a reloaded page
    expect(again.id).toBe(a.id);
    expect(readPending(st, "c", 2000).live).toHaveLength(1);
  });
  it("different details are a separate submission; resolving one keeps the other", () => {
    const st = mem();
    const a = beginSubmission(st, w, id, 1000), b = beginSubmission(st, { ...w, court: "k2" }, id, 1000);
    expect(a.id).not.toBe(b.id);
    resolveSubmission(st, "c", a.id);
    expect(readPending(st, "c", 1000).live.map((p) => p.id)).toEqual([b.id]);
  });
  it("older than 24 hours: dropped from the list and reported once as expired", () => {
    const st = mem();
    const a = beginSubmission(st, w, id, 0);
    const r = readPending(st, "c", PENDING_TTL_MS + 1);
    expect(r.live).toHaveLength(0); expect(r.expired.map((p) => p.id)).toEqual([a.id]);
    expect(readPending(st, "c", PENDING_TTL_MS + 2).expired).toHaveLength(0);
  });
  it("storage refused (private mode): still one id per submission within the page", () => {
    const broken: Store = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
    const a = beginSubmission(broken, { ...w, club: "z" }, id, 1), b = beginSubmission(broken, { ...w, club: "z" }, id, 2);
    expect(b.id).toBe(a.id);
  });
  it("a corrupted stored value is ignored, never trusted", () => {
    const st = mem(); st.data.set("matchslot.desk.walkins.c", "{not json");
    expect(readPending(st, "c", 1).live).toEqual([]);
  });
});

describe("WS10: sign-out removes every unconfirmed walk-in from this browser", () => {
  const mapStore = () => {
    const m = new Map<string, string>();
    return { m, store: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); },
      key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } } as unknown as Store };
  };
  it("every club and every account's list goes (guest names and phones), other keys stay", () => {
    const { m, store } = mapStore();
    beginSubmission(store, { ...w, phone: "70123456" }, id, 1, "c.staffA");
    beginSubmission(store, { ...w, club: "c2", name: "Rana" }, id, 1, "c2.staffB");
    m.set("courtbook:calendar:slug", "{\"view\":\"day\"}");
    m.set("matchslot.desk.walkins.c", "[]");                       // the pre-§4 unscoped list
    expect(forgetAllDeskWalkIns(store)).toBeGreaterThanOrEqual(3);   // + this page's memory copies from earlier tests
    expect([...m.keys()]).toEqual(["courtbook:calendar:slug"]);
    expect([...m.values()].join()).not.toMatch(/70123456|Rana|Ali/);
    expect(readPending(store, "c.staffA", 1).live).toEqual([]);
  });
  it("storage refused (private mode): the memory copy goes too, and nothing throws", () => {
    beginSubmission(null, w, id, 1, "c.staffZ");
    expect(readPending(null, "c.staffZ", 1).live.length).toBe(1);
    expect(forgetAllDeskWalkIns(null)).toBeGreaterThanOrEqual(1);
    expect(readPending(null, "c.staffZ", 1).live).toEqual([]);
  });
});

describe("WS23: on every page, only the signed-in account's unconfirmed walk-ins stay in this browser", () => {
  const mapStore = () => {
    const m = new Map<string, string>();
    return { m, store: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); },
      key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } } as unknown as Store };
  };
  it("another account signs in (any page, any club): the previous account's guest names and phones go; its own stay", () => {
    const { m, store } = mapStore();
    beginSubmission(store, { ...w, phone: "70111111" }, id, 1, "c.staffA");
    beginSubmission(store, { ...w, club: "c2", name: "Rana" }, id, 1, "c2.staffA");
    beginSubmission(store, { ...w, name: "Mine", phone: "70222222" }, id, 1, "c.staffB");
    m.set("matchslot.desk.walkins.c", "[{\"id\":\"x\",\"w\":{\"name\":\"Old\"}}]");   // the pre-§4 unscoped list
    m.set("courtbook:calendar:slug", "{}");
    expect(purgeNotOwnedBy(store, "staffB")).toBeGreaterThanOrEqual(3);
    expect([...m.keys()].sort()).toEqual(["courtbook:calendar:slug", "matchslot.desk.walkins.c.staffB"]);
    expect([...m.values()].join()).not.toMatch(/70111111|Rana|Old/);
    expect(readPending(store, "c.staffB", 1).live.map((p) => p.w.name)).toEqual(["Mine"]);
  });
  it("nobody signed in (a session that expired, a forced sign-out): every list goes", () => {
    const { m, store } = mapStore();
    beginSubmission(store, { ...w, phone: "70333333" }, id, 1, "c.staffA");
    expect(purgeNotOwnedBy(store, null)).toBeGreaterThanOrEqual(1);
    expect([...m.keys()]).toEqual([]);
  });
  it("an account id that merely ends like another's is not taken for it (the whole id after the club is compared)", () => {
    const { m, store } = mapStore();
    beginSubmission(store, { ...w }, id, 1, "c.xstaffB");
    purgeNotOwnedBy(store, "staffB");
    expect([...m.keys()]).toEqual([]);
  });
});
