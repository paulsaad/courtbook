jest.mock("expo-updates", () => ({ channel: "production" }));
jest.mock("../lib/supabase", () => ({ supabase: {} }));
jest.mock("../lib/secureStorage", () => ({ ChunkedSecureStore: {} }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "unused" }));
import type { Attempt, Lookup, ReserveResult } from "../lib/reserve";
import { FIXTURE_ACCOUNT_ID, REFUSAL_WORDS, __setFaultsAvailableForTests, __setGateForTests, currentFault, faultRefusal, faultsAvailable, setFault, withLookupFault, withReserveFault } from "../lib/testFaults";
import { PendingReservations, storageKey, type Deps, type Selection } from "../lib/pendingReservation";

const a: Attempt = { token: "tok-1", mode: "at_desk", clubId: "club", courtId: "c0000000-0000-4000-8000-00000000c0c0", start: new Date("2026-11-15T14:30:00Z"), end: new Date("2026-11-15T16:00:00Z"), quote: null };
const booked: ReserveResult = { kind: "reserved", value: { bookingId: "b1", paymentId: null, holdExpiresAt: null, already: false, confirmed: true, recorded: null as never } };

const allow = async () => ({ ok: true as const });
beforeEach(() => { __setGateForTests(allow); });
afterEach(() => { __setFaultsAvailableForTests(true); setFault("off"); __setGateForTests(null); });

describe("test faults", () => {
  test("on the production channel: not offered, cannot be turned on, everything passes straight through", async () => {
    __setFaultsAvailableForTests(false);
    expect(faultsAvailable()).toBe(false); // jest's __DEV__ is true, so the real check is forced off here
    expect(setFault("answer-lost")).toBe(false);
    expect(currentFault()).toBe("off");
    const real = jest.fn(async () => booked);
    expect(await withReserveFault(real, a)).toBe(booked);
    const look = jest.fn(async (): Promise<Lookup> => ({ kind: "absent" }));
    expect(await withLookupFault(look, "t")).toEqual({ kind: "absent" });
  });

  test("answer lost: the reservation is really sent exactly once, its answer dropped; lookups not sent", async () => {
    __setFaultsAvailableForTests(true);
    setFault("answer-lost");
    const real = jest.fn(async () => booked);
    const r = await withReserveFault(real, a);
    expect(real).toHaveBeenCalledTimes(1);
    expect(r.kind).toBe("uncertain");
    const look = jest.fn();
    expect(await withLookupFault(look, "tok-1")).toEqual({ kind: "unreachable" });
    expect(look).not.toHaveBeenCalled();
  });

  test("request lost: nothing is sent", async () => {
    __setFaultsAvailableForTests(true);
    setFault("request-lost");
    const real = jest.fn(async () => booked);
    expect((await withReserveFault(real, a)).kind).toBe("uncertain");
    expect(real).not.toHaveBeenCalled();
  });

  test("off: passes straight through", async () => {
    __setFaultsAvailableForTests(true);
    const real = jest.fn(async () => booked);
    expect(await withReserveFault(real, a)).toBe(booked);
  });

  test("end to end with the store: answer lost → unresolved and stored; fault off → found by its token, one booking", async () => {
    __setFaultsAvailableForTests(true);
    const disk = new Map<string, string>();
    const db = new Map<string, string>(); // token → booking id
    const sent: string[] = [];
    const deps: Deps = {
      storage: { getItem: async (k) => disk.get(k) ?? null, setItem: async (k, v) => { disk.set(k, v); }, removeItem: async (k) => { disk.delete(k); } },
      reserve: (x) => withReserveFault(async (y) => { sent.push(y.token); db.set(y.token, db.get(y.token) ?? `b-${db.size + 1}`); return { kind: "reserved", value: { bookingId: db.get(y.token)!, paymentId: null, holdExpiresAt: null, already: false, confirmed: true, recorded: null as never } }; }, x),
      lookup: (t) => withLookupFault(async (u) => (db.has(u) ? { kind: "found", bookingId: db.get(u)!, status: "confirmed" } : { kind: "absent" }), t),
      newAttempt: (x) => ({ ...x, token: "tok-1" }),
      session: async () => ({ userId: "u1", token: "jwt-u1" }),
      isOnline: () => true,
      now: () => 0,
      onAuthLost: () => {},
    };
    const s = new PendingReservations(deps);
    await s.setUser("u1");
    setFault("answer-lost");
    const sel: Selection = { key: "k", mode: "at_desk", clubId: "club", clubName: "Club", timezone: "Asia/Beirut", courtId: "c0000000-0000-4000-8000-00000000c0c0", courtName: "Padel 1", date: "2026-11-15", start: "2026-11-15T14:30:00.000Z", minutes: 90, price: 45 };
    await s.submit(sel, "u1");
    await s.check();
    await s.check();
    expect(s.mine()?.token).toBe("tok-1");
    expect(disk.has(storageKey("u1"))).toBe(true);
    setFault("off");
    await s.check();
    expect(s.getState().outcome).toMatchObject({ kind: "booked", bookingId: "b-1" });
    expect(sent).toEqual(["tok-1"]);
    expect(db.size).toBe(1);
    s.dispose();
  });
});

describe("fixture-only gate (13 Dec): synthetic accounts at fixture clubs, staging app only", () => {
  const real = () => jest.fn(async () => booked);
  test("G1 a real account (not @courtbook.test): the fault does not act; the reservation and its answer go through", async () => {
    __setGateForTests(async () => ({ ok: false, why: "account" }));
    setFault("answer-lost");
    const r = real();
    expect(await withReserveFault(r, a)).toBe(booked);
    expect(r).toHaveBeenCalledTimes(1);
    expect(faultRefusal()).toBe(REFUSAL_WORDS.account);
  });
  test("G2 a real club (no fixture generation): request-lost does not drop the request", async () => {
    __setGateForTests(async () => ({ ok: false, why: "club" }));
    setFault("request-lost");
    const r = real();
    expect(await withReserveFault(r, a)).toBe(booked);
    expect(r).toHaveBeenCalledTimes(1);
    expect(faultRefusal()).toBe(REFUSAL_WORDS.club);
  });
  test("G3 the gate itself fails (offline, error): treated as not synthetic; sent normally", async () => {
    __setGateForTests(async () => { throw new Error("network"); });
    setFault("answer-lost");
    expect(await withReserveFault(real(), a)).toBe(booked);
  });
  test("G4 lookups are held back only for an attempt the fault acted on", async () => {
    setFault("answer-lost");
    await withReserveFault(real(), a);                                     // acted on tok-1
    const look = jest.fn(async (): Promise<Lookup> => ({ kind: "absent" }));
    expect(await withLookupFault(look, "tok-1")).toEqual({ kind: "unreachable" });
    expect(await withLookupFault(look, "other-token")).toEqual({ kind: "absent" });   // not faulted: checked normally
    setFault("off");
    expect(await withLookupFault(look, "tok-1")).toEqual({ kind: "absent" });
  });
  test("G5 an attempt refused by the gate is never held back afterwards", async () => {
    __setGateForTests(async () => ({ ok: false, why: "account" }));
    setFault("answer-lost");
    await withReserveFault(real(), a);
    const look = jest.fn(async (): Promise<Lookup> => ({ kind: "absent" }));
    expect(await withLookupFault(look, "tok-1")).toEqual({ kind: "absent" });
  });
  test("G6 the real gate: the session email and the club's server-set fixture mark, read at reservation time", () => {
    const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "../lib/testFaults.ts"), "utf8") as string;
    expect(src).toContain('if (!FIXTURE_ACCOUNT_ID.test(user?.id ?? "") || !/@courtbook\\.test$/i.test(user?.email ?? "")) return { ok: false, why: "account" };');
    expect(src).toContain('.from("clubs").select("fixture_generation").eq("id", clubId)');
    expect(src).toContain('!/^dfx-090-/.test(club?.fixture_generation ?? "")');
    expect(src).toContain('let available = installedVariant === "staging";');
    expect(src).not.toMatch(/TEST_BUILD/);
  });
});

it("G7 the fixture account id pattern: dfx-090 club fixture ids only", () => {
  expect(FIXTURE_ACCOUNT_ID.test("df090100-0000-4000-8000-000000000001")).toBe(true);
  expect(FIXTURE_ACCOUNT_ID.test("df091200-0000-4000-8000-000000000009")).toBe(true);
  for (const x of ["d80f0000-0000-4000-8000-0000000000d8", "de00000a-0000-4000-8000-0000000000da", "df090100-0000-4000-8000-0000000000ab", "DF090100-0000-4000-8000-000000000001", ""]) expect(FIXTURE_ACCOUNT_ID.test(x)).toBe(false);
});
