import { isMissingFunction } from "../missingFunction";
import { durableRead, durableWrite, type RawKV } from "./durableStore";
import type { Method } from "./types";

/**
 * Recording a payment at the desk (record_reception_payment, Main's draft 0141), safe against a lost answer.
 *
 * The database records a payment ONCE per request id: the same id with the same booking, amount, method and author
 * answers the first entry again (replayed), anything different under that id is request_conflict. The app's half of
 * that promise is to never lose an id that may have reached the database:
 *
 *  1. A request id is made once, when the payment sheet opens (a draft id, in memory). It becomes a PENDING payment —
 *     written to the phone's secure storage, scoped to account + club, with its booking, amount and method — BEFORE
 *     the first send. Closing the screen, killing the app, a restart or switching account cannot lose it.
 *  2. An answer the app could not read (offline, timeout, a server error that is not a decision) leaves it pending.
 *     The booking is then locked: no other payment can be started for it until the pending one is resolved, and the
 *     pending one can only be resolved by sending it AGAIN WITH THE SAME ID AND THE SAME DETAILS ("Check it"). The
 *     database then answers either "already recorded" (replayed) or records it now — never twice.
 *  3. It stops being pending only on a decision the app can read: recorded, or refused by a rule that the database
 *     checks AFTER looking the id up (more than owed, paid online, no open drawer, bad amount or method), so a refusal
 *     proves nothing was recorded under it. Refusals checked BEFORE the lookup (forbidden, not_found, not signed in)
 *     prove that only for a first send; after an earlier attempt they leave the payment pending.
 *  4. A partial payment is its own request: once one is settled the next one gets a new id.
 *
 * Nothing here adds money up or decides what is owed: the amount offered is the server's outstanding_cents, and every
 * figure shown afterwards is re-read from club_money_day (Main's rule 3).
 *
 * Stored per pending payment: the request id, booking id, amount in cents, method, time and attempt count. No name,
 * phone or other personal data. Records are scoped to one account at one club (deskScope), so another account on the
 * same phone never sees or resends them; they stay until resolved, because the database's idempotency has no expiry.
 *
 * Storage FAILS CLOSED (review 10 Dec): the list lives in durableStore.ts (two slots, checksums, header written last).
 * If it cannot be read with certainty — a storage exception, a damaged or incomplete record, JSON that does not
 * parse, one entry that does not validate — no payment can be started on this phone for this club ("storage"), and
 * the screen says why. If the record cannot be WRITTEN before a send, nothing is sent ("not_sent").
 *
 * Across phones and the website (review 10 Dec, Main's 0141 at 612da2ba): every send carries the balance the screen
 * showed (p_seen_outstanding_cents). If the booking owes anything else when it arrives — another desk, phone or the
 * website took money — the database refuses it (payment_changed_elsewhere) and nothing is written; a replay of a request
 * that already landed is answered before that check. The phone's own lock is still only this phone's.
 */
/** `seen`: what the booking still owed on the screen when the payment was taken (Main 10 Dec, p_seen_outstanding_cents);
 *  `rev`: the booking's ledger revision on that screen (club_money_day.ledger_rev → p_seen_ledger_rev, Main 10 Dec
 *  #397: it catches a different history with the same amount, e.g. a payment and its void). Both travel unchanged with
 *  every send of that request, so a late Check after another desk took money is refused. A record saved before `rev`
 *  existed has none: it is re-sent with null, and the database answers a replay or refuses (seen_required), never
 *  records anew. */
export type PaymentDetails = { booking: string; cents: number; method: Method; seen: number; rev?: number | null };
export type PendingPayment = PaymentDetails & { id: string; at: number; tries: number };

export type PaymentOutcome =
  | { kind: "recorded"; entry_id: string; outstanding_cents: number; replayed: boolean }
  | { kind: "refused"; code: string; text: string }          // decided: nothing was recorded under this id
  | { kind: "uncertain"; text: string; code?: string }       // may or may not be recorded: stays pending
  | { kind: "blocked"; pending: PendingPayment }             // another payment for this booking is still unresolved
  | { kind: "storage"; reason: string }                      // this phone's records can't be read with certainty: nothing sent
  | { kind: "not_sent"; text: string };                      // the record couldn't be written first: nothing sent

export type RawAnswer = { data?: unknown; error?: { message?: string; code?: string } | null; networkLost?: boolean };

const PREFIX = "matchslot.desk.payments.";

const valid = (p: unknown): p is PendingPayment => {
  const x = p as PendingPayment;
  return !!x && typeof x === "object" && typeof x.id === "string" && x.id.length > 0 && typeof x.booking === "string" && x.booking.length > 0 &&
    Number.isInteger(x.cents) && x.cents > 0 && (x.method === "cash" || x.method === "card") && Number.isInteger(x.seen) && x.seen >= 0 &&
    (x.rev === undefined || x.rev === null || (Number.isInteger(x.rev) && x.rev >= 0)) && Number.isFinite(x.at) && Number.isInteger(x.tries) && x.tries >= 0;
};

export type PendingState = { kind: "ok"; list: PendingPayment[] } | { kind: "unreadable"; reason: string };
export class StorageUnreadable extends Error { constructor(public reason: string) { super(reason); } }

/** The list as stored, or "unreadable". Never an empty list in place of one that could not be read. */
async function readState(kv: RawKV, scope: string): Promise<PendingState> {
  const r = await durableRead(kv, PREFIX + scope);
  if (r.kind === "unreadable") return r;
  if (r.value === null) return { kind: "ok", list: [] };
  let v: unknown;
  try { v = JSON.parse(r.value); } catch { return { kind: "unreadable", reason: "the record does not parse" }; }
  if (!Array.isArray(v)) return { kind: "unreadable", reason: "the record has an unexpected shape" };
  if (!v.every(valid)) return { kind: "unreadable", reason: "a pending payment in the record is not valid" };
  if (new Set(v.map((x: PendingPayment) => x.booking)).size !== v.length) return { kind: "unreadable", reason: "two pending payments for one booking" };
  return { kind: "ok", list: v as PendingPayment[] };
}
async function read(kv: RawKV, scope: string): Promise<PendingPayment[]> {
  const st = await readState(kv, scope);
  if (st.kind === "unreadable") throw new StorageUnreadable(st.reason);
  return st.list;
}
async function write(kv: RawKV, scope: string, list: PendingPayment[]) {
  await durableWrite(kv, PREFIX + scope, list.length === 0 ? null : JSON.stringify(list.map(({ id, booking, cents, method, seen, rev, at, tries }) => ({ id, booking, cents, method, seen, rev: rev ?? null, at, tries }))));
}

// one writer at a time per scope: two taps, or a tap and a "check", must not overwrite each other's record
const chains = new Map<string, Promise<unknown>>();
function serial<T>(scope: string, run: () => Promise<T>): Promise<T> {
  const prev = chains.get(scope) ?? Promise.resolve();
  const next = prev.then(run, run);
  chains.set(scope, next.catch(() => undefined));
  return next;
}

/** Every unresolved payment of this account at this club, or "unreadable" (then nothing may be recorded). */
export function pendingPayments(kv: RawKV, scope: string): Promise<PendingState> {
  return readState(kv, scope);
}

/** The unresolved payment for this booking, if any. Throws StorageUnreadable when the records can't be read. */
export async function pendingFor(kv: RawKV, scope: string, booking: string): Promise<PendingPayment | null> {
  return (await read(kv, scope)).find((p) => p.booking === booking) ?? null;
}

/**
 * The explicit way out of "unreadable": clears this account's records at this club. The screen offers it only after
 * the person confirms they checked the club's money list (or asked the owner): any payment that was unconfirmed is
 * then no longer protected on this phone. Never called automatically.
 */
export function clearDamagedRecords(kv: RawKV, scope: string): Promise<void> {
  return serial(scope, () => write(kv, scope, []));
}

const same = (p: PaymentDetails, d: PaymentDetails) => p.booking === d.booking && p.cents === d.cents && p.method === d.method;

/**
 * The pending record this send goes out under, written (with its attempt counted) BEFORE anything is sent:
 *  - an unresolved payment for this booking with the same details → that one, same id (a retry);
 *  - an unresolved payment for this booking with OTHER details → blocked (resolve it first);
 *  - none → a new record under the sheet's draft id.
 */
export function beginPayment(kv: RawKV, scope: string, d: PaymentDetails, draftId: string, now = Date.now()): Promise<{ kind: "go"; p: PendingPayment } | { kind: "blocked"; pending: PendingPayment }> {
  return serial(scope, async () => {
    const list = await read(kv, scope);
    const open = list.find((p) => p.booking === d.booking);
    if (open && !same(open, d)) return { kind: "blocked" as const, pending: open };
    // a retry sends exactly what the first send did, the balance it saw included
    const p: PendingPayment = open ? { ...open, tries: open.tries + 1 } : { ...d, id: draftId, at: now, tries: 1 };
    try {
      await write(kv, scope, [...list.filter((x) => x.id !== p.id), p]);
    } catch (e) {
      // the write failed part-way: what counts is what the phone now READS. If it reads this attempt, it is stored and
      // may be sent (and checked later); if it reads anything else, or nothing, it is not sent.
      const now2 = await readState(kv, scope);
      const stored = now2.kind === "ok" ? now2.list.find((x) => x.id === p.id) : undefined;
      if (!stored || stored.tries !== p.tries) throw e;
    }
    return { kind: "go" as const, p };
  });
}

/** The database decided (recorded, or refused after its id lookup): forget the pending record. */
export function settlePayment(kv: RawKV, scope: string, id: string): Promise<void> {
  return serial(scope, async () => write(kv, scope, (await read(kv, scope)).filter((p) => p.id !== id)));
}

/** Refusals the database returns only AFTER looking the request id up: they prove nothing was recorded under it. */
const AFTER_LOOKUP: Record<string, string> = {
  more_than_owed: "That is more than this booking still owes. Nothing was recorded.",
  // Main 10 Dec: the booking's balance is not what this screen showed (another desk, phone or the website took money,
  // a waiver, a price change). Answered after the id lookup, so a request that DID land is still replayed.
  payment_changed_elsewhere: "This booking's balance changed on another screen or device, so nothing was recorded. Check the new amount before taking money.",
  paid_online: "This booking was paid online. Nothing was recorded at the desk.",
  no_open_session: "Open your cash drawer first (above the list). Nothing was recorded.",
  bad_amount: "Enter an amount above zero. Nothing was recorded.",
  bad_method: "Choose cash or card. Nothing was recorded.",
  request_required: "Nothing was recorded. Try again.",
};
/** Refusals returned BEFORE the lookup: proof of "not recorded" only when no earlier attempt was sent. */
const BEFORE_LOOKUP: Record<string, string> = {
  forbidden: "Your responsibility at this club doesn't allow recording money.",
  not_found: "That booking is no longer there.",
  not_authenticated: "Sign in again.",
  request_conflict: "This request was already used for a different payment.",
  seen_required: "The app did not send the amount it showed.",
};

/** Turns record_reception_payment's answer into what the desk says. Anything not understood is "uncertain". */
export function classifyPayment(r: RawAnswer, tries: number): Exclude<PaymentOutcome, { kind: "blocked" }> {
  const lostText = "We couldn't confirm whether this payment was recorded. Check it before taking another payment for this booking.";
  if (r.networkLost) return { kind: "uncertain", text: lostText };
  if (r.error) {
    if (isMissingFunction(r.error) && tries === 1) return { kind: "refused", code: "unavailable", text: "Recording money is not available on this server yet. Nothing was recorded." };
    const m = r.error.message ?? "";
    const after = Object.keys(AFTER_LOOKUP).find((c) => m.includes(c));
    if (after) return { kind: "refused", code: after, text: AFTER_LOOKUP[after] };
    const before = Object.keys(BEFORE_LOOKUP).find((c) => m.includes(c));
    if (before && tries === 1) return { kind: "refused", code: before, text: `${BEFORE_LOOKUP[before]} Nothing was recorded.` };
    if (before) return { kind: "uncertain", code: before, text: `${BEFORE_LOOKUP[before]} An earlier attempt may have been recorded: ask the club's owner to check this booking's money before anyone records it again.` };
    return { kind: "uncertain", text: lostText };
  }
  // RETURNS TABLE: PostgREST answers an array with exactly one row; the contract sample shows the row as an object
  const incomplete = { kind: "uncertain" as const, text: "The answer was incomplete. Check it before taking another payment for this booking." };
  if (Array.isArray(r.data) && r.data.length !== 1) return incomplete;
  const row = Array.isArray(r.data) ? r.data[0] : r.data;
  if (!row || typeof row !== "object") return incomplete;
  const { entry_id, outstanding_cents, replayed } = row as Record<string, unknown>;
  const entry = typeof entry_id === "number" && Number.isSafeInteger(entry_id) && entry_id > 0 ? String(entry_id)
    : typeof entry_id === "string" && /^[1-9]\d{0,18}$/.test(entry_id) ? entry_id : null;
  const left = typeof outstanding_cents === "number" ? outstanding_cents : typeof outstanding_cents === "string" && /^\d{1,15}$/.test(outstanding_cents) ? Number(outstanding_cents) : NaN;
  if (!entry || !Number.isSafeInteger(left) || left < 0 || typeof replayed !== "boolean") return incomplete;
  return { kind: "recorded", entry_id: entry, outstanding_cents: left, replayed };
}

export type Send = (booking: string, cents: number, method: Method, requestId: string, seenOutstandingCents: number, seenLedgerRev: number | null) => Promise<RawAnswer>;

/**
 * Record (or re-check) one payment. The pending record is written before the send and removed only on a decision.
 * Use the same `draftId` for every tap of one sheet; a resolved payment needs a fresh draft id for the next one.
 */
export async function recordPayment(kv: RawKV, scope: string, d: PaymentDetails, draftId: string, send: Send, now = Date.now(), resend = false): Promise<PaymentOutcome> {
  if (!Number.isInteger(d.cents) || d.cents <= 0) return { kind: "refused", code: "bad_amount", text: AFTER_LOOKUP.bad_amount };
  // never stored or sent without the balance the screen showed (an entry without it would make the record unreadable)
  if (!Number.isInteger(d.seen) || d.seen < 0) return { kind: "refused", code: "seen_required", text: "The amount owed isn't known on this screen. Pull down to refresh. Nothing was recorded." };
  if (!resend && !(Number.isInteger(d.rev) && (d.rev as number) >= 0)) return { kind: "refused", code: "seen_required", text: "The amount owed isn't known on this screen. Pull down to refresh. Nothing was recorded." };
  let b: Awaited<ReturnType<typeof beginPayment>>;
  try { b = await beginPayment(kv, scope, d, draftId, now); } catch (e) {
    if (e instanceof StorageUnreadable) return { kind: "storage", reason: e.reason };
    return { kind: "not_sent", text: "This phone couldn't save the payment before sending it, so nothing was sent. Try again." };
  }
  if (b.kind === "blocked") return b;
  let raw: RawAnswer;
  try { raw = await send(b.p.booking, b.p.cents, b.p.method, b.p.id, b.p.seen, Number.isInteger(b.p.rev) ? (b.p.rev as number) : null); } catch (e) { raw = { networkLost: true, error: { message: String((e as Error)?.message ?? e) } }; }
  const out = classifyPayment(raw, b.p.tries);
  // a settle that fails leaves the record pending: the next check replays it (safe), so the decision still stands
  if (out.kind !== "uncertain") await settlePayment(kv, scope, b.p.id).catch(() => undefined);
  return out;
}

/** Re-send an unresolved payment exactly as it was (same id, same details): the only way to resolve it. */
export function checkPending(kv: RawKV, scope: string, p: PendingPayment, send: Send): Promise<PaymentOutcome> {
  return recordPayment(kv, scope, { booking: p.booking, cents: p.cents, method: p.method, seen: p.seen, rev: p.rev ?? null }, p.id, send, Date.now(), true);
}

/** "$12.50" / "12.5" / "12" → cents; anything else → null. Parsing only: the amount offered is the server's. */
export function parseCents(text: string): number | null {
  const t = text.trim().replace(/^\$/, "");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(t)) return null;
  const [w, f = ""] = t.split(".");
  const c = Number(w) * 100 + Number((f + "00").slice(0, 2));
  return c > 0 ? c : null;
}
