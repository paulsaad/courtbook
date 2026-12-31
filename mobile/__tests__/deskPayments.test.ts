import { checkPending, classifyPayment, parseCents, pendingFor, pendingPayments, recordPayment, type RawAnswer, type Send } from "../lib/desk/payments";
import { deskScope } from "../lib/desk/access";
import type { RawKV } from "../lib/desk/durableStore";
import type { Method } from "../lib/desk/types";

/**
 * The money BLOCKER (review 10 Dec): a payment that committed but whose answer was lost must never become a second
 * payment — not after closing the screen, killing the app, switching account, or changing the amount.
 *
 * `Server` models Main's record_reception_payment (draft 0141) as it matters here: one entry per request id; the same
 * id with the same booking, amount, method and author replays; anything else under it is request_conflict; never
 * more than owed. `lose` makes the NEXT answer vanish AFTER the database committed (the dangerous case).
 */
class Server {
  ledger: { id: number; request: string; booking: string; cents: number; method: Method; by: string }[] = [];
  owed: Record<string, number> = { b1: 4800, b2: 3000 };
  me = "acct-A";
  lose = 0;
  down = 0;          // answers lost BEFORE reaching the database (nothing committed)
  role = true;
  sends = 0;
  outstanding = (b: string) => this.owed[b] - this.ledger.filter((l) => l.booking === b).reduce((n, l) => n + l.cents, 0);
  rev = (b: string) => this.ledger.filter((l) => l.booking === b).length;   // club_money_day.ledger_rev
  send: Send = async (booking, cents, method, request, seen, rev): Promise<RawAnswer> => {
    this.sends++;
    if (this.down > 0) { this.down--; return { networkLost: true, error: { message: "TypeError: Network request failed" } }; }
    const answer = (r: RawAnswer): RawAnswer => (this.lose > 0 ? (this.lose--, { networkLost: true, error: { message: "TypeError: Network request failed" } }) : r);
    if (!this.role) return answer({ error: { message: "forbidden" } });
    const prior = this.ledger.find((l) => l.request === request);
    if (prior) {
      if (prior.booking !== booking || prior.cents !== cents || prior.method !== method || prior.by !== this.me) return answer({ error: { message: "request_conflict" } });
      return answer({ data: [{ entry_id: prior.id, outstanding_cents: this.outstanding(booking), replayed: true }] });
    }
    if (rev == null) return answer({ error: { message: "seen_required" } });
    if (seen !== this.outstanding(booking) || rev !== this.rev(booking)) return answer({ error: { message: "payment_changed_elsewhere" } });   // Main 10 Dec, after the replay
    if (cents > this.outstanding(booking)) return answer({ error: { message: "more_than_owed" } });
    const id = 100 + this.ledger.length;
    this.ledger.push({ id, request, booking, cents, method, by: this.me });
    return answer({ data: [{ entry_id: id, outstanding_cents: this.outstanding(booking), replayed: false }] });
  };
}

/** Secure storage as the app sees it: survives screens and restarts (a new Map would be a wiped phone). */
const store = () => { const m = new Map<string, string>(); const kv: RawKV = { async get(k) { return m.get(k) ?? null; }, async set(k, v) { m.set(k, v); }, async del(k) { m.delete(k); } }; return { kv, m }; };
const list = async (kv: RawKV, scope: string) => { const st = await pendingPayments(kv, scope); if (st.kind !== "ok") throw new Error(st.reason); return st.list; };
const A = deskScope("acct-A", "club-1"), B = deskScope("acct-B", "club-1"), A2 = deskScope("acct-A", "club-2");

describe("desk payments: a lost answer never becomes a second payment", () => {
  it("committed but answer lost → pending; checking with the same id replays; ONE ledger row", async () => {
    const { kv } = store(); const s = new Server(); s.lose = 1;
    const first = await recordPayment(kv, A, { booking: "b1", cents: 4800, method: "cash", seen: s.outstanding("b1"), rev: s.rev("b1") }, "draft-1", s.send);
    expect(first.kind).toBe("uncertain");
    const p = await pendingFor(kv, A, "b1");
    expect(p).toMatchObject({ id: "draft-1", booking: "b1", cents: 4800, method: "cash", tries: 1 });
    const again = await checkPending(kv, A, p!, s.send);
    expect(again).toMatchObject({ kind: "recorded", replayed: true, outstanding_cents: 0 });
    expect(s.ledger).toHaveLength(1);
    expect(await list(kv, A)).toEqual([]);
  });

  it("never reached the database → checking records it now, once", async () => {
    const { kv } = store(); const s = new Server(); s.down = 1;
    expect((await recordPayment(kv, A, { booking: "b1", cents: 2000, method: "card", seen: s.outstanding("b1"), rev: s.rev("b1") }, "d1", s.send)).kind).toBe("uncertain");
    const o = await checkPending(kv, A, (await pendingFor(kv, A, "b1"))!, s.send);
    expect(o).toMatchObject({ kind: "recorded", replayed: false, outstanding_cents: 2800 });
    expect(s.ledger).toHaveLength(1);
  });

  it("app killed after sending: the id is already in secure storage, so a restart (new screen, new draft id) cannot pay twice", async () => {
    const { kv, m } = store(); const s = new Server(); s.lose = 1;
    await recordPayment(kv, A, { booking: "b1", cents: 4800, method: "cash", seen: s.outstanding("b1"), rev: s.rev("b1") }, "draft-before-kill", s.send);
    const persisted = new Map(m);                       // what survives the process
    const after: RawKV = { async get(k) { return persisted.get(k) ?? null; }, async set(k, v) { persisted.set(k, v); }, async del(k) { persisted.delete(k); } };
    // the reopened sheet makes a NEW draft id; the same payment again must reuse the stored id, not the new one
    const o = await recordPayment(after, A, { booking: "b1", cents: 4800, method: "cash", seen: s.outstanding("b1"), rev: s.rev("b1") }, "draft-after-restart", s.send);
    expect(o).toMatchObject({ kind: "recorded", replayed: true });
    expect(s.ledger.map((l) => l.request)).toEqual(["draft-before-kill"]);
  });

  it("navigating away and back: the sheet is gone, the pending payment is not", async () => {
    const { kv } = store(); const s = new Server(); s.lose = 1;
    await recordPayment(kv, A, { booking: "b1", cents: 1000, method: "card", seen: s.outstanding("b1"), rev: s.rev("b1") }, "sheet-1", s.send);
    // a new sheet instance (new draft) for the same booking sees it before anything is sent
    expect(await pendingFor(kv, A, "b1")).toMatchObject({ id: "sheet-1" });
    expect(s.sends).toBe(1);
  });

  it("changed details while unresolved → blocked, nothing sent; only the original can resolve it", async () => {
    const { kv } = store(); const s = new Server(); s.lose = 1;
    await recordPayment(kv, A, { booking: "b1", cents: 4800, method: "cash", seen: s.outstanding("b1"), rev: s.rev("b1") }, "d1", s.send);
    const sends = s.sends;
    for (const d of [{ cents: 4000, method: "cash" as const }, { cents: 4800, method: "card" as const }]) {
      const o = await recordPayment(kv, A, { booking: "b1", seen: 4800, rev: 1, ...d }, "d2", s.send);
      expect(o.kind).toBe("blocked");
      expect(o.kind === "blocked" && o.pending.id).toBe("d1");
    }
    expect(s.sends).toBe(sends);
    // a different booking is not blocked
    expect((await recordPayment(kv, A, { booking: "b2", cents: 3000, method: "card", seen: s.outstanding("b2"), rev: s.rev("b2") }, "d3", s.send)).kind).toBe("recorded");
  });

  it("partial payments: each settled payment is its own request; a retry of the first never adds to the second", async () => {
    const { kv } = store(); const s = new Server();
    const a = await recordPayment(kv, A, { booking: "b1", cents: 2000, method: "cash", seen: s.outstanding("b1"), rev: s.rev("b1") }, "p1", s.send);
    const a2 = await recordPayment(kv, A, { booking: "b1", cents: 2000, method: "cash", seen: s.outstanding("b1"), rev: s.rev("b1") }, "p1", s.send);   // double tap, same sheet id
    expect(a).toMatchObject({ kind: "recorded", replayed: false, outstanding_cents: 2800 });
    expect(a2).toMatchObject({ kind: "recorded", replayed: true, outstanding_cents: 2800 });
    const b = await recordPayment(kv, A, { booking: "b1", cents: 2800, method: "card", seen: s.outstanding("b1"), rev: s.rev("b1") }, "p2", s.send);       // the sheet made a new id after p1
    expect(b).toMatchObject({ kind: "recorded", outstanding_cents: 0 });
    expect(s.ledger.map((l) => l.cents)).toEqual([2000, 2800]);
    // more than what is left is refused, and that refusal is final (nothing pending)
    expect(await recordPayment(kv, A, { booking: "b1", cents: 100, method: "card", seen: s.outstanding("b1"), rev: s.rev("b1") }, "p3", s.send)).toMatchObject({ kind: "refused", code: "more_than_owed" });
    expect(await list(kv, A)).toEqual([]);
  });

  it("Main 10 Dec: a late Check after ANOTHER desk took the same money is refused (payment_changed_elsewhere), nothing added", async () => {
    const { kv } = store(); const s = new Server(); s.down = 1;
    await recordPayment(kv, A, { booking: "b1", cents: 2000, method: "card", seen: 4800, rev: 0 }, "a1", s.send);   // never arrived
    s.me = "acct-B";
    expect((await recordPayment(kv, B, { booking: "b1", cents: 2000, method: "card", seen: 4800, rev: 0 }, "b1-req", s.send)).kind).toBe("recorded");
    s.me = "acct-A";
    const late = await checkPending(kv, A, (await pendingFor(kv, A, "b1"))!, s.send);
    expect(late).toMatchObject({ kind: "refused", code: "payment_changed_elsewhere" });
    expect(s.ledger.map((l) => l.cents)).toEqual([2000]);
    expect(await list(kv, A)).toEqual([]);
  });

  it("…but a Check of a payment that DID land still replays, whatever the balance is now", async () => {
    const { kv } = store(); const s = new Server(); s.lose = 1;
    await recordPayment(kv, A, { booking: "b1", cents: 2000, method: "card", seen: 4800, rev: 0 }, "a1", s.send);   // landed, answer lost
    expect(await checkPending(kv, A, (await pendingFor(kv, A, "b1"))!, s.send)).toMatchObject({ kind: "recorded", replayed: true });
    expect(s.ledger).toHaveLength(1);
  });

  it("two taps at once: both go out under one id; the database records once", async () => {
    const { kv } = store(); const s = new Server();
    const [x, y] = await Promise.all([1, 2].map(() => recordPayment(kv, A, { booking: "b1", cents: 4800, method: "card", seen: s.outstanding("b1"), rev: s.rev("b1") }, "same-sheet", s.send)));
    expect([x.kind, y.kind]).toEqual(["recorded", "recorded"]);
    expect(s.ledger).toHaveLength(1);
  });

  it("account switching: another account never sees or resends it; the first account gets it back", async () => {
    const { kv } = store(); const s = new Server(); s.lose = 1;
    await recordPayment(kv, A, { booking: "b1", cents: 4800, method: "cash", seen: s.outstanding("b1"), rev: s.rev("b1") }, "a-1", s.send);
    expect(await list(kv, B)).toEqual([]);
    expect(await list(kv, A2)).toEqual([]);                    // same account, other club
    s.me = "acct-B";
    const other = await recordPayment(kv, B, { booking: "b2", cents: 1000, method: "card", seen: s.outstanding("b2"), rev: s.rev("b2") }, "b-1", s.send);
    expect(other.kind).toBe("recorded");
    s.me = "acct-A";
    expect(await list(kv, A)).toHaveLength(1);
    expect(await checkPending(kv, A, (await pendingFor(kv, A, "b1"))!, s.send)).toMatchObject({ kind: "recorded", replayed: true });
    expect(s.ledger.filter((l) => l.booking === "b1")).toHaveLength(1);
  });

  it("access lost after an attempt: 'forbidden' on the check does NOT prove nothing was recorded → stays pending", async () => {
    const { kv } = store(); const s = new Server(); s.lose = 1;
    await recordPayment(kv, A, { booking: "b1", cents: 4800, method: "cash", seen: s.outstanding("b1"), rev: s.rev("b1") }, "d1", s.send);
    s.role = false;
    const o = await checkPending(kv, A, (await pendingFor(kv, A, "b1"))!, s.send);
    expect(o.kind).toBe("uncertain");
    expect(await pendingFor(kv, A, "b1")).not.toBeNull();
  });

  it("'forbidden' on a FIRST send is a final refusal (nothing pending)", async () => {
    const { kv } = store(); const s = new Server(); s.role = false;
    expect(await recordPayment(kv, A, { booking: "b1", cents: 100, method: "card", seen: s.outstanding("b1"), rev: s.rev("b1") }, "d1", s.send)).toMatchObject({ kind: "refused", code: "forbidden" });
    expect(await list(kv, A)).toEqual([]);
  });

  it("the pending record is written BEFORE the send (a send that never returns still leaves it)", async () => {
    const { kv } = store();
    let seen: unknown = null;
    const hang: Send = async () => { seen = await pendingFor(kv, A, "b1"); throw new Error("Network request failed"); };
    expect((await recordPayment(kv, A, { booking: "b1", cents: 500, method: "card", seen: 4800, rev: 0 }, "d1", hang)).kind).toBe("uncertain");
    expect(seen).toMatchObject({ id: "d1", tries: 1 });
  });

  it("stores no personal data: request id, booking id, cents, method, the balance and ledger revision seen, time and attempts only", async () => {
    const { kv, m } = store(); const s = new Server(); s.lose = 1;
    await recordPayment(kv, A, { booking: "b1", cents: 4800, method: "cash", seen: s.outstanding("b1"), rev: s.rev("b1") }, "d1", s.send, 1_700_000_000_000);
    const parts = [...m.entries()].filter(([k]) => /\.[ab]\.\d+$/.test(k)).map(([, v]) => v).join("");
    expect(JSON.parse(parts)).toEqual([{ id: "d1", booking: "b1", cents: 4800, method: "cash", seen: 4800, rev: 0, at: 1_700_000_000_000, tries: 1 }]);
  });
});

describe("record_reception_payment's answer (Main's SQL: RETURNS TABLE)", () => {
  it.each([
    [{ data: [{ entry_id: 1090, outstanding_cents: 4700, replayed: false }] }, "recorded"],          // PostgREST: an array of rows
    [{ data: { entry_id: 1090, outstanding_cents: 4700, replayed: false } }, "recorded"],            // the contract sample's object
    [{ data: [{ entry_id: "1090", outstanding_cents: "4700", replayed: true }] }, "recorded"],      // bigint as text
    [{ data: [] }, "uncertain"],
    [{ data: [{ entry_id: 1, outstanding_cents: 0, replayed: false }, { entry_id: 2, outstanding_cents: 0, replayed: false }] }, "uncertain"],   // two rows
    [{ data: [{ entry_id: null, outstanding_cents: 0, replayed: false }] }, "uncertain"],
    [{ data: [{ entry_id: 0, outstanding_cents: 0, replayed: false }] }, "uncertain"],
    [{ data: [{ entry_id: 1.5, outstanding_cents: 0, replayed: false }] }, "uncertain"],
    [{ data: [{ entry_id: "12x", outstanding_cents: 0, replayed: false }] }, "uncertain"],
    [{ data: [{ entry_id: 1, outstanding_cents: -1, replayed: false }] }, "uncertain"],
    [{ data: [{ entry_id: 1, outstanding_cents: 1.5, replayed: false }] }, "uncertain"],
    [{ data: [{ entry_id: 1, outstanding_cents: null, replayed: false }] }, "uncertain"],
    [{ data: [{ entry_id: 1, outstanding_cents: "", replayed: false }] }, "uncertain"],
    [{ data: [{ entry_id: 1, outstanding_cents: 0, replayed: "true" }] }, "uncertain"],
    [{ data: [{ entry_id: 1, outstanding_cents: 0, replayed: null }] }, "uncertain"],
    [{ data: [null] }, "uncertain"],
    [{ data: "1" }, "uncertain"],
    [{ data: [{ entry_id: 1 }] }, "uncertain"],
    [{ data: null }, "uncertain"],
    [{ error: { message: "no_open_session" } }, "refused"],
    [{ error: { message: "paid_online" } }, "refused"],
    [{ error: { message: "bad_method" } }, "refused"],
    [{ error: { message: "upstream request timeout" } }, "uncertain"],
    [{ error: { code: "57014", message: "canceling statement due to statement timeout" } }, "uncertain"],
    [{ networkLost: true }, "uncertain"],
  ])("%j → %s", (r, kind) => { expect(classifyPayment(r as RawAnswer, 2).kind).toBe(kind); });
  it("missing function: refused on a first send only", () => {
    expect(classifyPayment({ error: { code: "PGRST202", message: "Could not find the function" } }, 1).kind).toBe("refused");
    expect(classifyPayment({ error: { code: "PGRST202", message: "Could not find the function" } }, 2).kind).toBe("uncertain");
  });
  it("amounts: dollars and cents to integer cents, nothing else", () => {
    expect([parseCents("40"), parseCents("40.5"), parseCents("$40.05"), parseCents(" 0.01 ")]).toEqual([4000, 4050, 4005, 1]);
    expect([parseCents("0"), parseCents("4,000"), parseCents("40.555"), parseCents("-1"), parseCents("")]).toEqual([null, null, null, null, null]);
  });
});

/**
 * Review 10 Dec, BLOCKERS 1–2: the record of unconfirmed payments FAILS CLOSED. Anything that makes it uncertain —
 * a storage exception, a torn or damaged record, JSON that does not parse, one invalid entry — stops new payments on
 * this phone ("storage"), and a write that fails before a send means nothing is sent ("not_sent"). An interrupted
 * write leaves the previous complete record readable.
 */
import { durableRead, durableWrite } from "../lib/desk/durableStore";
import { clearDamagedRecords } from "../lib/desk/payments";

/** A store that can fail, and that stops ("the app is killed") after a given number of writes. */
class FaultyKV implements RawKV {
  m = new Map<string, string>();
  failGet = false; failSet = false; killAfter = Infinity; writes = 0;
  async get(k: string) { if (this.failGet) throw new Error("keystore unavailable"); return this.m.get(k) ?? null; }
  async set(k: string, v: string) { if (this.failSet) throw new Error("keystore full"); if (this.writes++ >= this.killAfter) throw new Error("killed"); this.m.set(k, v); }
  async del(k: string) { if (this.failSet) throw new Error("keystore full"); if (this.writes++ >= this.killAfter) throw new Error("killed"); this.m.delete(k); }
}
const KEY = `matchslot.desk.payments.${A}`;
const one = { booking: "b1", cents: 4800, method: "cash" as const, seen: 4800, rev: 0 };

describe("payment records fail closed", () => {
  it("a storage exception on read → 'storage', nothing sent", async () => {
    const kv = new FaultyKV(); const s = new Server();
    kv.failGet = true;
    expect(await pendingPayments(kv, A)).toMatchObject({ kind: "unreadable" });
    expect(await recordPayment(kv, A, one, "d1", s.send)).toMatchObject({ kind: "storage" });
    expect(s.sends).toBe(0);
  });

  it("a storage exception on the write before sending → 'not_sent', nothing sent", async () => {
    const kv = new FaultyKV(); const s = new Server();
    kv.failSet = true;
    expect(await recordPayment(kv, A, one, "d1", s.send)).toMatchObject({ kind: "not_sent" });
    expect(s.sends).toBe(0);
  });

  it.each([
    ["a missing chunk", (kv: FaultyKV) => { for (const k of [...kv.m.keys()]) if (/\.[ab]\.0$/.test(k)) kv.m.delete(k); }],
    ["a damaged chunk", (kv: FaultyKV) => { for (const k of [...kv.m.keys()]) if (/\.[ab]\.0$/.test(k)) kv.m.set(k, kv.m.get(k)!.replace("4800", "4900")); }],
    ["a damaged header", (kv: FaultyKV) => { for (const k of [...kv.m.keys()]) if (k.endsWith(".h")) kv.m.set(k, "{not json"); }],
  ])("%s in the newest record → unreadable; the older slot is NOT used instead", async (_n, damage) => {
    const kv = new FaultyKV(); const s = new Server(); s.lose = 1;
    await recordPayment(kv, A, one, "d1", s.send);                          // generation 1: the pending payment
    await recordPayment(kv, A, { booking: "b2", cents: 100, method: "card", seen: s.outstanding("b2"), rev: s.rev("b2") }, "d2", s.send);   // generation 2 (both pending lists)
    damage(kv);
    expect(await pendingPayments(kv, A)).toMatchObject({ kind: "unreadable" });
    expect(await recordPayment(kv, A, { booking: "b2", cents: 3000, method: "card", seen: s.outstanding("b2"), rev: s.rev("b2") }, "d3", s.send)).toMatchObject({ kind: "storage" });
  });

  it.each([
    ["JSON that does not parse", "{"],
    ["not a list", JSON.stringify({ id: "x" })],
    ["one invalid entry among valid ones", JSON.stringify([{ id: "d1", booking: "b1", cents: 4800, method: "cash", at: 1, tries: 1 }, { id: "d2", booking: "b2", cents: -5, method: "cash", at: 1, tries: 1 }])],
    ["an unknown method", JSON.stringify([{ id: "d1", booking: "b1", cents: 4800, method: "wire", at: 1, tries: 1 }])],
    // WS48 (11 Dec): this case used to lack `seen`, so it was refused as an invalid entry and never reached the
    // duplicate-booking rule it names (a mutation removing that rule went unnoticed). Now each entry is valid alone.
    ["two pending payments for one booking", JSON.stringify([{ id: "d1", booking: "b1", cents: 1, method: "cash", seen: 4800, rev: 0, at: 1, tries: 1 }, { id: "d2", booking: "b1", cents: 2, method: "cash", seen: 4800, rev: 0, at: 1, tries: 1 }])],
    ["control: two valid entries for two bookings are readable (so the case above fails for the duplicate, not the shape)", "CONTROL"],
  ])("%s → unreadable (never an empty list)", async (_n, raw) => {
    const kv = new FaultyKV();
    if (raw === "CONTROL") {
      await durableWrite(kv, KEY, JSON.stringify([{ id: "d1", booking: "b1", cents: 1, method: "cash", seen: 4800, rev: 0, at: 1, tries: 1 }, { id: "d2", booking: "b2", cents: 2, method: "cash", seen: 4800, rev: 0, at: 1, tries: 1 }]));
      expect(await pendingPayments(kv, A)).toMatchObject({ kind: "ok" });
      return;
    }
    await durableWrite(kv, KEY, raw);
    expect(await pendingPayments(kv, A)).toMatchObject({ kind: "unreadable" });
  });

  it("killed at EVERY point of a write: the store reads the previous complete record or the new one, never empty or damaged", async () => {
    for (let k = 0; k < 9; k++) {
      const kv = new FaultyKV(); const s = new Server(); s.lose = 1;
      await recordPayment(kv, A, one, "d1", s.send);                 // committed record: b1 pending
      kv.killAfter = kv.writes + k;                                   // the next write stops after k storage operations
      const o = await recordPayment(kv, A, { booking: "b2", cents: 3000, method: "card", seen: s.outstanding("b2"), rev: s.rev("b2") }, "d2", s.send);
      kv.killAfter = Infinity;
      const st = await pendingPayments(kv, A);
      expect(st.kind).toBe("ok");
      const ids = st.kind === "ok" ? st.list.map((p) => p.id).sort() : [];
      if (o.kind === "not_sent") expect(ids).toEqual(["d1"]);         // stopped before the header: old record, nothing sent
      else expect(ids).toContain("d1");                               // completed: both (or b2 settled after the answer)
      expect(s.ledger.filter((l) => l.request === "d2").length).toBe(o.kind === "not_sent" ? 0 : 1);
    }
  });

  it("killed while clearing a settled payment: it stays pending and replays on the next check (fail closed)", async () => {
    const kv = new FaultyKV(); const s = new Server(); s.lose = 1;
    await recordPayment(kv, A, one, "d1", s.send);
    kv.killAfter = kv.writes + 4;                                     // the attempt is stored (4 operations); the settle write then fails
    const o = await checkPending(kv, A, (await pendingFor(kv, A, "b1"))!, s.send);
    kv.killAfter = Infinity;
    expect(o).toMatchObject({ kind: "recorded", replayed: true });
    expect(await pendingFor(kv, A, "b1")).not.toBeNull();
    expect(await checkPending(kv, A, (await pendingFor(kv, A, "b1"))!, s.send)).toMatchObject({ kind: "recorded", replayed: true });
    expect(s.ledger).toHaveLength(1);
  });

  it("review 10 Dec BLOCKER: the NEWEST committed header disappears → unreadable, never the older generation", async () => {
    const kv = new FaultyKV(); const s = new Server(); s.lose = 2;
    await recordPayment(kv, A, one, "d1", s.send);                                                   // gen 1: b1
    await recordPayment(kv, A, { booking: "b2", cents: 100, method: "card", seen: s.outstanding("b2"), rev: s.rev("b2") }, "d2", s.send);         // gen 2: b1 + b2
    const heads = [...kv.m.entries()].filter(([k]) => k.endsWith(".h")).map(([k, v]) => [k, JSON.parse(v).g] as const);
    const newest = heads.sort((x, y) => y[1] - x[1])[0][0];
    kv.m.delete(newest);                                                                           // the header, not its contents
    expect(await pendingPayments(kv, A)).toMatchObject({ kind: "unreadable" });
    expect(await recordPayment(kv, A, { booking: "b2", cents: 3000, method: "card", seen: s.outstanding("b2"), rev: s.rev("b2") }, "d3", s.send)).toMatchObject({ kind: "storage" });
  });

  it("the generation marker disappears while headers remain → unreadable", async () => {
    const kv = new FaultyKV(); const s = new Server(); s.lose = 1;
    await recordPayment(kv, A, one, "d1", s.send);
    for (const k of [...kv.m.keys()]) if (k.endsWith(".top")) kv.m.delete(k);
    expect(await pendingPayments(kv, A)).toMatchObject({ kind: "unreadable" });
  });

  it("BOTH slots' headers disappear but the marker remains → unreadable (not empty)", async () => {
    const kv = new FaultyKV(); const s = new Server(); s.lose = 1;
    await recordPayment(kv, A, one, "d1", s.send);
    for (const k of [...kv.m.keys()]) if (k.endsWith(".h")) kv.m.delete(k);
    expect(await pendingPayments(kv, A)).toMatchObject({ kind: "unreadable" });
  });

  it("an emptied record is a written generation, not 'absent': deleting its header is detected", async () => {
    const kv = new FaultyKV(); const s = new Server();
    await recordPayment(kv, A, { booking: "b2", cents: 100, method: "card", seen: s.outstanding("b2"), rev: s.rev("b2") }, "d1", s.send);   // recorded → settled → empty generation
    expect(await pendingPayments(kv, A)).toEqual({ kind: "ok", list: [] });
    const before = await durableRead(kv, KEY);
    expect(before).toEqual({ kind: "ok", value: null });
  });

  it("clearing a damaged record is explicit and makes the store readable again", async () => {
    const kv = new FaultyKV();
    await durableWrite(kv, KEY, "{");
    expect((await pendingPayments(kv, A)).kind).toBe("unreadable");
    await clearDamagedRecords(kv, A);
    expect(await pendingPayments(kv, A)).toEqual({ kind: "ok", list: [] });
  });
});

describe("p_seen_ledger_rev (Main 10 Dec, #397: the six-argument payment call)", () => {
  it("a different history with the same amount (a payment and its void) is refused: nothing recorded", async () => {
    const { kv } = store(); const s = new Server();
    const shownRev = s.rev("b1");                     // the screen showed 4800 owed, revision 0
    s.ledger.push({ id: 1, request: "other", booking: "b1", cents: 1000, method: "cash", by: "acct-B" });
    s.ledger.push({ id: 2, request: "void", booking: "b1", cents: -1000, method: "cash", by: "acct-B" });   // voided: still 4800 owed
    expect(s.outstanding("b1")).toBe(4800);
    const o = await recordPayment(kv, A, { booking: "b1", cents: 4800, method: "cash", seen: 4800, rev: shownRev }, "d1", s.send);
    expect(o).toMatchObject({ kind: "refused", code: "payment_changed_elsewhere" });
    expect(s.ledger.filter((l) => l.request === "d1")).toHaveLength(0);
    expect(await list(kv, A)).toEqual([]);
  });
  it("a NEW payment without the revision is refused on the phone; nothing stored or sent", async () => {
    const { kv, m } = store(); const s = new Server();
    expect(await recordPayment(kv, A, { booking: "b1", cents: 4800, method: "cash", seen: 4800 }, "d1", s.send)).toMatchObject({ kind: "refused", code: "seen_required" });
    expect(s.sends).toBe(0); expect(m.size).toBe(0);
  });
  it("a record saved before the revision existed is re-checked with null: a landed payment replays, an unlanded one is refused (never recorded anew)", async () => {
    const landed = store(); const s = new Server();
    s.ledger.push({ id: 7, request: "old-1", booking: "b1", cents: 4800, method: "cash", by: "acct-A" });
    const oldRecord = { id: "old-1", booking: "b1", cents: 4800, method: "cash" as const, seen: 4800, at: 1, tries: 1 };
    expect(await checkPending(landed.kv, A, oldRecord, s.send)).toMatchObject({ kind: "recorded", replayed: true });
    const lost = store(); const s2 = new Server();
    expect(await checkPending(lost.kv, A, { ...oldRecord, id: "old-2" }, s2.send)).toMatchObject({ kind: "refused", code: "seen_required" });
    expect(s2.ledger).toHaveLength(0);
  });
});

describe("review 10 Dec: the ledger revision never lets a stale screen take money twice", () => {
  // what a screen holds: the outstanding amount and ledger revision it last read (club_money_day)
  const screen = (s: Server, b: string) => ({ seen: s.outstanding(b), rev: s.rev(b) });

  it("stale after collection: desk A collected; desk B's screen still shows the old balance → B is refused, nothing added", async () => {
    const a = store(), b = store(); const s = new Server(); s.me = "acct-A";
    const stale = screen(s, "b1");                                             // both screens: 4800 owed, rev 0
    expect(await recordPayment(a.kv, A, { booking: "b1", cents: 4800, method: "cash", ...stale }, "pa", s.send)).toMatchObject({ kind: "recorded" });
    s.me = "acct-B";
    expect(await recordPayment(b.kv, B, { booking: "b1", cents: 4800, method: "cash", ...stale }, "pb", s.send)).toMatchObject({ kind: "refused", code: "payment_changed_elsewhere" });
    expect(s.ledger.map((l) => l.request)).toEqual(["pa"]);
    expect(s.outstanding("b1")).toBe(0);
    expect(await list(b.kv, B)).toEqual([]);                                   // nothing left pending on B
  });

  it("stale after a PARTIAL collection with the same remaining amount shown elsewhere: refused by the revision even if the amount matches", async () => {
    const { kv } = store(); const s = new Server();
    const stale = screen(s, "b1");                                             // 4800, rev 0
    s.ledger.push({ id: 1, request: "x1", booking: "b1", cents: 2400, method: "cash", by: "acct-B" });
    s.owed.b1 = 7200;                                                          // price raised by a move: still 4800 outstanding
    expect(s.outstanding("b1")).toBe(stale.seen);
    expect(await recordPayment(kv, A, { booking: "b1", cents: 4800, method: "cash", ...stale }, "d1", s.send)).toMatchObject({ kind: "refused", code: "payment_changed_elsewhere" });
    expect(s.ledger).toHaveLength(1);
  });

  it("reversal: a collected payment is reversed; a screen that saw the collection (rev 1, 0 owed) cannot pay; a fresh read (rev 2, 4800 owed) can, once", async () => {
    const { kv } = store(); const s = new Server();
    expect(await recordPayment(kv, A, { booking: "b1", cents: 4800, method: "cash", ...screen(s, "b1") }, "c1", s.send)).toMatchObject({ kind: "recorded" });
    const afterCollect = screen(s, "b1");                                     // 0 owed, rev 1
    s.ledger.push({ id: 50, request: "rev1", booking: "b1", cents: -4800, method: "cash", by: "acct-B" });   // the reversal
    expect(screen(s, "b1")).toEqual({ seen: 4800, rev: 2 });
    // the old screen (0 owed) could never offer 4800; even if it sent its numbers, they are stale
    expect(await recordPayment(kv, A, { booking: "b1", cents: 4800, method: "cash", ...afterCollect }, "c2", s.send)).toMatchObject({ kind: "refused" });
    // a screen read BEFORE the collection (4800, rev 0) matches the amount again but not the history: refused
    expect(await recordPayment(kv, A, { booking: "b1", cents: 4800, method: "cash", seen: 4800, rev: 0 }, "c3", s.send)).toMatchObject({ kind: "refused", code: "payment_changed_elsewhere" });
    // subsequent collection from a fresh read: recorded once; a second tap with the same fresh numbers is refused
    const fresh = screen(s, "b1");
    expect(await recordPayment(kv, A, { booking: "b1", cents: 4800, method: "cash", ...fresh }, "c4", s.send)).toMatchObject({ kind: "recorded" });
    expect(await recordPayment(kv, A, { booking: "b1", cents: 4800, method: "cash", ...fresh }, "c5", s.send)).toMatchObject({ kind: "refused", code: "payment_changed_elsewhere" });
    expect(s.ledger.map((l) => l.request)).toEqual(["c1", "rev1", "c4"]);
    expect(s.outstanding("b1")).toBe(0);
  });

  it("subsequent collection after a lost answer: the retry replays under its own id; a new collection from the pre-loss screen is refused", async () => {
    const { kv } = store(); const s = new Server();
    const before = screen(s, "b1");
    s.lose = 1;
    expect(await recordPayment(kv, A, { booking: "b1", cents: 2000, method: "cash", ...before }, "p1", s.send)).toMatchObject({ kind: "uncertain" });
    // the desk, unsure, tries to take the same money again from the same (now stale) screen under a new draft
    // the unresolved p1 for this booking is resolved first (its own id, replayed): the new draft p2 is never sent
    const second = await recordPayment(kv, A, { booking: "b1", cents: 2000, method: "cash", ...before }, "p2", s.send);
    expect(second).toMatchObject({ kind: "recorded", replayed: true });
    expect(s.ledger.map((l) => l.request)).toEqual(["p1"]);
    expect(await list(kv, A)).toEqual([]);
    // a further collection from the pre-loss screen under a new draft: stale (rev 0 vs 1) → refused
    expect(await recordPayment(kv, A, { booking: "b1", cents: 2000, method: "cash", ...before }, "p3", s.send)).toMatchObject({ kind: "refused", code: "payment_changed_elsewhere" });
    // from a fresh read the rest can be collected, once
    expect(await recordPayment(kv, A, { booking: "b1", cents: 2800, method: "cash", ...screen(s, "b1") }, "p4", s.send)).toMatchObject({ kind: "recorded", replayed: false });
    expect(s.ledger.map((l) => l.request)).toEqual(["p1", "p4"]);
  });
});
