/**
 * WS5 (13 Dec): deterministic booking recovery when the reservation's ANSWER is lost, on the REAL local database through
 * the app's own reservation store (lib/pendingReservation.ts) and its real calls (lib/reserve.ts reserve / findByToken,
 * lib/quote.ts fetchQuote), the real ChunkedSecureStore over the in-memory keystore. The physical "airplane mode at the
 * right instant" sitting of 12 Dec was inconclusive; here the instant is exact: the request reaches the database (or
 * does not) and the phone is told only "no answer".
 *
 * Every verdict is read from the database's own rows (bookings by player and by client_token), never from the store:
 *
 *  L1  server commits, answer lost, app open          → shown "not confirmed yet", then BOOKED from the database; 1 row
 *  L2  server does not commit, answer lost             → "no booking" not believed before the quiet time; then NOT
 *                                                         BOOKED; the retry reuses the SAME token; exactly 1 row
 *  L3  app killed during the reservation (committed)   → restart reads the stored attempt, finds the booking; 1 row
 *  L4  app restarted; the request commits LATE         → "absent" before the quiet time is not believed; found; 1 row
 *  L5  network down during recovery, then restored     → stays "not confirmed" offline (no verdict); BOOKED; 1 row
 *  L6  price changed after the commit, during recovery → booked at the ACCEPTED $30 (recorded), not $40; replay too
 *  L7  quote stale before it reached the server        → price changed, nothing booked; 0 rows (expired-quote case)
 *  L8  slot taken by another player during recovery    → NOT BOOKED; retry refused; the slot has exactly 1 booking
 *  L9  account switch while the attempt is pending     → B never sees or resolves A's attempt; A's resolves; A 1, B 0
 *  L10 repeated Reserve taps during recovery           → blocked in the app; 6 concurrent replays at the server: 1 row
 *
 * Hold expiry of an online-payment booking during recovery ('ended') is covered in e2e/payments-db/recovery.journey.tsx.
 * The app never says "booked" because a request was sent: outcome "booked" is asserted only after the row exists.
 */
const mockKeystore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => mockKeystore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => { mockKeystore.set(k, v); },
  deleteItemAsync: async (k: string) => { mockKeystore.delete(k); },
}));
import { randomUUID } from "node:crypto";
import { ChunkedSecureStore } from "../../lib/secureStorage";
import { MESSAGES, PendingReservations, QUIET_MS, realDeps, type Deps, type Selection } from "../../lib/pendingReservation";
import { fetchQuote } from "../../lib/quote";
import { findByToken, reserve, type Attempt } from "../../lib/reserve";
import { jwt, signIn } from "./localSupabase";
import { dbRows, localSql, net } from "./fixtures";
import { beirutAt } from "../beirut";   // club time, DST-safe (14 Dec, T2)

const CLUB = "c8000000-0000-4000-8000-0000000000c8";
const COURT_A = "c8100000-0000-4000-8000-0000000000c8";
const COURT_B = "c8200000-0000-4000-8000-0000000000c8";
const P = (n: number) => `d8${n.toString(16).padStart(2, "0")}0000-0000-4000-8000-0000000000d8`;   // seed-lostresp.sql
const tokens = new Map<string, string>();
const tok = (id: string) => {
  if (!tokens.has(id)) tokens.set(id, jwt({ sub: id, role: "authenticated", session_id: randomUUID(), amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] }));
  return tokens.get(id)!;
};
// each case its own hour, 6 days ahead (Beirut is UTC+2 in December: hour hh local = hh-2 UTC)
const slot = (court: string, hh: number) => {
  const start = beirutAt(new Date(Date.now() + 6 * 86400_000).toISOString().slice(0, 10), hh); return { court, start, end: new Date(start.getTime() + 3600000) };
};
async function selection(court: string, hh: number, as: string): Promise<Selection> {
  const s = slot(court, hh);
  const q = await fetchQuote(court, s.start, s.end, as);
  if (q.kind !== "ok") throw new Error(`no quote: ${JSON.stringify(q)}`);
  return { key: `${court}|${s.start.toISOString()}|60`, mode: q.quote.payment_mode, clubId: CLUB, clubName: "Synthetic Recovery Club", timezone: "Asia/Beirut", courtId: court, courtName: "Recovery Court",
    date: s.start.toISOString().slice(0, 10), start: s.start.toISOString(), minutes: 60, price: q.quote.court_price, fee: q.quote.platform_fee, quote: q.quote };
}
const settle = async () => { for (let i = 0; i < 80; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 30)); };
async function idle(st: PendingReservations) { for (let i = 0; i < 300 && ["sending", "checking"].includes(st.getState().phase); i++) await new Promise((r) => setTimeout(r, 50)); await settle(); }
type Row = { id: string; client_token: string; price_usd: number; status: string; court_id: string; start_at: string };
const mine = (u: string) => dbRows<Row>(`bookings?player_id=eq.${u}&status=neq.cancelled&select=id,client_token,price_usd,status,court_id,start_at`);
const atSlot = (s: Selection) => dbRows<Row>(`bookings?court_id=eq.${s.courtId}&start_at=eq.${encodeURIComponent(s.start)}&status=neq.cancelled&select=id,client_token,price_usd,status,court_id,start_at`);
const setPrice = (usd: number) => localSql(`update price_rules set price_usd = ${usd} where club_id = '${CLUB}'`);
const attemptOf = (st: PendingReservations): Attempt => {
  const p = st.getState().pending!;
  return { token: p.token, mode: p.mode, clubId: p.clubId, courtId: p.courtId, start: new Date(p.start), end: new Date(p.end), quote: p.sel.quote ?? null };
};

let online = true;
/**
 * One phone. `send`: "commit" = the request reaches the database and commits, the answer is lost; "drop" = the request
 * never reaches the database, the phone sees no answer; "answer" = normal. `reach` = the recovery read can reach the
 * database. `who` = the account the phone's stored session belongs to (switchable).
 */
function phone(first: string) {
  let clock = Date.now(), send: "commit" | "drop" | "answer" = "commit", reach = false, who = first;
  const sent: string[] = [];
  const deps: Deps = {
    ...realDeps,
    storage: ChunkedSecureStore,
    session: async () => ({ userId: who, token: tok(who) }),
    reserve: async (a, auth) => {
      sent.push(send);
      if (send === "drop") return { kind: "uncertain", failure: { kind: "network", message: "Network request failed" } as never };
      const r = await reserve(a, { auth, attempts: 1, waitMs: () => 0 });
      return send === "commit" ? { kind: "uncertain", failure: { kind: "network", message: "Network request failed" } as never } : r;
    },
    lookup: async (t, owner, expect) => (!reach ? { kind: "unreachable" } : owner === who ? findByToken(t, { userId: owner, token: tok(owner) }, expect) : { kind: "not-asked" }),
    newAttempt: (a) => ({ ...a, token: randomUUID() }),
    isOnline: () => online,
    now: () => clock,
    onAuthLost: () => undefined,
  };
  return {
    deps, sent,
    mode: (m: typeof send) => { send = m; }, reachable: (v = true) => { reach = v; },
    tick: (ms: number) => { clock += ms; }, as: (u: string) => { who = u; },
  };
}

describe("lost reservation answer: exactly once, from the database's own rows", () => {
  const stores: PendingReservations[] = [];
  const store = (d: Deps) => { const s = new PendingReservations(d); stores.push(s); return s; };
  beforeEach(() => { mockKeystore.clear(); online = true; net.online(); });
  afterEach(() => { for (const s of stores.splice(0)) s.dispose(); signIn(null); setPrice(30); });

  test("L1 server commits, answer lost, app open: not claimed booked until the database row is found", async () => {
    const u = P(1); signIn(u); const ph = phone(u);
    const A = await selection(COURT_A, 6, tok(u));
    const st = store(ph.deps); await st.setUser(u);
    expect(await st.submit(A, u)).toBe("sent"); await idle(st);
    expect(st.getState().phase).toBe("uncertain");
    expect(st.getState().note).toBe(MESSAGES.uncertain);
    expect(st.getState().outcome).toBeNull();                              // never "booked" from a sent request
    const token = st.getState().pending!.token;
    expect((await mine(u)).map((r) => r.client_token)).toEqual([token]);   // the database DID book it
    ph.reachable(); await st.check(); await idle(st);
    const o = st.getState().outcome!;
    expect(o.kind).toBe("booked");
    const rows = await mine(u);
    expect(rows).toHaveLength(1);
    expect(o.kind === "booked" && o.bookingId).toBe(rows[0].id);
    expect(st.getState().pending).toBeNull();
  });

  test("L2 server does not commit, answer lost: 'absent' believed only after the quiet time; retry reuses the token; 1 row", async () => {
    const u = P(2); signIn(u); const ph = phone(u); ph.mode("drop"); ph.reachable();
    const A = await selection(COURT_A, 7, tok(u));
    const st = store(ph.deps); await st.setUser(u);
    expect(await st.submit(A, u)).toBe("sent"); await idle(st);
    const token = st.getState().pending!.token;
    expect(await mine(u)).toHaveLength(0);
    await st.check(); await idle(st);
    expect(st.getState().phase).toBe("uncertain");
    expect(st.getState().note).toBe(MESSAGES.settling);                    // too early: not "didn't go through"
    ph.tick(QUIET_MS + 1); await st.check(); await idle(st);
    expect(st.getState().outcome).toMatchObject({ kind: "not-booked", message: MESSAGES.absent });
    expect(await mine(u)).toHaveLength(0);
    ph.mode("answer");
    expect(await st.submit(A, u)).toBe("sent"); await idle(st);           // the player taps Reserve again
    expect(st.getState().outcome?.kind).toBe("booked");
    const rows = await mine(u);
    expect(rows.map((r) => r.client_token)).toEqual([token]);              // same token: a replay-safe retry
  });

  test("L3 app killed during the reservation (it committed): restart finds the booking; 1 row", async () => {
    const u = P(3); signIn(u); const ph = phone(u);
    const A = await selection(COURT_A, 8, tok(u));
    const s1 = store(ph.deps); await s1.setUser(u);
    expect(await s1.submit(A, u)).toBe("sent"); await idle(s1);
    const token = s1.getState().pending!.token;
    s1.dispose();                                                          // killed
    ph.reachable();
    const s2 = store(ph.deps); await s2.setUser(u); await idle(s2);       // restart: reads the stored attempt, checks
    expect(s2.getState().outcome?.kind).toBe("booked");
    expect((await mine(u)).map((r) => r.client_token)).toEqual([token]);
  });

  test("L4 app restarted, the request commits LATE: early 'absent' not believed; then found; 1 row", async () => {
    const u = P(4); signIn(u); const ph = phone(u); ph.mode("drop");
    const A = await selection(COURT_A, 9, tok(u));
    const s1 = store(ph.deps); await s1.setUser(u);
    expect(await s1.submit(A, u)).toBe("sent"); await idle(s1);
    const late = attemptOf(s1);
    s1.dispose();
    ph.reachable();
    const s2 = store(ph.deps); await s2.setUser(u); await idle(s2);
    expect(s2.getState().phase).toBe("uncertain");
    expect(s2.getState().note).toBe(MESSAGES.settling);
    expect(s2.getState().outcome).toBeNull();
    const r = await reserve(late, { auth: { token: tok(u) }, attempts: 1, waitMs: () => 0 });   // the old request lands now
    expect(r.kind).toBe("reserved");
    ph.tick(QUIET_MS + 1); await s2.check(); await idle(s2);
    expect(s2.getState().outcome?.kind).toBe("booked");
    expect((await mine(u)).map((x) => x.client_token)).toEqual([late.token]);
  });

  test("L5 network down during recovery, then restored: no verdict offline; booked when back; 1 row", async () => {
    const u = P(5); signIn(u); const ph = phone(u);
    const A = await selection(COURT_A, 10, tok(u));
    const st = store(ph.deps); await st.setUser(u);
    expect(await st.submit(A, u)).toBe("sent"); await idle(st);
    ph.reachable(); net.offline();                                         // the real read fails like a lost connection
    await st.check(); await idle(st);
    expect(st.getState().phase).toBe("uncertain");
    expect(st.getState().note).toBe(MESSAGES.uncertain);
    expect(st.getState().outcome).toBeNull();
    ph.tick(QUIET_MS + 1); await st.check(); await idle(st);
    expect(st.getState().outcome).toBeNull();                              // still no verdict: never "absent" from silence
    net.online(); await st.check(); await idle(st);
    expect(st.getState().outcome?.kind).toBe("booked");
    expect(await mine(u)).toHaveLength(1);
  });

  test("L6 price changed after the commit, during recovery: booked at the accepted $30; a replay is that same booking", async () => {
    const u = P(6); signIn(u); const ph = phone(u);
    const A = await selection(COURT_A, 11, tok(u));
    expect(A.price).toBe(30);
    const st = store(ph.deps); await st.setUser(u);
    expect(await st.submit(A, u)).toBe("sent"); await idle(st);
    const again = attemptOf(st);
    setPrice(40);
    ph.reachable(); await st.check(); await idle(st);
    expect(st.getState().outcome?.kind).toBe("booked");
    const replay = await reserve(again, { auth: { token: tok(u) }, attempts: 1, waitMs: () => 0 });
    expect(replay.kind === "reserved" && replay.value.already && replay.value.recorded.court_price).toBe(30);
    const rows = await mine(u);
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].price_usd)).toBe(30);
  });

  test("L7 quote stale before it reached the server (expired quote): price changed, nothing booked; 0 rows", async () => {
    const u = P(7); signIn(u); const ph = phone(u); ph.mode("answer"); ph.reachable();
    const A = await selection(COURT_A, 12, tok(u));
    setPrice(40);
    const st = store(ph.deps); await st.setUser(u);
    expect(await st.submit(A, u)).toBe("sent"); await idle(st);
    const o = st.getState().outcome!;
    expect(o.kind).toBe("price-changed");
    expect(o.kind === "price-changed" && o.now.court_price).toBe(40);
    expect(await mine(u)).toHaveLength(0);
  });

  test("L8 slot taken by another player during recovery: not booked; retry refused; the slot has exactly 1 booking", async () => {
    const u = P(8), other = P(9); signIn(u); const ph = phone(u); ph.mode("drop"); ph.reachable();
    const A = await selection(COURT_B, 13, tok(u));
    const st = store(ph.deps); await st.setUser(u);
    expect(await st.submit(A, u)).toBe("sent"); await idle(st);
    signIn(other);                                                         // the other player's own phone
    const B = await selection(COURT_B, 13, tok(other));
    const r = await reserve({ token: randomUUID(), mode: B.mode, clubId: CLUB, courtId: COURT_B, start: new Date(B.start), end: new Date(new Date(B.start).getTime() + 3600000), quote: B.quote! },
      { auth: { token: tok(other) }, attempts: 1, waitMs: () => 0 });
    expect(r.kind === "reserved" ? "reserved" : JSON.stringify(r)).toBe("reserved");   // the other player got it meanwhile
    signIn(u);
    ph.tick(QUIET_MS + 1); await st.check(); await idle(st);
    expect(st.getState().outcome?.kind).toBe("not-booked");
    ph.mode("answer");
    expect(await st.submit(A, u)).toBe("sent"); await idle(st);
    expect(st.getState().outcome?.kind).toBe("not-booked");               // refused: taken
    expect(await mine(u)).toHaveLength(0);
    const at = await atSlot(A);
    expect(at).toHaveLength(1);
    expect(at[0].id).toBe(r.kind === "reserved" && r.value.bookingId);
  });

  test("L9 account switch while pending: B never sees or resolves A's attempt; A's resolves on return; A 1, B 0", async () => {
    const a = P(10), b = P(11); signIn(a); const ph = phone(a);
    const A = await selection(COURT_A, 14, tok(a));
    const st = store(ph.deps); await st.setUser(a);
    expect(await st.submit(A, a)).toBe("sent"); await idle(st);
    ph.reachable();
    ph.as(b); signIn(b); await st.setUser(b); await idle(st);
    expect(st.getState().pending).toBeNull();                              // nothing of A's shown to B
    expect(st.getState().outcome).toBeNull();
    const Bsel = await selection(COURT_A, 15, tok(b));
    ph.mode("answer");
    expect(await st.submit(Bsel, b)).toBe("sent"); await idle(st);        // B is not blocked by A's attempt
    expect(st.getState().outcome?.kind).toBe("booked");
    ph.as(a); signIn(a); await st.setUser(a); await idle(st);             // back to A: A's attempt is checked as A
    expect(st.getState().outcome?.kind).toBe("booked");
    expect(await mine(a)).toHaveLength(1);
    const rowsB = await mine(b);
    expect(rowsB).toHaveLength(1);
    expect(rowsB[0].start_at).not.toBe((await mine(a))[0].start_at);      // B has only B's own booking
  });

  test("L10 repeated Reserve taps during recovery: blocked in the app; concurrent replays at the server: 1 row", async () => {
    const u = P(12); signIn(u); const ph = phone(u);
    const A = await selection(COURT_A, 16, tok(u)), A2 = await selection(COURT_A, 17, tok(u));
    const st = store(ph.deps); await st.setUser(u);
    expect(await st.submit(A, u)).toBe("sent"); await idle(st);
    const att = attemptOf(st);
    for (const s of [A, A, A2, A, A2]) expect(await st.submit(s, u)).toBe("blocked");
    expect(ph.sent).toHaveLength(1);                                       // nothing more left the phone
    const many = await Promise.all(Array.from({ length: 6 }, () => reserve(att, { auth: { token: tok(u) }, attempts: 1, waitMs: () => 0 })));
    expect(many.every((r) => r.kind === "reserved")).toBe(true);
    expect(new Set(many.map((r) => r.kind === "reserved" && r.value.bookingId)).size).toBe(1);
    ph.reachable(); await st.check(); await idle(st);
    expect(st.getState().outcome?.kind).toBe("booked");
    const rows = await mine(u);
    expect(rows).toHaveLength(1);
    expect(rows[0].client_token).toBe(att.token);
  });
});
