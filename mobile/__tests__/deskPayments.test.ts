import { checkPending, classifyPayment, parseCents, pendingFor, pendingPayments, recordPayment, type RawAnswer, type Send } from "../lib/desk/payments";
import { deskScope } from "../lib/desk/access";
import type { KV } from "../lib/desk/walkIn";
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
  send: Send = async (booking, cents, method, request): Promise<RawAnswer> => {
    this.sends++;
    if (this.down > 0) { this.down--; return { networkLost: true, error: { message: "TypeError: Network request failed" } }; }
    const answer = (r: RawAnswer): RawAnswer => (this.lose > 0 ? (this.lose--, { networkLost: true, error: { message: "TypeError: Network request failed" } }) : r);
    if (!this.role) return answer({ error: { message: "forbidden" } });
    const prior = this.ledger.find((l) => l.request === request);
    if (prior) {
      if (prior.booking !== booking || prior.cents !== cents || prior.method !== method || prior.by !== this.me) return answer({ error: { message: "request_conflict" } });
      return answer({ data: [{ entry_id: prior.id, outstanding_cents: this.outstanding(booking), replayed: true }] });
    }
    if (cents > this.outstanding(booking)) return answer({ error: { message: "more_than_owed" } });
    const id = 100 + this.ledger.length;
    this.ledger.push({ id, request, booking, cents, method, by: this.me });
    return answer({ data: [{ entry_id: id, outstanding_cents: this.outstanding(booking), replayed: false }] });
  };
}

/** Secure storage as the app sees it: survives screens and restarts (a new Map would be a wiped phone). */
const store = () => { const m = new Map<string, string>(); const kv: KV = { async get(k) { return m.get(k) ?? null; }, async set(k, v) { m.set(k, v); }, async del(k) { m.delete(k); } }; return { kv, m }; };
const A = deskScope("acct-A", "club-1"), B = deskScope("acct-B", "club-1"), A2 = deskScope("acct-A", "club-2");

describe("desk payments: a lost answer never becomes a second payment", () => {
  it("committed but answer lost → pending; checking with the same id replays; ONE ledger row", async () => {
    const { kv } = store(); const s = new Server(); s.lose = 1;
    const first = await recordPayment(kv, A, { booking: "b1", cents: 4800, method: "cash" }, "draft-1", s.send);
    expect(first.kind).toBe("uncertain");
    const p = await pendingFor(kv, A, "b1");
    expect(p).toMatchObject({ id: "draft-1", booking: "b1", cents: 4800, method: "cash", tries: 1 });
    const again = await checkPending(kv, A, p!, s.send);
    expect(again).toMatchObject({ kind: "recorded", replayed: true, outstanding_cents: 0 });
    expect(s.ledger).toHaveLength(1);
    expect(await pendingPayments(kv, A)).toEqual([]);
  });

  it("never reached the database → checking records it now, once", async () => {
    const { kv } = store(); const s = new Server(); s.down = 1;
    expect((await recordPayment(kv, A, { booking: "b1", cents: 2000, method: "card" }, "d1", s.send)).kind).toBe("uncertain");
    const o = await checkPending(kv, A, (await pendingFor(kv, A, "b1"))!, s.send);
    expect(o).toMatchObject({ kind: "recorded", replayed: false, outstanding_cents: 2800 });
    expect(s.ledger).toHaveLength(1);
  });

  it("app killed after sending: the id is already in secure storage, so a restart (new screen, new draft id) cannot pay twice", async () => {
    const { kv, m } = store(); const s = new Server(); s.lose = 1;
    await recordPayment(kv, A, { booking: "b1", cents: 4800, method: "cash" }, "draft-before-kill", s.send);
    const persisted = new Map(m);                       // what survives the process
    const after: KV = { async get(k) { return persisted.get(k) ?? null; }, async set(k, v) { persisted.set(k, v); }, async del(k) { persisted.delete(k); } };
    // the reopened sheet makes a NEW draft id; the same payment again must reuse the stored id, not the new one
    const o = await recordPayment(after, A, { booking: "b1", cents: 4800, method: "cash" }, "draft-after-restart", s.send);
    expect(o).toMatchObject({ kind: "recorded", replayed: true });
    expect(s.ledger.map((l) => l.request)).toEqual(["draft-before-kill"]);
  });

  it("navigating away and back: the sheet is gone, the pending payment is not", async () => {
    const { kv } = store(); const s = new Server(); s.lose = 1;
    await recordPayment(kv, A, { booking: "b1", cents: 1000, method: "card" }, "sheet-1", s.send);
    // a new sheet instance (new draft) for the same booking sees it before anything is sent
    expect(await pendingFor(kv, A, "b1")).toMatchObject({ id: "sheet-1" });
    expect(s.sends).toBe(1);
  });

  it("changed details while unresolved → blocked, nothing sent; only the original can resolve it", async () => {
    const { kv } = store(); const s = new Server(); s.lose = 1;
    await recordPayment(kv, A, { booking: "b1", cents: 4800, method: "cash" }, "d1", s.send);
    const sends = s.sends;
    for (const d of [{ cents: 4000, method: "cash" as const }, { cents: 4800, method: "card" as const }]) {
      const o = await recordPayment(kv, A, { booking: "b1", ...d }, "d2", s.send);
      expect(o.kind).toBe("blocked");
      expect(o.kind === "blocked" && o.pending.id).toBe("d1");
    }
    expect(s.sends).toBe(sends);
    // a different booking is not blocked
    expect((await recordPayment(kv, A, { booking: "b2", cents: 3000, method: "card" }, "d3", s.send)).kind).toBe("recorded");
  });

  it("partial payments: each settled payment is its own request; a retry of the first never adds to the second", async () => {
    const { kv } = store(); const s = new Server();
    const a = await recordPayment(kv, A, { booking: "b1", cents: 2000, method: "cash" }, "p1", s.send);
    const a2 = await recordPayment(kv, A, { booking: "b1", cents: 2000, method: "cash" }, "p1", s.send);   // double tap, same sheet id
    expect(a).toMatchObject({ kind: "recorded", replayed: false, outstanding_cents: 2800 });
    expect(a2).toMatchObject({ kind: "recorded", replayed: true, outstanding_cents: 2800 });
    const b = await recordPayment(kv, A, { booking: "b1", cents: 2800, method: "card" }, "p2", s.send);       // the sheet made a new id after p1
    expect(b).toMatchObject({ kind: "recorded", outstanding_cents: 0 });
    expect(s.ledger.map((l) => l.cents)).toEqual([2000, 2800]);
    // more than what is left is refused, and that refusal is final (nothing pending)
    expect(await recordPayment(kv, A, { booking: "b1", cents: 100, method: "card" }, "p3", s.send)).toMatchObject({ kind: "refused", code: "more_than_owed" });
    expect(await pendingPayments(kv, A)).toEqual([]);
  });

  it("two taps at once: both go out under one id; the database records once", async () => {
    const { kv } = store(); const s = new Server();
    const [x, y] = await Promise.all([1, 2].map(() => recordPayment(kv, A, { booking: "b1", cents: 4800, method: "card" }, "same-sheet", s.send)));
    expect([x.kind, y.kind]).toEqual(["recorded", "recorded"]);
    expect(s.ledger).toHaveLength(1);
  });

  it("account switching: another account never sees or resends it; the first account gets it back", async () => {
    const { kv } = store(); const s = new Server(); s.lose = 1;
    await recordPayment(kv, A, { booking: "b1", cents: 4800, method: "cash" }, "a-1", s.send);
    expect(await pendingPayments(kv, B)).toEqual([]);
    expect(await pendingPayments(kv, A2)).toEqual([]);                    // same account, other club
    s.me = "acct-B";
    const other = await recordPayment(kv, B, { booking: "b2", cents: 1000, method: "card" }, "b-1", s.send);
    expect(other.kind).toBe("recorded");
    s.me = "acct-A";
    expect(await pendingPayments(kv, A)).toHaveLength(1);
    expect(await checkPending(kv, A, (await pendingFor(kv, A, "b1"))!, s.send)).toMatchObject({ kind: "recorded", replayed: true });
    expect(s.ledger.filter((l) => l.booking === "b1")).toHaveLength(1);
  });

  it("access lost after an attempt: 'forbidden' on the check does NOT prove nothing was recorded → stays pending", async () => {
    const { kv } = store(); const s = new Server(); s.lose = 1;
    await recordPayment(kv, A, { booking: "b1", cents: 4800, method: "cash" }, "d1", s.send);
    s.role = false;
    const o = await checkPending(kv, A, (await pendingFor(kv, A, "b1"))!, s.send);
    expect(o.kind).toBe("uncertain");
    expect(await pendingFor(kv, A, "b1")).not.toBeNull();
  });

  it("'forbidden' on a FIRST send is a final refusal (nothing pending)", async () => {
    const { kv } = store(); const s = new Server(); s.role = false;
    expect(await recordPayment(kv, A, { booking: "b1", cents: 100, method: "card" }, "d1", s.send)).toMatchObject({ kind: "refused", code: "forbidden" });
    expect(await pendingPayments(kv, A)).toEqual([]);
  });

  it("the pending record is written BEFORE the send (a send that never returns still leaves it)", async () => {
    const { kv } = store();
    let seen: unknown = null;
    const hang: Send = async () => { seen = await pendingFor(kv, A, "b1"); throw new Error("Network request failed"); };
    expect((await recordPayment(kv, A, { booking: "b1", cents: 500, method: "card" }, "d1", hang)).kind).toBe("uncertain");
    expect(seen).toMatchObject({ id: "d1", tries: 1 });
  });

  it("stores no personal data: request id, booking id, cents, method, time and attempts only", async () => {
    const { kv, m } = store(); const s = new Server(); s.lose = 1;
    await recordPayment(kv, A, { booking: "b1", cents: 4800, method: "cash" }, "d1", s.send, 1_700_000_000_000);
    expect(JSON.parse([...m.values()][0])).toEqual([{ id: "d1", booking: "b1", cents: 4800, method: "cash", at: 1_700_000_000_000, tries: 1 }]);
  });
});

describe("record_reception_payment's answer (Main's SQL: RETURNS TABLE)", () => {
  it.each([
    [{ data: [{ entry_id: 1090, outstanding_cents: 4700, replayed: false }] }, "recorded"],          // PostgREST: an array of rows
    [{ data: { entry_id: 1090, outstanding_cents: 4700, replayed: false } }, "recorded"],            // the contract sample's object
    [{ data: [{ entry_id: "1090", outstanding_cents: "4700", replayed: true }] }, "recorded"],      // bigint as text
    [{ data: [] }, "uncertain"],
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
