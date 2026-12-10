jest.mock("../lib/supabase", () => ({ supabase: {} }));
jest.mock("../lib/secureStorage", () => ({ ChunkedSecureStore: {} }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "unused" }));
import type { Quote } from "../lib/quote";
import type { Attempt, Lookup, ReserveResult } from "../lib/reserve";
import { CALL_TIMEOUT_MS } from "../lib/reserve";
import { MESSAGES, PendingReservations, ownerBoundLookup, QUIET_MS, RECHECK_MS, SEND_WINDOW_MS, SERVER_STATEMENT_TIMEOUT_MS, storageKey, type Deps, type Selection } from "../lib/pendingReservation";

/**
 * The unresolved-reservation store on its own, with a fake phone storage, a fake database and a
 * clock under the test's control. Each requirement from the 2026-11-14 review has a test here.
 */
type Db = { bookings: Map<string, { id: string; status: string }> };

function world() {
  const disk = new Map<string, string>();
  const db: Db = { bookings: new Map() };
  let clock = 1_000_000;
  let online = true;
  let n = 0;
  const reserveCalls: Attempt[] = [];
  const reserveAuth: string[] = [];          // the token each reservation was sent with
  let latest: PendingReservations | null = null;
  let sessionOverride: { id: string | null } | null = null;   // the phone's stored session, when a test switches it
  let authLost = 0;
  let failWrites = false;
  const lookups: string[] = [];
  const lookupAuth: string[] = [];          // the token each recovery read was sent with
  let nextReserve: (a: Attempt) => Promise<ReserveResult> = async () => ({ kind: "uncertain", failure: { kind: "network", message: "x" } as never });
  let nextLookup: (t: string) => Promise<Lookup> = async (t) => {
    const b = db.bookings.get(t);
    return b ? { kind: "found", bookingId: b.id, status: b.status } : { kind: "absent" };
  };
  const deps: Deps = {
    storage: {
      getItem: async (k) => disk.get(k) ?? null,
      setItem: async (k, v) => { if (failWrites) throw new Error("keychain unavailable"); disk.set(k, v); },
      removeItem: async (k) => { disk.delete(k); },
    },
    reserve: (a, auth) => { reserveCalls.push(a); reserveAuth.push(auth.token); return nextReserve(a); },
    // the stored session follows the store's signed-in account (as the app's session does), unless a test switches it
    session: async () => {
      const id = sessionOverride ? sessionOverride.id : latest?.getState().userId ?? null;
      return id ? { userId: id, token: `jwt-${id}` } : null;
    },
    // as the real ownerBoundLookup: only when the stored session is the owner's (checked without an extra await)
    lookup: (t, owner) => {
      const id = sessionOverride ? sessionOverride.id : latest?.getState().userId ?? null;
      if (id !== owner) return Promise.resolve({ kind: "not-asked" as const });
      lookups.push(t); lookupAuth.push(`jwt-${id}`); return nextLookup(t);
    },
    newAttempt: (a) => ({ ...a, token: `tok-${++n}` }),
    isOnline: () => online,
    now: () => clock,
    onAuthLost: () => { authLost++; },
  };
  return {
    disk, db, deps, reserveCalls, lookups, lookupAuth,
    authLost: () => authLost,
    failWrites: (v: boolean) => { failWrites = v; },
    store: () => (latest = new PendingReservations(deps)),
    reserveAuth,
    sessionAs: (id: string | null) => { sessionOverride = { id }; },
    tick: (ms: number) => { clock += ms; },
    setOnline: (v: boolean) => { online = v; },
    onReserve: (f: typeof nextReserve) => { nextReserve = f; },
    onLookup: (f: typeof nextLookup) => { nextLookup = f; },
  };
}

const sel = (key = "court|16:30|90", clubId = "club"): Selection => ({
  key, mode: "at_desk", clubId, clubName: "Batroun Padel", timezone: "Asia/Beirut", courtId: "c0000000-0000-4000-8000-00000000c0c0", courtName: "Padel 1",
  date: "2026-11-15", start: "2026-11-15T14:30:00.000Z", minutes: 90, price: 45,
  quote: { v: 1, court_id: "c0000000-0000-4000-8000-00000000c0c0", start_at: "2026-11-15T14:30:00.000Z", end_at: "2026-11-15T16:00:00.000Z", payment_mode: "at_desk", currency: "USD",
    court_price: 45, platform_fee: 0, online_amount: 0, at_club_amount: 45, total: 45 },
});
const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const unreachable = async (): Promise<Lookup> => ({ kind: "unreachable" });
const noAnswer = async (): Promise<ReserveResult> => ({ kind: "uncertain", failure: { kind: "network", message: "x" } as never });

afterEach(() => jest.useRealTimers());

describe("1 — the attempt and its token survive leaving the screen and restarting the app", () => {
  test("written to the phone before the request is sent", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    let onDiskWhenSent: string | undefined;
    w.onReserve(async () => { onDiskWhenSent = w.disk.get(storageKey("u1")); return noAnswer(); });
    w.setOnline(true);
    w.onLookup(unreachable);
    await s.submit(sel(), "u1");
    expect(onDiskWhenSent && JSON.parse(onDiskWhenSent).token).toBe("tok-1");
    s.dispose();
  });

  test("app killed mid-send: the next run finds the booking by the same token", async () => {
    const w = world();
    const first = w.store();
    await first.setUser("u1");
    w.onReserve(() => new Promise(() => {})); // never answers: the app dies here
    void first.submit(sel(), "u1");
    await settle();
    first.dispose();
    w.db.bookings.set("tok-1", { id: "b1", status: "confirmed" }); // the request had reached the database
    const next = w.store();
    await next.setUser("u1");
    await settle();
    expect(w.lookups).toEqual(["tok-1"]);
    expect(next.getState().outcome).toMatchObject({ kind: "booked", bookingId: "b1" });
    expect(w.disk.has(storageKey("u1"))).toBe(false);
    expect(w.reserveCalls).toHaveLength(1); // checking never re-sends
    next.dispose();
  });

  test("restored while offline: shown as unresolved; nothing looked up or sent until back online", async () => {
    const w = world();
    const first = w.store();
    await first.setUser("u1");
    w.onReserve(noAnswer);
    w.onLookup(unreachable);
    await first.submit(sel(), "u1");
    first.dispose();
    const lookupsBefore = w.lookups.length;
    w.setOnline(false);
    const next = w.store();
    await next.setUser("u1");
    await settle();
    expect(next.mine()?.token).toBe("tok-1");
    expect(next.getState().phase).toBe("uncertain");
    expect(w.lookups.length).toBe(lookupsBefore);
    w.setOnline(true);
    w.db.bookings.set("tok-1", { id: "b5", status: "confirmed" });
    w.onLookup(async () => ({ kind: "found", bookingId: "b5", status: "confirmed" }));
    next.recheckIfWaiting(); // what the root watcher does on reconnect
    await settle();
    expect(next.getState().outcome).toMatchObject({ kind: "booked", bookingId: "b5" });
    expect(w.reserveCalls).toHaveLength(1);
    next.dispose();
  });

  test("another account on the same phone neither sees nor checks it; the owner gets it back", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(noAnswer);
    w.onLookup(unreachable);
    await s.submit(sel(), "u1");
    const lookupsBefore = w.lookups.length;
    w.onLookup(async () => { throw new Error("must not look up under another account"); });
    await s.setUser("u2");
    expect(s.mine()).toBeNull();
    s.recheckIfWaiting();
    await settle();
    expect(w.lookups.length).toBe(lookupsBefore);
    // u2 may reserve; u1's attempt stays stored
    w.onReserve(async () => ({ kind: "reserved", value: { bookingId: "b-u2", paymentId: null, holdExpiresAt: null, already: false, confirmed: true, recorded: null as never } }));
    expect(await s.submit(sel("other|18:00|60"), "u2")).toBe("sent");
    expect(w.disk.has(storageKey("u1"))).toBe(true);
    w.db.bookings.set("tok-1", { id: "b-u1", status: "confirmed" });
    w.onLookup(async (t) => (w.db.bookings.has(t) ? { kind: "found", bookingId: w.db.bookings.get(t)!.id, status: "confirmed" } : { kind: "absent" }));
    w.tick(QUIET_MS);
    await s.setUser("u1");
    await settle();
    expect(s.getState().outcome).toMatchObject({ kind: "booked", bookingId: "b-u1" });
    s.dispose();
  });
});

describe("3 — nothing else can be reserved while it is unresolved", () => {
  test("any other selection, at this club or another, is refused without sending", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(noAnswer);
    w.onLookup(unreachable);
    await s.submit(sel(), "u1");
    expect(await s.submit(sel("court|18:00|90"), "u1")).toBe("blocked");
    expect(await s.submit(sel("k9|18:00|60", "club-2"), "u1")).toBe("blocked");
    expect(w.reserveCalls).toHaveLength(1);
    s.dispose();
  });

  test("blocked while the first request is still in flight, too", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(() => new Promise(() => {}));
    void s.submit(sel(), "u1");
    await settle();
    expect(await s.submit(sel("k9|18:00|60", "club-2"), "u1")).toBe("blocked");
    expect(w.reserveCalls).toHaveLength(1);
    s.dispose();
  });
});

describe("4 — checking again is safe", () => {
  test("Check now only reads; repeated taps never send the reservation again", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(noAnswer);
    w.onLookup(unreachable);
    await s.submit(sel(), "u1");
    await Promise.all([s.check(), s.check(), s.check()]);
    expect(w.reserveCalls).toHaveLength(1);
    expect(new Set(w.lookups)).toEqual(new Set(["tok-1"]));
    s.dispose();
  });

  test("Check now during the send does nothing", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(() => new Promise(() => {}));
    void s.submit(sel(), "u1");
    await settle();
    await s.check();
    expect(w.lookups).toHaveLength(0);
    s.dispose();
  });

  test("after a reliable 'not booked', trying the same selection again reuses the token", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(noAnswer);
    w.onLookup(async () => ({ kind: "absent" }));
    await s.submit(sel(), "u1");
    w.tick(QUIET_MS);
    await s.check();
    expect(s.getState().outcome).toMatchObject({ kind: "not-booked" });
    w.onReserve(async () => ({ kind: "reserved", value: { bookingId: "b2", paymentId: null, holdExpiresAt: null, already: true, confirmed: true, recorded: null as never } }));
    await s.submit(sel(), "u1");
    expect(w.reserveCalls.map((a) => a.token)).toEqual(["tok-1", "tok-1"]);
    s.dispose();
  });
});

describe("5 — a timeout or a dropped connection never means 'nothing was reserved'", () => {
  test("no answer from the lookup: still unresolved, still stored, looked at again later", async () => {
    jest.useFakeTimers();
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(noAnswer);
    w.onLookup(unreachable);
    await s.submit(sel(), "u1");
    w.tick(10 * 60_000);
    await s.check();
    expect(s.getState().phase).toBe("uncertain");
    expect(s.getState().note).toBe(MESSAGES.uncertain);
    expect(w.disk.has(storageKey("u1"))).toBe(true);
    w.db.bookings.set("tok-1", { id: "b3", status: "confirmed" });
    w.onLookup(async () => ({ kind: "found", bookingId: "b3", status: "confirmed" }));
    await jest.advanceTimersByTimeAsync(RECHECK_MS);
    expect(s.getState().outcome).toMatchObject({ kind: "booked", bookingId: "b3" });
    s.dispose();
  });

  test("'no booking' read too soon after the request is not believed; it is read again once it can be", async () => {
    jest.useFakeTimers();
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(noAnswer);
    let calls = 0;
    // the abandoned request commits a few seconds after the phone gave up
    w.onLookup(async () => (++calls === 1 ? { kind: "absent" } : { kind: "found", bookingId: "late", status: "confirmed" }));
    await s.submit(sel(), "u1"); // looked up at once: absent
    expect(s.getState().phase).toBe("uncertain");
    expect(s.getState().note).toBe(MESSAGES.settling);
    expect(s.getState().outcome).toBeNull();
    w.tick(QUIET_MS);
    await jest.advanceTimersByTimeAsync(QUIET_MS);
    expect(s.getState().outcome).toMatchObject({ kind: "booked", bookingId: "late" });
    s.dispose();
  });

  test("killed mid-send: 'no booking' is not believed until the whole send window has passed", async () => {
    const w = world();
    const first = w.store();
    await first.setUser("u1");
    w.onReserve(() => new Promise(() => {}));
    void first.submit(sel(), "u1");
    await settle();
    first.dispose();
    w.onLookup(async () => ({ kind: "absent" }));
    w.tick(SEND_WINDOW_MS); // not yet the quiet time on top of it
    const next = w.store();
    await next.setUser("u1");
    await settle();
    expect(next.mine()?.token).toBe("tok-1");
    w.tick(QUIET_MS);
    await next.check();
    expect(next.getState().outcome).toMatchObject({ kind: "not-booked", message: MESSAGES.absent });
    next.dispose();
  });
});

describe("6 — cleared only when the outcome is established", () => {
  test("booked: cleared", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(async () => ({ kind: "reserved", value: { bookingId: "b1", paymentId: null, holdExpiresAt: null, already: false, confirmed: true, recorded: null as never } }));
    await s.submit(sel(), "u1");
    expect(s.mine()).toBeNull();
    expect(w.disk.size).toBe(0);
    expect(s.getState().outcome).toMatchObject({ kind: "booked", bookingId: "b1", status: "confirmed" });
  });

  test("refused by the database by name: cleared, with the database's reason", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(async () => ({ kind: "refused", failure: { kind: "refused", message: "That slot was just taken." } as never }));
    await s.submit(sel(), "u1");
    expect(s.mine()).toBeNull();
    expect(w.disk.size).toBe(0);
    expect(s.getState().outcome).toMatchObject({ kind: "not-booked", message: "That slot was just taken." });
  });

  test("'not booked' after the quiet time: cleared, and then a new reservation is allowed", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(noAnswer);
    w.onLookup(async () => ({ kind: "absent" }));
    await s.submit(sel(), "u1");
    expect(w.disk.size).toBe(1);
    w.tick(QUIET_MS);
    await s.check();
    expect(w.disk.size).toBe(0);
    w.onReserve(async () => ({ kind: "reserved", value: { bookingId: "b9", paymentId: null, holdExpiresAt: null, already: false, confirmed: true, recorded: null as never } }));
    expect(await s.submit(sel("k9|18:00|60", "club-2"), "u1")).toBe("sent");
  });

  test("an unreadable stored attempt is KEPT and blocks a new reservation until the player has checked (review 10 Dec)", async () => {
    const w = world();
    w.disk.set(storageKey("u1"), "{not json");
    const s = w.store();
    await s.setUser("u1");
    expect(s.mine()).toBeNull();
    expect(s.getState().damaged).toBe(true);
    expect(w.disk.get(storageKey("u1"))).toBe("{not json");          // not removed: it may hold a committed booking
    w.onReserve(async () => { throw new Error("must not send"); });
    expect(await s.submit(sel(), "u1")).toBe("blocked");
    expect(w.reserveCalls).toHaveLength(0);
    expect(s.getState().notice).toEqual({ clubId: "club", message: MESSAGES.damaged });
    expect(await s.acknowledgeDamaged("u1")).toBe(false);             // nothing reviewed yet
    w.tick(SEND_WINDOW_MS + QUIET_MS);
    expect(await s.reviewDamaged("u1")).toBe("failed");              // this world has no bookings read: nothing unlocks
    expect(w.disk.get(storageKey("u1"))).toBe("{not json");
    (w.deps as { readMyBookings?: unknown }).readMyBookings = async () => [];
    expect(await s.reviewDamaged("u1")).toBe("ready");
    expect(await s.acknowledgeDamaged("u1")).toBe(true);
    expect(w.disk.has(storageKey("u1"))).toBe(false);
    expect(s.getState().damaged).toBe(false);
    w.onReserve(async () => ({ kind: "reserved", value: { bookingId: "b1", paymentId: null, holdExpiresAt: null, already: false, confirmed: true, recorded: null as never } }));
    expect(await s.submit(sel(), "u1")).toBe("sent");
  });
});

describe("review corrections (2026-11-14)", () => {
  test("the token cannot be saved: nothing is sent, the player is told, and nothing is left blocking", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.failWrites(true);
    w.onReserve(async () => { throw new Error("must not send"); });
    expect(await s.submit(sel(), "u1")).toBe("not-saved");
    expect(w.reserveCalls).toHaveLength(0);
    expect(s.mine()).toBeNull();
    expect(s.getState().phase).toBe("idle");
    expect(s.getState().notice).toEqual({ clubId: "club", message: MESSAGES.notSaved });
    // storage works again → the same tap goes through normally
    w.failWrites(false);
    w.onReserve(async () => ({ kind: "reserved", value: { bookingId: "b1", paymentId: null, holdExpiresAt: null, already: false, confirmed: true, recorded: null as never } }));
    expect(await s.submit(sel(), "u1")).toBe("sent");
    expect(w.reserveCalls).toHaveLength(1);
  });

  test("session rejected after an earlier call got no answer: kept, sign-in asked for, looked up after signing in", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(async () => ({ kind: "uncertain", failure: { kind: "auth", message: "Your session has ended. Sign in again to continue." } as never }));
    w.onLookup(unreachable);
    await s.submit(sel(), "u1");
    await settle();
    expect(w.lookups).toHaveLength(0); // no lookup with a dead session: it could only fail
    expect(s.mine()?.token).toBe("tok-1");
    expect(s.getState().note).toBe(MESSAGES.signIn);
    expect(w.authLost()).toBe(1);
    expect(w.disk.has(storageKey("u1"))).toBe(true);
    // the app signs out locally, the player signs in again
    await s.setUser(null);
    expect(w.disk.has(storageKey("u1"))).toBe(true);
    w.db.bookings.set("tok-1", { id: "b-first-call", status: "confirmed" });
    w.onLookup(async (t) => (w.db.bookings.has(t) ? { kind: "found", bookingId: w.db.bookings.get(t)!.id, status: "confirmed" } : { kind: "absent" }));
    await s.setUser("u1");
    await settle();
    expect(s.getState().outcome).toMatchObject({ kind: "booked", bookingId: "b-first-call" });
    expect(w.reserveCalls).toHaveLength(1);
  });

  test("session rejected during the lookup: still unresolved, sign-in asked for, nothing cleared", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(noAnswer);
    w.onLookup(async () => ({ kind: "unreachable", auth: true }));
    await s.submit(sel(), "u1");
    w.tick(10 * 60_000);
    await s.check();
    expect(s.mine()?.token).toBe("tok-1");
    expect(s.getState().note).toBe(MESSAGES.signIn);
    expect(w.authLost()).toBeGreaterThan(0);
    expect(w.disk.has(storageKey("u1"))).toBe(true);
    s.dispose();
  });

  test("the quiet time covers the phone's wait plus the server's statement limit, with margin", () => {
    // A request abandoned at the phone's timeout can have reached the server just before; the server
    // then has at most its statement limit to commit. "No booking" is believed only after that.
    expect(SERVER_STATEMENT_TIMEOUT_MS).toBe(8_000); // live: authenticated statement_timeout=8s
    expect(QUIET_MS).toBeGreaterThanOrEqual(SERVER_STATEMENT_TIMEOUT_MS * 3);
    expect(CALL_TIMEOUT_MS).toBeGreaterThan(SERVER_STATEMENT_TIMEOUT_MS);
  });
});

describe("review of #197 (3 Dec): a reservation is sent only as the account that chose it", () => {
  test("sent with that account's own token", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(noAnswer);
    await s.submit(sel(), "u1");
    expect(w.reserveAuth).toEqual(["jwt-u1"]);
  });

  test("another account is signed in by the time the attempt is written: nothing is sent; the unsent attempt is withdrawn", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    const write = w.deps.storage.setItem;
    w.deps.storage.setItem = async (k, v) => { await write(k, v); w.sessionAs("u2"); };   // B signs in during the write
    await expect(s.submit(sel(), "u1")).resolves.toBe("signed-out");
    expect(w.reserveCalls).toEqual([]);
    expect(w.disk.get(storageKey("u1"))).toBeUndefined();
    expect(s.getState().pending).toBeNull();
  });

  test("signed out during the write: nothing is sent", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    const write = w.deps.storage.setItem;
    w.deps.storage.setItem = async (k, v) => { await write(k, v); w.sessionAs(null); };
    await expect(s.submit(sel(), "u1")).resolves.toBe("signed-out");
    expect(w.reserveCalls).toEqual([]);
  });

  test("the store moved to another account during the write: nothing is sent, and that account's state is untouched", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    const write = w.deps.storage.setItem;
    w.deps.storage.setItem = async (k, v) => { await write(k, v); await s.setUser("u2"); };
    await expect(s.submit(sel(), "u1")).resolves.toBe("signed-out");
    expect(w.reserveCalls).toEqual([]);
    expect(s.getState().userId).toBe("u2");
    expect(s.getState().pending).toBeNull();
  });
});

describe("review of #197 (3 Dec, second round): the owner is the account that chose the selection, never inferred after a wait", () => {
  // A slow phone storage: setUser's initial read is held until the test releases it.
  function slowRead(w: ReturnType<typeof world>) {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const read = w.deps.storage.getItem;
    w.deps.storage.getItem = async (k) => { await gate; return read(k); };
    return () => release();
  }

  test("A taps Reserve while A's stored attempt is still being read, B signs in: nothing is saved or sent for anyone", async () => {
    const w = world();
    const s = w.store();
    const release = slowRead(w);
    void s.setUser("u1");                       // A's initial read outstanding
    const r = s.submit(sel(), "u1");            // A taps Reserve
    await settle();
    void s.setUser("u2");                       // B signs in before the read finishes
    release();
    await expect(r).resolves.toBe("signed-out");
    await settle();
    expect(w.reserveCalls).toEqual([]);
    expect(w.disk.has(storageKey("u2"))).toBe(false);
    expect(w.disk.has(storageKey("u1"))).toBe(false);
    expect(s.mine()).toBeNull();
  });

  test("B's own later Reserve works normally, sent with B's token", async () => {
    const w = world();
    const s = w.store();
    const release = slowRead(w);
    void s.setUser("u1");
    const a = s.submit(sel(), "u1");
    void s.setUser("u2");
    release();
    await a;
    w.onReserve(async () => ({ kind: "uncertain", failure: { kind: "network", message: "x" } as never }));
    await expect(s.submit(sel("court|18:00|60"), "u2")).resolves.toBe("sent");
    expect(w.reserveAuth).toEqual(["jwt-u2"]);
    expect(s.mine()?.userId).toBe("u2");
  });

  test("a stale caller naming another account than the signed-in one is refused, with the store idle", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u2");
    await expect(s.submit(sel(), "u1")).resolves.toBe("signed-out");
    expect(w.reserveCalls).toEqual([]);
    expect(w.disk.size).toBe(0);
  });

  test("A → B → A while A's read is outstanding: the tap made before the switch is dropped, nothing is sent", async () => {
    const w = world();
    const s = w.store();
    const release = slowRead(w);
    void s.setUser("u1");
    const r = s.submit(sel(), "u1");
    void s.setUser("u2");
    void s.setUser("u1");
    release();
    await expect(r).resolves.toBe("signed-out");
    await settle();
    expect(w.reserveCalls).toEqual([]);
    expect(w.disk.has(storageKey("u1"))).toBe(false);
    // A taps again on the screen as it now is: that goes out as A.
    await expect(s.submit(sel(), "u1")).resolves.toBe("sent");
    expect(w.reserveAuth).toEqual(["jwt-u1"]);
  });

  test("B's own unresolved attempt is read before B's Reserve goes out, even when A's read was still running at the tap", async () => {
    const w = world();
    // B left an unresolved attempt on this phone earlier.
    const earlier = w.store();
    await earlier.setUser("u2");
    await earlier.submit(sel("court|10:00|60"), "u2");
    expect(w.disk.has(storageKey("u2"))).toBe(true);
    const gates: Record<string, () => void> = {};
    const read = w.deps.storage.getItem;
    w.deps.storage.getItem = async (k) => { await new Promise<void>((r) => { gates[k] = r; }); return read(k); };
    const s = w.store();
    void s.setUser("u1");
    await settle();
    void s.setUser("u2");                        // B signs in while A's read is outstanding
    await settle();
    const r = s.submit(sel(), "u2");             // B taps Reserve
    gates[storageKey("u1")]();                   // A's (now stale) read finishes first
    await settle();
    expect(w.reserveCalls.length).toBe(1);       // only the earlier run's call: nothing new sent yet
    gates[storageKey("u2")]();
    await expect(r).resolves.toBe("blocked");    // one unresolved reservation at a time
    expect(w.reserveCalls.length).toBe(1);
  });
});


describe("review of #197 (round 3): one ownership invariant across every asynchronous boundary", () => {
  /** A reserve call the test answers when it wants. */
  function heldReserve(w: ReturnType<typeof world>) {
    const answers: ((r: ReserveResult) => void)[] = [];
    w.onReserve(() => new Promise<ReserveResult>((r) => { answers.push(r); }));
    return (r: ReserveResult) => answers.shift()!(r);
  }
  const noAnswerAuth: ReserveResult = { kind: "uncertain", failure: { kind: "auth", message: "x" } as never };
  const refused: ReserveResult = { kind: "refused", failure: { kind: "slot_taken", message: "That time was just taken." } as never };
  const reserved: ReserveResult = { kind: "reserved", value: { bookingId: "bk-1", confirmed: true } } as never;
  const stored = (w: ReturnType<typeof world>, u: string) => { const raw = w.disk.get(storageKey(u)); return raw ? JSON.parse(raw) : null; };

  test("A's send has no answer and its session is refused after B signed in: B is not signed out, B's state untouched, A's attempt kept with the later quiet time", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    const answer = heldReserve(w);
    const a = s.submit(sel(), "u1");
    await settle();
    const before = stored(w, "u1").quietAfter;
    await s.setUser("u2");
    w.tick(5_000);
    answer(noAnswerAuth);
    await a;
    await settle();
    expect(w.authLost()).toBe(0);                                  // B is never signed out for A's attempt
    expect(s.getState()).toMatchObject({ userId: "u2", pending: null, phase: "idle", note: null });
    expect(stored(w, "u1").token).toBe("tok-1");                   // kept for its owner
    expect(before).toBe(1_000_000 + SEND_WINDOW_MS + QUIET_MS);
    expect(stored(w, "u1").quietAfter).toBe(1_005_000 + QUIET_MS);  // updated from the moment the send ended
  });

  test("A's late answer never unlocks B's own send in flight (busy belongs to B's generation)", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    const answer = heldReserve(w);
    const a = s.submit(sel(), "u1");
    await settle();
    await s.setUser("u2");
    const b = s.submit(sel("k2|18:00|60"), "u2");                  // B sends: held too
    await settle();
    answer(refused);                                               // A's answer arrives first
    await a;
    await settle();
    expect(await s.submit(sel("k3|19:00|60"), "u2")).toBe("blocked");   // B's send still holds the slot
    expect(s.getState().phase).toBe("sending");
    answer(noAnswer() as never);
    await b;
  });

  test("A→B→A: the first epoch's late answer never overwrites or removes the newer attempt of the same account", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    const answer = heldReserve(w);
    const old = s.submit(sel(), "u1");                             // tok-1, held
    await settle();
    await s.setUser("u2");
    // the database had in fact booked tok-1; back on A, the stored tok-1 is looked up and settled
    w.db.bookings.set("tok-1", { id: "bk-1", status: "confirmed" });
    await s.setUser("u1");
    await settle();
    expect(s.getState().outcome).toMatchObject({ kind: "booked", bookingId: "bk-1" });
    expect(stored(w, "u1")).toBeNull();
    // A reserves again: tok-2, held
    const fresh = s.submit(sel("k2|18:00|60"), "u1");
    await settle();
    expect(stored(w, "u1").token).toBe("tok-2");
    answer(noAnswer() as never);                                   // the FIRST epoch's tok-1 send finally ends, no answer
    await old;
    await settle();
    expect(stored(w, "u1").token).toBe("tok-2");                   // not overwritten by tok-1
    expect(s.getState().pending?.token).toBe("tok-2");             // the current epoch's state untouched
    expect(s.getState().phase).toBe("sending");
    answer(reserved);
    await fresh;
  });

  test("A→B→A: the first epoch's 'reserved' and 'refused' remove only their own stored attempt", async () => {
    for (const late of [reserved, refused]) {
      const w = world();
      const s = w.store();
      await s.setUser("u1");
      const answer = heldReserve(w);
      const old = s.submit(sel(), "u1");
      await settle();
      await s.setUser("u2");
      w.db.bookings.set("tok-1", { id: "bk-1", status: "confirmed" });
      await s.setUser("u1");
      await settle();
      w.onReserve(async () => noAnswer());
      await s.submit(sel("k2|18:00|60"), "u1");                    // tok-2 stays unresolved
      expect(stored(w, "u1").token).toBe("tok-2");
      answer(late);
      await old;
      await settle();
      expect(stored(w, "u1").token).toBe("tok-2");
      expect(s.mine()?.token).toBe("tok-2");
    }
  });

  test("an earlier epoch's late answer never frees the slot held by the current account's lookup (no second lookup)", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    const answer = heldReserve(w);
    const a = s.submit(sel(), "u1");
    await settle();
    // B has an unresolved attempt of its own, and its lookup is in flight
    w.disk.set(storageKey("u2"), JSON.stringify({ v: 1, userId: "u2", sel: sel("b|1|60"), token: "tok-b", mode: "at_desk", clubId: "club", courtId: "c0000000-0000-4000-8000-00000000c0c0", start: "2026-11-15T14:30:00.000Z", end: "2026-11-15T15:30:00.000Z", quietAfter: 0 }));
    w.onLookup(() => new Promise<Lookup>(() => {}));
    await s.setUser("u2");
    await settle();
    expect(w.lookups).toEqual(["tok-b"]);
    answer(refused);                                               // A's send ends now
    await a;
    await settle();
    await s.check();                                               // must not start a second, concurrent lookup
    expect(w.lookups).toEqual(["tok-b"]);
  });

  test("a lookup that answers after the account changed is not applied, and the record stays for its owner", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(async () => noAnswer());
    await s.submit(sel(), "u1");
    let answerLookup: (l: Lookup) => void = () => {};
    w.onLookup(() => new Promise<Lookup>((r) => { answerLookup = r; }));
    w.tick(QUIET_MS + 1);
    const c = s.check();
    await settle();
    await s.setUser("u2");
    answerLookup({ kind: "absent" });
    await c;
    await settle();
    expect(s.getState()).toMatchObject({ userId: "u2", outcome: null, pending: null });
    expect(stored(w, "u1").token).toBe("tok-1");
    expect(w.authLost()).toBe(0);
  });

  test("a lookup refused for the session after a switch signs nobody out", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(async () => noAnswer());
    await s.submit(sel(), "u1");
    let answerLookup: (l: Lookup) => void = () => {};
    w.onLookup(() => new Promise<Lookup>((r) => { answerLookup = r; }));
    const c = s.check();
    await settle();
    await s.setUser("u2");
    answerLookup({ kind: "unreachable", auth: true } as Lookup);
    await c;
    expect(w.authLost()).toBe(0);
  });

  test("A→B→A while A's first read is slow: the stale read never overwrites the newer epoch's state", async () => {
    const w = world();
    let release: () => void = () => {};
    const read = w.deps.storage.getItem;
    let calls = 0;
    // the first read takes its value now and answers late (a slow keychain)
    w.deps.storage.getItem = async (k) => { const v = await read(k); if (++calls === 1) await new Promise<void>((r) => { release = r; }); return v; };
    w.disk.set(storageKey("u1"), JSON.stringify({ v: 1, userId: "u1", sel: sel(), token: "old", mode: "at_desk", clubId: "club", courtId: "c0000000-0000-4000-8000-00000000c0c0", start: "2026-11-15T14:30:00.000Z", end: "2026-11-15T16:00:00.000Z", quietAfter: 0 }));
    const s = w.store();
    void s.setUser("u1");                  // read #1 held
    await settle();
    void s.setUser("u2");
    void s.setUser("u1");                  // read #2 queued behind #1 (one account's storage is serialised)
    w.disk.delete(storageKey("u1"));       // meanwhile the record is gone (e.g. settled elsewhere)
    release();
    await settle();
    expect(s.getState().pending).toBeNull();   // #1's stale "old" is not applied …
    expect(s.getState().outcome).toBeNull();   // … nor settled as "not booked" for the current epoch
    expect(w.lookups).not.toContain("old");
    expect(s.getState().loaded).toBe(true);
  });

  test("a timer scheduled in one epoch never looks up in the next", async () => {
    jest.useFakeTimers();
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(async () => noAnswer());
    await s.submit(sel(), "u1");
    w.setOnline(true);
    await s.check();                                               // absent too early → timer
    const lookupsBefore = w.lookups.length;
    await s.setUser("u2");
    await jest.advanceTimersByTimeAsync(QUIET_MS * 2);
    expect(w.lookups.length).toBe(lookupsBefore);
  });
});

describe("review of #197 (round 4): recovery reads are the owner's own", () => {
  test("ownerBoundLookup (the real dependency): reads only with the owner's session and token", async () => {
    const find = jest.fn(async () => ({ kind: "absent" as const }));
    const as = (id: string | null) => async () => (id ? { userId: id, token: `jwt-${id}` } : null);
    await expect(ownerBoundLookup(as("u1"), find)("tok", "u1")).resolves.toEqual({ kind: "absent" });
    expect(find).toHaveBeenCalledWith("tok", { userId: "u1", token: "jwt-u1" }, undefined);
    find.mockClear();
    await expect(ownerBoundLookup(as("u2"), find)("tok", "u1")).resolves.toEqual({ kind: "not-asked" });
    await expect(ownerBoundLookup(as(null), find)("tok", "u1")).resolves.toEqual({ kind: "not-asked" });
    await expect(ownerBoundLookup(async () => { throw new Error("keychain"); }, find)("tok", "u1")).resolves.toEqual({ kind: "not-asked" });
    expect(find).not.toHaveBeenCalled();
  });
  test("the lookup goes with the owner's token", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    await s.submit(sel(), "u1");
    await s.check();
    expect(w.lookupAuth.every((t) => t === "jwt-u1")).toBe(true);
    expect(w.lookupAuth.length).toBeGreaterThan(0);
  });
  test("another session stored (store not yet told): nothing is read, never 'not booked', still unresolved and kept", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    await s.submit(sel(), "u1");                        // no answer: unresolved
    const before = w.lookups.length;
    w.sessionAs("u2");                                  // the phone's session is already another account's
    w.tick(QUIET_MS * 3);                               // long past the quiet time: an "absent" would settle it
    await s.check();
    expect(w.lookups.length).toBe(before);              // nothing read with the wrong session
    expect(s.getState().outcome).toBeNull();
    expect(s.getState().phase).toBe("uncertain");
    expect(s.mine()?.token).toBe("tok-1");
    expect(w.disk.has(storageKey("u1"))).toBe(true);
  });
  test("signed out at the session (none stored): nothing is read either", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    await s.submit(sel(), "u1");
    const before = w.lookups.length;
    w.sessionAs(null);
    w.tick(QUIET_MS * 3);
    await s.check();
    expect(w.lookups.length).toBe(before);
    expect(s.getState().outcome).toBeNull();
  });
});

describe("P0 price acceptance (Main's 0130): the database refused because the price changed", () => {
  const Q = (court_price: number, fee = 0): Quote => ({ v: 1, court_id: "c0000000-0000-4000-8000-00000000c0c0", start_at: "2026-11-15T14:30:00.000Z", end_at: "2026-11-15T16:00:00.000Z",
    payment_mode: fee ? "fee_online" : "at_desk", currency: "USD", court_price, platform_fee: fee, online_amount: fee, at_club_amount: court_price, total: court_price + fee });
  test("the accepted quote travels with the attempt (and is stored with it); a refusal ends it with nothing pending and the new quote named", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(async () => ({ kind: "price_changed", quote: Q(60) }));
    await s.submit({ ...sel(), quote: Q(45) }, "u1");
    expect(w.reserveCalls[0].quote).toEqual(Q(45));
    const st = s.getState();
    expect(st.pending).toBeNull();
    expect(st.phase).toBe("idle");
    expect(st.outcome).toMatchObject({ kind: "price-changed", now: Q(60) });
    expect(w.disk.get(storageKey("u1"))).toBeUndefined();                // nothing left to recover: nothing was booked
    s.dispose();
  });
  test("accepting is a NEW attempt (new token) with the new quote; a second change is asked again; then booked", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    const answers: ReserveResult[] = [
      { kind: "price_changed", quote: Q(60) },
      { kind: "price_changed", quote: Q(55, 2) },
      { kind: "reserved", value: { bookingId: "b1", paymentId: null, holdExpiresAt: null, already: false, confirmed: true, recorded: null as never } },
    ];
    w.onReserve(async () => answers.shift()!);
    await s.submit({ ...sel(), quote: Q(45) }, "u1");
    await s.submit({ ...sel(), quote: Q(60) }, "u1");
    expect(s.getState().outcome).toMatchObject({ kind: "price-changed", now: Q(55, 2) });
    await s.submit({ ...sel(), quote: Q(55, 2) }, "u1");
    expect(w.reserveCalls.map((a) => [a.token, a.quote?.total])).toEqual([["tok-1", 45], ["tok-2", 60], ["tok-3", 57]]);
    expect(s.getState().outcome).toMatchObject({ kind: "booked", bookingId: "b1" });
    s.dispose();
  });
  test("a stored attempt keeps its quote: the retry after a lost answer re-sends the same token AND the same quote", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(async () => ({ kind: "uncertain", failure: { kind: "network", message: "x" } }));
    await s.submit({ ...sel(), quote: Q(45) }, "u1");
    expect(JSON.parse(w.disk.get(storageKey("u1"))!).sel.quote).toEqual(Q(45));
    s.dispose();
  });
  test("'ended' (a replayed token whose booking has since ended) opens the booking, never as booked", async () => {
    const w = world();
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(async () => ({ kind: "ended", bookingId: "b7" }));
    await s.submit({ ...sel(), quote: Q(45) }, "u1");
    expect(s.getState().outcome).toMatchObject({ kind: "booked", bookingId: "b7", status: "ended" });
    s.dispose();
  });
});

test("P0 payment uncertainty: a hold refused because another payment is unresolved says so (not the shared 'tap Pay again')", async () => {
  const w = world();
  const s = w.store();
  await s.setUser("u1");
  w.onReserve(async () => ({ kind: "refused", failure: { kind: "refused", message: "Your payment is already under way. If you paid, it will show here shortly; otherwise tap Pay again in a moment.", reason: "other_payment_unresolved" } }));
  await s.submit({ ...sel(), mode: "fee_online", fee: 2 }, "u1");
  expect(s.getState().outcome).toMatchObject({ kind: "not-booked", message: MESSAGES.paymentInProgress });
  s.dispose();
});

describe("WS2 (8 Dec): an unverified recovery is recorded before the attempt record goes", () => {
  test("found but unverified: the mark is written (for the owner, the booking, what was accepted) BEFORE the attempt is removed", async () => {
    const w = world();
    const order: string[] = [];
    const marks: Array<[string, string, unknown]> = [];
    w.deps.markUnverified = async (u, b, e) => { order.push(w.disk.has(storageKey(u)) ? "mark-while-stored" : "mark-after-removal"); marks.push([u, b, e]); };
    const first = w.store();
    await first.setUser("u1");
    w.onReserve(() => new Promise(() => {}));
    void first.submit(sel(), "u1");
    await settle();
    first.dispose();
    w.onLookup(async () => ({ kind: "found", bookingId: "b1", status: "unverified" }));
    const next = w.store();
    await next.setUser("u1");
    await settle();
    expect(order).toEqual(["mark-while-stored"]);
    expect(marks[0][0]).toBe("u1");
    expect(marks[0][1]).toBe("b1");
    expect(marks[0][2]).toMatchObject({ clubId: sel().clubId, courtId: sel().courtId });
    expect(next.getState().outcome).toMatchObject({ kind: "booked", bookingId: "b1", status: "unverified" });
    expect(w.disk.has(storageKey("u1"))).toBe(false);
  });

  test("a verified recovery writes no mark; a mark that can't be written still settles (the screen's own flag remains)", async () => {
    const w = world();
    let calls = 0;
    w.deps.markUnverified = async () => { calls++; throw new Error("keychain"); };
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(() => new Promise(() => {}));
    void s.submit(sel(), "u1");
    await settle();
    s.dispose();
    w.db.bookings.set("tok-1", { id: "b1", status: "pending" });
    const ok = w.store();
    await ok.setUser("u1");
    await settle();
    expect(calls).toBe(0);
    expect(ok.getState().outcome).toMatchObject({ kind: "booked", status: "pending" });
  });

  test("unverified, and the mark can't be written: the outcome still settles as unverified (never as a plain booking)", async () => {
    const w = world();
    w.deps.markUnverified = async () => { throw new Error("keychain"); };
    const s = w.store();
    await s.setUser("u1");
    w.onReserve(() => new Promise(() => {}));
    void s.submit(sel(), "u1");
    await settle();
    s.dispose();
    w.onLookup(async () => ({ kind: "found", bookingId: "b1", status: "unverified" }));
    const n2 = w.store();
    await n2.setUser("u1");
    await settle();
    expect(n2.getState().outcome).toMatchObject({ kind: "booked", status: "unverified" });
  });
});

/**
 * WS7 (10 Dec): the remaining recovery situations, on the real store with the clock, storage, network and database
 * under the test's control. Invariant for every case: an unresolved attempt never leads to a second reservation
 * request, and "not booked" is never concluded while the first request could still land.
 */
describe("WS7 recovery qualification", () => {
  test("killed WHILE recovering (lookup in flight): the next run is still unresolved, looks again, sends nothing", async () => {
    const w = world();
    const s1 = w.store(); await s1.setUser("u1");
    w.onReserve(noAnswer);
    await s1.submit(sel(), "u1"); await settle();
    w.tick(SEND_WINDOW_MS + QUIET_MS);
    w.onLookup(() => new Promise(() => {}));          // the lookup never answers: the app dies during recovery
    void s1.check(); await settle();
    s1.dispose();
    w.db.bookings.set("tok-1", { id: "b1", status: "confirmed" });
    w.onLookup(async (t) => { const b = w.db.bookings.get(t); return b ? { kind: "found", bookingId: b.id, status: b.status } : { kind: "absent" }; });
    const s2 = w.store(); await s2.setUser("u1"); await settle();
    expect(s2.getState().outcome).toMatchObject({ kind: "booked", bookingId: "b1" });
    expect(w.reserveCalls).toHaveLength(1);
    s2.dispose();
  });

  test("intermittent network: flapping offline/online inside the quiet time never concludes 'not booked' and never re-sends", async () => {
    const w = world();
    const s = w.store(); await s.setUser("u1");
    w.onReserve(noAnswer);
    await s.submit(sel(), "u1"); await settle();
    // the request ended (no answer) now: "no booking" may be believed only once the quiet time has passed
    for (let i = 0; i < 10; i++) {
      w.setOnline(i % 2 === 0); w.tick(Math.floor(QUIET_MS / 15));
      await s.check(); await settle();
      expect(s.getState().pending?.token).toBe("tok-1");     // still the unresolved attempt
      expect(w.disk.has(storageKey("u1"))).toBe(true);
    }
    await s.submit(sel("other|10:00|60"), "u1"); await settle();   // another selection is refused while unresolved
    expect(w.reserveCalls).toHaveLength(1);
    // after the quiet time, online, the database says absent: now believed, cleared, and still only one request sent
    w.setOnline(true); w.tick(QUIET_MS);
    await s.check(); await settle();
    expect(s.getState().outcome).toMatchObject({ kind: "not-booked" });
    expect(w.reserveCalls).toHaveLength(1);
    s.dispose();
  });

  test("the server answers something unrecognisable: treated as no answer (kept, unresolved), never as 'not booked'", async () => {
    const w = world();
    const s = w.store(); await s.setUser("u1");
    w.onReserve(noAnswer);
    await s.submit(sel(), "u1"); await settle();
    w.tick(SEND_WINDOW_MS + QUIET_MS + 1);
    w.onLookup(async () => ({ kind: "weird" } as unknown as Lookup));
    await s.check(); await settle();
    expect(w.disk.has(storageKey("u1"))).toBe(true);
    expect(s.getState().pending?.token).toBe("tok-1");
    expect(w.reserveCalls).toHaveLength(1);
    s.dispose();
  });

  test("recovery, then a new booking: the next attempt has a NEW token and the resolved one is never re-sent", async () => {
    const w = world();
    const s = w.store(); await s.setUser("u1");
    w.onReserve(noAnswer);
    await s.submit(sel(), "u1"); await settle();
    w.db.bookings.set("tok-1", { id: "b1", status: "confirmed" });
    await s.check(); await settle();
    expect(s.getState().outcome).toMatchObject({ kind: "booked" });
    w.onReserve(async (a) => ({ kind: "reserved", value: { bookingId: `b-${a.token}`, paymentId: null, holdExpiresAt: null, already: false, confirmed: true, recorded: null as never } }));
    await s.submit(sel("court|18:00|90"), "u1"); await settle();
    expect(w.reserveCalls.map((a) => a.token)).toEqual(["tok-1", "tok-2"]);
    s.dispose();
  });

  test("LIMIT (documented, not a defect of this code): a record deleted outside the app (the phone's storage wiped) cannot be recovered; the next tap is a new attempt — the database's own overlap rule and the player's booking list are what remain", async () => {
    const w = world();
    const s1 = w.store(); await s1.setUser("u1");
    w.onReserve(noAnswer);
    await s1.submit(sel(), "u1"); await settle();
    s1.dispose();
    w.disk.clear();                                   // storage wiped (reinstall, OS reset)
    w.db.bookings.set("tok-1", { id: "b1", status: "confirmed" });
    const s2 = w.store(); await s2.setUser("u1"); await settle();
    expect(s2.getState().pending).toBeNull();
    expect(s2.getState().damaged).toBeFalsy();
    s2.dispose();
  });
});
