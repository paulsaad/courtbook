/**
 * 13 Dec (Paul: the lost-response mechanism must be fixture-only, excluded from production, explicitly gated and limited
 * to synthetic accounts and clubs). The test tools' connection fault (lib/testFaults.ts) on the REAL local database,
 * through the app's own reservation store and its real gate: the session's email and the club's server-set
 * fixture_generation (a signed-in caller can never set it: 0153's guard).
 *
 *  F1 a real account (ordinary id, no @courtbook.test email) at a fixture club → NOT applied: booked normally, answer kept
 *  F1b @courtbook.test email but not a dfx-090 account id, or a fixture id without that email → NOT applied
 *  F2 a synthetic account at a real club, fault on                     → NOT applied: booked normally
 *  F3 a synthetic account at a fixture club, answer lost               → applied: booked once in the database, the app
 *                                                                         says "not confirmed yet"; fault off → found
 *  F4 a synthetic account at a fixture club, request lost              → applied: nothing in the database; fault off,
 *                                                                         Reserve again → exactly one booking
 * Every verdict from the database's own rows. Availability (staging app only) is unit-tested in testBuild.test.tsx.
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
import { findByToken } from "../../lib/reserve";
import { REFUSAL_WORDS, __setFaultsAvailableForTests, faultRefusal, setFault, withLookupFault } from "../../lib/testFaults";
import { jwt, signIn } from "./localSupabase";
import { dbRows } from "./fixtures";

const FIXTURE_CLUB = "c8600000-0000-4000-8000-0000000000c8", FIXTURE_COURT = "c8700000-0000-4000-8000-0000000000c8";
const REAL_CLUB = "c8000000-0000-4000-8000-0000000000c8", REAL_COURT = "c8200000-0000-4000-8000-0000000000c8";
const P = (n: number) => `d8${n.toString(16).padStart(2, "0")}0000-0000-4000-8000-0000000000d8`;   // seed-lostresp.sql: ordinary
const FX = (n: number) => `df090900-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;     // dfx-090-shaped fixture ids
const tokens = new Map<string, string>();
const tok = (id: string) => {
  if (!tokens.has(id)) tokens.set(id, jwt({ sub: id, role: "authenticated", session_id: randomUUID(), amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] }));
  return tokens.get(id)!;
};
const slot = (hh: number) => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() + 5); return new Date(d.getTime() + (hh - 2) * 3600000); };
async function selection(club: string, court: string, hh: number, as: string): Promise<Selection> {
  const start = slot(hh), end = new Date(start.getTime() + 3600000);
  const q = await fetchQuote(court, start, end, as);
  if (q.kind !== "ok") throw new Error(`no quote: ${JSON.stringify(q)}`);
  return { key: `${court}|${start.toISOString()}|60`, mode: q.quote.payment_mode, clubId: club, clubName: "Club", timezone: "Asia/Beirut", courtId: court, courtName: "Court",
    date: start.toISOString().slice(0, 10), start: start.toISOString(), minutes: 60, price: q.quote.court_price, fee: q.quote.platform_fee, quote: q.quote };
}
const settle = async () => { for (let i = 0; i < 80; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 30)); };
async function idle(st: PendingReservations) { for (let i = 0; i < 300 && ["sending", "checking"].includes(st.getState().phase); i++) await new Promise((r) => setTimeout(r, 50)); await settle(); }
const mine = (u: string) => dbRows<{ id: string; client_token: string }>(`bookings?player_id=eq.${u}&status=neq.cancelled&select=id,client_token`);

let clock = Date.now();
function deps(u: string): Deps {
  return {
    ...realDeps,                                                        // reserve = withReserveFault(real reserve) as shipped
    storage: ChunkedSecureStore,
    session: async () => ({ userId: u, token: tok(u) }),
    lookup: (t, owner, expect) => withLookupFault((x) => findByToken(x, { userId: owner, token: tok(owner) }, expect), t),
    newAttempt: (a) => ({ ...a, token: randomUUID() }),   // expo-crypto has no Node implementation in the journeys
    isOnline: () => true,
    now: () => clock,
    onAuthLost: () => undefined,
  };
}

describe("connection faults act only for synthetic accounts at fixture clubs (real gate, real database)", () => {
  const stores: PendingReservations[] = [];
  const store = (u: string) => { const s = new PendingReservations(deps(u)); stores.push(s); return s; };
  beforeEach(() => { mockKeystore.clear(); __setFaultsAvailableForTests(true); clock = Date.now(); });
  afterEach(() => { for (const s of stores.splice(0)) s.dispose(); setFault("off"); signIn(null); });

  test("F1 a real account at a fixture club: the fault does not act; booked normally", async () => {
    const u = P(13); signIn(u);                                          // no @courtbook.test email
    const A = await selection(FIXTURE_CLUB, FIXTURE_COURT, 9, tok(u));
    const st = store(u); await st.setUser(u);
    setFault("answer-lost");
    expect(await st.submit(A, u)).toBe("sent"); await idle(st);
    expect(st.getState().outcome?.kind).toBe("booked");
    expect(faultRefusal()).toBe(REFUSAL_WORDS.account);
    expect(await mine(u)).toHaveLength(1);
  });

  test("F1b the email alone, or the id alone, is not enough", async () => {
    for (const [u, email, hh] of [[P(14), "lost.s14@courtbook.test", 13], [FX(4), "someone@example.com", 14]] as const) {
      signIn(u, email);
      const A = await selection(FIXTURE_CLUB, FIXTURE_COURT, hh, tok(u));
      const st = store(u); await st.setUser(u);
      setFault("request-lost");
      expect(await st.submit(A, u)).toBe("sent"); await idle(st);
      expect(st.getState().outcome?.kind).toBe("booked");
      expect(faultRefusal()).toBe(REFUSAL_WORDS.account);
      setFault("off");
    }
  });

  test("F2 a synthetic account at a real club: the fault does not act; booked normally", async () => {
    const u = FX(1); signIn(u, "club.player.a.g09@courtbook.test");
    const A = await selection(REAL_CLUB, REAL_COURT, 10, tok(u));
    const st = store(u); await st.setUser(u);
    setFault("request-lost");
    expect(await st.submit(A, u)).toBe("sent"); await idle(st);
    expect(st.getState().outcome?.kind).toBe("booked");
    expect(faultRefusal()).toBe(REFUSAL_WORDS.club);
    expect(await mine(u)).toHaveLength(1);
  });

  test("F3 a synthetic account at a fixture club, answer lost: booked once, shown 'not confirmed', then found", async () => {
    const u = FX(2); signIn(u, "club.player.i.g09@courtbook.test");
    const A = await selection(FIXTURE_CLUB, FIXTURE_COURT, 11, tok(u));
    const st = store(u); await st.setUser(u);
    setFault("answer-lost");
    expect(await st.submit(A, u)).toBe("sent"); await idle(st);
    expect(faultRefusal()).toBeNull();
    expect(st.getState().phase).toBe("uncertain");
    expect(st.getState().outcome).toBeNull();
    const token = st.getState().pending!.token;
    expect((await mine(u)).map((r) => r.client_token)).toEqual([token]);  // really booked
    await st.check(); await idle(st);
    expect(st.getState().outcome).toBeNull();                              // still held back while the fault is on
    setFault("off");
    await st.check(); await idle(st);
    expect(st.getState().outcome?.kind).toBe("booked");
    expect(await mine(u)).toHaveLength(1);
  });

  test("F4 a synthetic account at a fixture club, request lost: nothing booked; Reserve again after → exactly one", async () => {
    const u = FX(3); signIn(u, "club.reception2.g09@courtbook.test");
    const A = await selection(FIXTURE_CLUB, FIXTURE_COURT, 12, tok(u));
    const st = store(u); await st.setUser(u);
    setFault("request-lost");
    expect(await st.submit(A, u)).toBe("sent"); await idle(st);
    expect(await mine(u)).toHaveLength(0);
    const token = st.getState().pending!.token;
    setFault("off");
    clock += QUIET_MS + 1; await st.check(); await idle(st);
    expect(st.getState().outcome).toMatchObject({ kind: "not-booked", message: MESSAGES.absent });
    expect(await st.submit(A, u)).toBe("sent"); await idle(st);
    expect(st.getState().outcome?.kind).toBe("booked");
    expect((await mine(u)).map((r) => r.client_token)).toEqual([token]);
  });
});
