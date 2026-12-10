import { isMissingFunction } from "../missingFunction";
import type { KV } from "./walkIn";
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
 */
export type PaymentDetails = { booking: string; cents: number; method: Method };
export type PendingPayment = PaymentDetails & { id: string; at: number; tries: number };

export type PaymentOutcome =
  | { kind: "recorded"; entry_id: string; outstanding_cents: number; replayed: boolean }
  | { kind: "refused"; code: string; text: string }          // decided: nothing was recorded under this id
  | { kind: "uncertain"; text: string; code?: string }       // may or may not be recorded: stays pending
  | { kind: "blocked"; pending: PendingPayment };            // another payment for this booking is still unresolved

export type RawAnswer = { data?: unknown; error?: { message?: string; code?: string } | null; networkLost?: boolean };

const PREFIX = "matchslot.desk.payments.";

const valid = (p: unknown): p is PendingPayment => {
  const x = p as PendingPayment;
  return !!x && typeof x.id === "string" && typeof x.booking === "string" && Number.isInteger(x.cents) && x.cents > 0 &&
    (x.method === "cash" || x.method === "card") && typeof x.at === "number" && Number.isInteger(x.tries);
};

async function read(kv: KV, scope: string): Promise<PendingPayment[]> {
  try {
    const v = JSON.parse((await kv.get(PREFIX + scope)) ?? "[]");
    return Array.isArray(v) ? v.filter(valid) : [];
  } catch { return []; }
}
async function write(kv: KV, scope: string, list: PendingPayment[]) {
  if (list.length === 0) await kv.del(PREFIX + scope);
  else await kv.set(PREFIX + scope, JSON.stringify(list.map(({ id, booking, cents, method, at, tries }) => ({ id, booking, cents, method, at, tries }))));
}

// one writer at a time per scope: two taps, or a tap and a "check", must not overwrite each other's record
const chains = new Map<string, Promise<unknown>>();
function serial<T>(scope: string, run: () => Promise<T>): Promise<T> {
  const prev = chains.get(scope) ?? Promise.resolve();
  const next = prev.then(run, run);
  chains.set(scope, next.catch(() => undefined));
  return next;
}

/** Every unresolved payment of this account at this club. */
export function pendingPayments(kv: KV, scope: string): Promise<PendingPayment[]> {
  return read(kv, scope);
}

/** The unresolved payment for this booking, if any. */
export async function pendingFor(kv: KV, scope: string, booking: string): Promise<PendingPayment | null> {
  return (await read(kv, scope)).find((p) => p.booking === booking) ?? null;
}

const same = (p: PaymentDetails, d: PaymentDetails) => p.booking === d.booking && p.cents === d.cents && p.method === d.method;

/**
 * The pending record this send goes out under, written (with its attempt counted) BEFORE anything is sent:
 *  - an unresolved payment for this booking with the same details → that one, same id (a retry);
 *  - an unresolved payment for this booking with OTHER details → blocked (resolve it first);
 *  - none → a new record under the sheet's draft id.
 */
export function beginPayment(kv: KV, scope: string, d: PaymentDetails, draftId: string, now = Date.now()): Promise<{ kind: "go"; p: PendingPayment } | { kind: "blocked"; pending: PendingPayment }> {
  return serial(scope, async () => {
    const list = await read(kv, scope);
    const open = list.find((p) => p.booking === d.booking);
    if (open && !same(open, d)) return { kind: "blocked" as const, pending: open };
    const p: PendingPayment = open ? { ...open, tries: open.tries + 1 } : { ...d, id: draftId, at: now, tries: 1 };
    await write(kv, scope, [...list.filter((x) => x.id !== p.id), p]);
    return { kind: "go" as const, p };
  });
}

/** The database decided (recorded, or refused after its id lookup): forget the pending record. */
export function settlePayment(kv: KV, scope: string, id: string): Promise<void> {
  return serial(scope, async () => write(kv, scope, (await read(kv, scope)).filter((p) => p.id !== id)));
}

/** Refusals the database returns only AFTER looking the request id up: they prove nothing was recorded under it. */
const AFTER_LOOKUP: Record<string, string> = {
  more_than_owed: "That is more than this booking still owes. Nothing was recorded.",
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
  // RETURNS TABLE: PostgREST answers an array with one row; accept a single object too (the contract samples)
  const row = (Array.isArray(r.data) ? r.data[0] : r.data) as { entry_id?: unknown; outstanding_cents?: unknown; replayed?: unknown } | undefined;
  const entry = row && (typeof row.entry_id === "number" || typeof row.entry_id === "string") ? String(row.entry_id) : null;
  const left = row ? Number(row.outstanding_cents) : NaN;
  if (!entry || !Number.isFinite(left) || typeof row?.replayed !== "boolean") return { kind: "uncertain", text: "The answer was incomplete. Check it before taking another payment for this booking." };
  return { kind: "recorded", entry_id: entry, outstanding_cents: left, replayed: row.replayed };
}

export type Send = (booking: string, cents: number, method: Method, requestId: string) => Promise<RawAnswer>;

/**
 * Record (or re-check) one payment. The pending record is written before the send and removed only on a decision.
 * Use the same `draftId` for every tap of one sheet; a resolved payment needs a fresh draft id for the next one.
 */
export async function recordPayment(kv: KV, scope: string, d: PaymentDetails, draftId: string, send: Send, now = Date.now()): Promise<PaymentOutcome> {
  if (!Number.isInteger(d.cents) || d.cents <= 0) return { kind: "refused", code: "bad_amount", text: AFTER_LOOKUP.bad_amount };
  const b = await beginPayment(kv, scope, d, draftId, now);
  if (b.kind === "blocked") return b;
  let raw: RawAnswer;
  try { raw = await send(b.p.booking, b.p.cents, b.p.method, b.p.id); } catch (e) { raw = { networkLost: true, error: { message: String((e as Error)?.message ?? e) } }; }
  const out = classifyPayment(raw, b.p.tries);
  if (out.kind !== "uncertain") await settlePayment(kv, scope, b.p.id);
  return out;
}

/** Re-send an unresolved payment exactly as it was (same id, same details): the only way to resolve it. */
export function checkPending(kv: KV, scope: string, p: PendingPayment, send: Send): Promise<PaymentOutcome> {
  return recordPayment(kv, scope, { booking: p.booking, cents: p.cents, method: p.method }, p.id, send);
}

/** "$12.50" / "12.5" / "12" → cents; anything else → null. Parsing only: the amount offered is the server's. */
export function parseCents(text: string): number | null {
  const t = text.trim().replace(/^\$/, "");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(t)) return null;
  const [w, f = ""] = t.split(".");
  const c = Number(w) * 100 + Number((f + "00").slice(0, 2));
  return c > 0 ? c : null;
}
