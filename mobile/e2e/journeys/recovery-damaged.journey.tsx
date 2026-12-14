/**
 * Booking-recovery qualification (candidate 9 successor, review 10 Dec) on the REAL local database at a post-0135
 * stage: the app's own reservation store (lib/pendingReservation.ts) with its real dependencies (lib/reserve.ts
 * reserve / findByToken, the fresh my_agenda read), the real ChunkedSecureStore over an in-memory keystore, and the
 * database deciding every booking. Run with the legacy booking door ALLOWED and REFUSED (app_settings 'legacy_booking',
 * set by the database owner before the run: e2e/journeys/recovery-run.sh; LEGACY_DOOR says which, and is checked).
 *
 *  1. a reservation commits, its answer is lost; 2. the app is killed; 3. the recovery record is damaged;
 *  4. restart: no second booking is possible until a fresh, authenticated read of the bookings (after the wait) has
 *     been reviewed and confirmed; offline, failed, other-account and stale reads unlock nothing.
 */
const mockKeystore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => mockKeystore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => { mockKeystore.set(k, v); },
  deleteItemAsync: async (k: string) => { mockKeystore.delete(k); },
}));
import { randomUUID } from "node:crypto";
import { ChunkedSecureStore } from "../../lib/secureStorage";
import { PendingReservations, QUIET_MS, SEND_WINDOW_MS, realDeps, storageKey, type Deps, type Selection } from "../../lib/pendingReservation";
import { fetchQuote } from "../../lib/quote";
import { findByToken, reserve } from "../../lib/reserve";
import { jwt, signIn } from "./localSupabase";
import { dbRows, net } from "./fixtures";

// the all-day synthetic club (seed-games.sql): any hour fits; each journey its own player and its own hours
const COURT2 = "c9100000-0000-4000-8000-0000000000c9";
const CLUB = "c9000000-0000-4000-8000-0000000000c9";
const P = (n: number) => `d7${n.toString(16).padStart(2, "0")}0000-0000-4000-8000-0000000000d7`;   // seed-recovery.sql
const tok = (id: string) => jwt({ sub: id, role: "authenticated", session_id: randomUUID(), amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] });
const slot = (daysAhead: number, hh: number) => {
  const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() + daysAhead);
  const start = new Date(d.getTime() + (hh - 2) * 3600000); return { start, end: new Date(start.getTime() + 3600000) };
};
async function selection(daysAhead: number, hh: number, as: string): Promise<Selection> {
  const s = slot(daysAhead, hh);
  const q = await fetchQuote(COURT2, s.start, s.end, as);
  if (q.kind !== "ok") throw new Error(`no quote: ${JSON.stringify(q)}`);
  return { key: `${COURT2}|${s.start.toISOString()}|60`, mode: q.quote.payment_mode, clubId: CLUB, clubName: "Test club", timezone: "Asia/Beirut", courtId: COURT2, courtName: "Court 2",
    date: s.start.toISOString().slice(0, 10), start: s.start.toISOString(), minutes: 60, price: q.quote.court_price, fee: q.quote.platform_fee, quote: q.quote };
}
const KEY = (u: string) => storageKey(u).replace(/[^A-Za-z0-9._-]/g, "_");
const settle = async () => { for (let i = 0; i < 80; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 30)); };
/** Waits (up to 15 s) until the store has no request in flight: its phase is no longer "sending". */
async function idle(st: PendingReservations) { for (let i = 0; i < 300 && st.getState().phase === "sending"; i++) await new Promise((r) => setTimeout(r, 50)); await settle(); }
const mine = (u: string) => dbRows<{ id: string }>(`bookings?player_id=eq.${u}&status=neq.cancelled&select=id`);

/** One phone of player `u`: the app's real deps, its own session token, a clock the journey moves, the answer lost or not. */
function phone(u: string) {
  const token = tok(u);
  let clock = Date.now(), lose = true, reach = false;
  const results: unknown[] = [];
  const deps: Deps = {
    ...realDeps,
    storage: ChunkedSecureStore,
    session: async () => ({ userId: u, token }),
    // the request reaches the database and COMMITS; the phone never sees the answer (when `lose`)
    reserve: async (a, auth) => { const r = await reserve(a, { auth }); results.push(r); return lose ? { kind: "uncertain", failure: { kind: "network", message: "Network request failed" } as never } : r; },
    // the look-up by token is unreachable until `reach` (the app is killed before it could reconcile)
    lookup: async (t, owner) => (!reach ? { kind: "unreachable" } : owner === u ? findByToken(t, { userId: u, token }) : { kind: "not-asked" }),
    newAttempt: (a) => ({ ...a, token: randomUUID() }),         // a real uuid (expo-crypto is a stand-in under jest)
    isOnline: () => online,
    now: () => clock,
    onAuthLost: () => undefined,
  };
  return { deps, token, results, reachable: () => { reach = true; }, tick: (ms: number) => { clock += ms; }, answers: (v: boolean) => { lose = !v; } };
}
let online = true;

const door = process.env.LEGACY_DOOR ?? "";
// only under e2e/journeys/recovery-run.sh, which sets the door and says which (the general journey run skips it)
const ifDoor = door ? describe : describe.skip;
ifDoor(`legacy booking door ${door}`, () => {
  beforeAll(async () => {
    const [row] = await dbRows<{ value: string }>("app_settings?key=eq.legacy_booking&select=value");
    expect(row?.value).toBe(door);                                  // the run is the door state it says it is
  });
  beforeEach(() => { mockKeystore.clear(); online = true; net.online(); });
  afterEach(() => signIn(null));
  const N = door === "allowed" ? 0 : 5;   // separate players per door state (each journey its own)

  test.each([
    ["a missing chunk", (u: string) => { mockKeystore.delete(`${KEY(u)}__0`); }],
    ["malformed JSON", (u: string) => { mockKeystore.set(`${KEY(u)}__0`, "{\"v\":1,\"tok"); }],
    ["a missing header (chunk count)", (u: string) => { mockKeystore.delete(`${KEY(u)}__n`); }],
  ])("%s: no second booking until a fresh read is reviewed; the first booking is in that read", async (name, damage) => {
    const u = P(1 + N + ["a missing chunk", "malformed JSON", "a missing header (chunk count)"].indexOf(name));
    signIn(u);
    const ph = phone(u);
    const k = N + ["a missing chunk", "malformed JSON", "a missing header (chunk count)"].indexOf(name);
    const A = await selection(3, 1 + 2 * k, ph.token), B = await selection(3, 2 + 2 * k, ph.token);
    const s1 = new PendingReservations(ph.deps); await s1.setUser(u);
    expect(await s1.submit(A, u)).toBe("sent"); await idle(s1);
    expect(ph.results.map((r) => (r as { kind: string }).kind)).toEqual(["reserved"]);   // the database booked it
    expect(s1.getState().phase).toBe("uncertain");                 // the phone never saw the answer
    expect(await mine(u)).toHaveLength(1);                          // 1. committed, answer lost
    s1.dispose();                                                   // 2. killed
    damage(u);                                                      // 3. damaged
    const s2 = new PendingReservations(ph.deps); await s2.setUser(u); await settle();   // 4. restart
    expect(s2.getState().damaged).toBe(true);
    ph.answers(true);
    expect(await s2.submit(B, u)).toBe("blocked");                  // immediately: blocked
    expect(await s2.acknowledgeDamaged(u)).toBe(false);             // immediate confirmation: refused
    expect(await s2.reviewDamaged(u)).toBe("wait");                 // before the wait
    ph.tick(SEND_WINDOW_MS + QUIET_MS);
    online = false;
    expect(await s2.reviewDamaged(u)).toBe("offline");             // offline: nothing read
    expect(await s2.acknowledgeDamaged(u)).toBe(false);
    online = true;
    expect(await s2.reviewDamaged(u)).toBe("ready");                // fresh, authenticated read
    const first = (await mine(u))[0].id;
    expect(s2.getState().damagedReview?.rows.map((r) => r.id)).toContain(first);   // the committed booking is shown
    expect(await mine(u)).toHaveLength(1);                          // still only the first
    expect(await s2.acknowledgeDamaged(u)).toBe(true);              // reviewed and confirmed
    expect(await s2.submit(B, u)).toBe("sent"); await idle(s2);
    expect(await mine(u)).toHaveLength(2);                          // only now a second booking
    s2.dispose();
  });

  test("a failed server read unlocks nothing (the read is refused: a session that is not this player's)", async () => {
    const u = P(4 + N); signIn(u);
    const ph = phone(u);
    const A = await selection(4, 1 + 2 * N, ph.token);
    const s1 = new PendingReservations(ph.deps); await s1.setUser(u);
    await s1.submit(A, u); await idle(s1); s1.dispose();
    mockKeystore.delete(`${KEY(u)}__0`);
    // this phone's stored session now answers with a token the server rejects
    const bad = { ...ph.deps, session: async () => ({ userId: u, token: "not-a-valid-token" }) };
    const s2 = new PendingReservations(bad); await s2.setUser(u); await settle();
    ph.tick(SEND_WINDOW_MS + QUIET_MS);
    expect(await s2.reviewDamaged(u)).toBe("failed");
    expect(await s2.acknowledgeDamaged(u)).toBe(false);
    expect(s2.getState().damaged).toBe(true);
    s2.dispose();
  });
});

(door ? test : test.skip)(`records saved by candidate 8 (same format) are read and checked normally after the upgrade (door ${door})`, async () => {
  mockKeystore.clear();
  const u = P(door === "allowed" ? 9 : 10); signIn(u);
  const ph = phone(u);
  const A = await selection(4, door === "allowed" ? 20 : 21, ph.token);
  // exactly what candidate 8 writes: JSON.stringify(Stored) through ChunkedSecureStore.setItem
  const stored = { v: 1, userId: u, sel: A, token: randomUUID(), mode: A.mode, courtId: A.courtId, clubId: A.clubId, start: A.start,
    end: new Date(Date.parse(A.start) + 3600000).toISOString(), quietAfter: Date.now() - 1 };
  await reserve({ token: stored.token, mode: A.mode, clubId: A.clubId, courtId: A.courtId, start: new Date(A.start), end: new Date(stored.end), quote: A.quote! }, { auth: { token: ph.token } });
  await ChunkedSecureStore.setItem(storageKey(u), JSON.stringify(stored));
  ph.reachable();
  const s = new PendingReservations(ph.deps); await s.setUser(u); await settle();
  for (let i = 0; i < 100 && s.getState().outcome === null; i++) await new Promise((r) => setTimeout(r, 50));
  expect(s.getState().damaged).toBe(false);                         // read as a record, not as damage
  expect(s.getState().outcome).toMatchObject({ kind: "booked" });   // looked up by its token at start-up: resolved
  expect(s.mine()).toBeNull();
  expect(await ChunkedSecureStore.getItemChecked(storageKey(u))).toBeNull();
  s.dispose();
});
