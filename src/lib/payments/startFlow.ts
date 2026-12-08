import "server-only";
import { noFeeTaken } from "@/lib/checkoutTerms";
import { report } from "@/lib/report";
import { PaymentStartRefused, type PaymentProvider } from "./provider";
import { paymentCode, recordEvidence, verifyAndRecord } from "./attempts";
import { chargeCoverage } from "./coverage";
import { isUuid, providerCallbackUrl } from "./urls";
import { isAllowedPaymentPage } from "../paymentPage";
import { pageHostsForProvider } from "./pageHosts";

/**
 * The one server-side payment engine for the CourtBook booking fee (M12.1 rules, 0105), shared by the website
 * (/api/pay/start, signed in by cookie) and the app (/api/native/pay/*, signed in by bearer token — M12.4). Each route
 * only establishes WHO the player is and builds a database client that acts as that player; everything else is here.
 *
 * - start_payment_attempt runs as the player: the database checks the payment is theirs, still payable, the hold
 *   live, at most three attempts, never two unresolved at once, and the same request key gives the same attempt.
 * - A tap while another attempt is unresolved asks the provider about that attempt first (never a second charge).
 * - A provider timeout is not a refusal: the attempt stays unresolved and is settled by asking the provider later.
 * - Only fixed codes go back to the caller; nothing of the database's or the provider's text, and no identifiers in
 *   reports.
 *
 * Answers: { redirect } | { attempt, outcome } (finished) | { attempt, state } | { error, final }. `final: false`
 * means the outcome is not known yet: the caller keeps its request key and retries with it.
 */
export type FlowResult = { status: number; body: Record<string, unknown> };

type Answer = { data: unknown; error: { message: string; code?: string } | null };
/** A database client acting as the signed-in player (row-level security and auth.uid() apply). */
export type PlayerDb = {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Answer>;
  from(table: string): any; // eslint-disable-line @typescript-eslint/no-explicit-any -- supabase-js query builder
};
/** The service-role client (server only). */
export type AdminDb = PlayerDb;

export type FlowDeps = {
  player: PlayerDb;
  admin: AdminDb;
  provider: PaymentProvider;
  /** PAYMENT_SITE_URL's origin, or null when not configured. */
  origin: string | null;
  /** Where the provider sends the player back: the website's return page, or the app's (never a token in it). */
  returnUrl: (origin: string, attemptId: string) => string;
  sleep?: (ms: number) => Promise<void>;
};

const ok = (body: Record<string, unknown>, status = 200): FlowResult => ({ status, body });
/** No attempt is unresolved after these: the caller may forget its key. */
export const FINAL = new Set(["bad_request", "not_authenticated", "not_found", "token_required", "wrong_payment_mode", "not_payable",
  "hold_expired", "attempts_exhausted", "payments_not_configured", "gateway_error", "account_closed",   // account_closed: 0108 (#64)
  // 0132: refused before any attempt was made for this request (the unresolved one is another attempt, asked about by the
  // sweep and the status page); this key may be forgotten
  "other_payment_unresolved"]);
export const fail = (error: string, status: number, extra: Record<string, unknown> = {}): FlowResult => ({ status, body: { error, final: FINAL.has(error), ...extra } });

const STATUS: Record<string, number> = {
  not_authenticated: 401, not_found: 404, token_required: 400, wrong_payment_mode: 409, not_payable: 409,
  hold_expired: 409, attempts_exhausted: 409, payments_not_configured: 503, attempt_in_progress: 409,
  account_closed: 403,   // 0108 (#64): a closing or closed account starts no new payment
  other_payment_unresolved: 409,   // 0132
};

type AttemptRow = { attempt_id: string; attempt_no: number; provider: string; amount_usd: number | string; currency: string; status: string; session_url: string | null; already: boolean };
type Unresolved = { id: string; status: string; session_url: string | null; outcome: string | null; created_at?: string | null; end_reason?: string | null };
const UNRESOLVED = ["starting", "open"];
const PROVIDER_FINAL_ENDS = ["provider_failed", "provider_expired", "abandoned"];
/** 0132: an attempt is unresolved while the provider has not given its final answer — starting, open, or closed by
 *  CourtBook's own timeout (expired / unknown_timeout; the database turns that into provider_failed / provider_expired
 *  when the provider answers). Read from end_reason, which every stage since 0109 has, so this works before 0132 too. */
export const isUnresolved = (a: { status: string; end_reason?: string | null }) =>
  UNRESOLVED.includes(a.status)
  // 10 Dec (review #357 C): fail closed. The database requires an end reason on every failed or expired row, so a
  // missing one means the reason was not read: never taken as final. Same rule as the website's PayPanel.
  || ((a.status === "expired" || a.status === "failed") && !PROVIDER_FINAL_ENDS.includes(a.end_reason ?? ""));

async function readAttempt(admin: AdminDb, id: string): Promise<Unresolved | null> {
  const { data } = await admin.from("payment_attempts").select("id, status, session_url, outcome, created_at, end_reason").eq("id", id).single();
  return (data as Unresolved | null) ?? null;
}

/** Ask the provider about an unresolved attempt and record its answer; then what the attempt is now. */
async function settle(admin: AdminDb, provider: PaymentProvider, attemptId: string, createdAt?: string | null): Promise<Unresolved | null> {
  // createdAt lets a provider's "never heard of it" end the attempt after UNKNOWN_GRACE_MINUTES (M12.2)
  const r = await verifyAndRecord(admin, provider, attemptId, { createdAt: createdAt ?? (await readAttempt(admin, attemptId))?.created_at });
  if (!r.ok) await report(r.code === "provider_unavailable" ? "paymentProvider" : "paymentRecord", "payment", { code: r.code });
  return readAttempt(admin, attemptId);
}

/** What to tell the caller about an attempt that already exists.
 *  10 Dec (review #357 C): an attempt CourtBook closed by its OWN timeout (status 'expired', end_reason
 *  'unknown_timeout') is unresolved: the provider has not answered and may still take the money. It is answered like a
 *  starting attempt (payment_in_progress, not final: the client keeps its request key and asks again), never as the
 *  state 'expired', which website and app both read as "this tap is over". Only a provider-final end is answered as a
 *  state. `end_reason` must be read with the row for this (readAttempt does). */
export function answerFor(a: Unresolved, pageHosts: readonly string[]): FlowResult {
  // 8 Dec (independent review): a page stored earlier is checked again against the provider's CURRENT reviewed hosts
  // before it is handed out (the list may have been narrowed since, or the row written under another configuration).
  // A refused page answers like a refused new page: the outcome is unknown (payment_uncertain, not final); the attempt
  // stays as it is, never abandoned, and is settled by asking the provider.
  if (a.status === "open" && a.session_url) {
    if (isAllowedPaymentPage(a.session_url, pageHosts)) return ok({ redirect: a.session_url });
    return fail("payment_uncertain", 502);
  }
  if (isUnresolved(a)) return fail("payment_in_progress", 409);   // starting, open with no usable page, or CourtBook's own timeout
  if (a.status === "succeeded") return ok({ attempt: a.id, outcome: a.outcome });
  return ok({ attempt: a.id, state: a.status });                  // failed / expired by the provider: this tap is over
}

export async function startFeePayment(d: FlowDeps, input: { paymentId: unknown; requestKey: unknown }): Promise<FlowResult> {
  const { paymentId, requestKey } = input;
  if (!isUuid(paymentId) || !isUuid(requestKey)) return fail("bad_request", 400);
  const { player, admin, provider } = d;
  const hosts = pageHostsForProvider(provider);   // A2 + 8 Dec review: also for pages stored earlier (answerFor)
  const sleep = d.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));

  let a: AttemptRow | undefined;
  for (let round = 0; round < 2 && !a; round++) {
    const { data, error } = await player.rpc("start_payment_attempt", { p_payment: paymentId, p_request: requestKey });
    if (!error) { a = (Array.isArray(data) ? data[0] : data) as AttemptRow | undefined; break; }
    if (error.message === "other_payment_unresolved") {
      // 0132: either an earlier try of THIS payment that CourtBook timed out before the provider answered (ask the
      // provider once: its answer may resolve it, or show it was paid), or another payment of this player (refused as
      // is). Ownership was checked by the database before this refusal.
      const { data: mine } = await admin.from("payment_attempts").select("id, status, session_url, outcome, provider, created_at, end_reason")
        .eq("payment_id", paymentId).eq("status", "expired").eq("end_reason", "unknown_timeout")
        .order("attempt_no", { ascending: false }).limit(1).maybeSingle();
      if (round === 0 && mine && mine.provider === provider.name) {
        const now = await settle(admin, provider, mine.id, mine.created_at);
        if (now?.status === "succeeded") return answerFor(now, hosts);    // it had been paid after all
        continue;                                                          // resolved or not: one more round decides
      }
      return fail("other_payment_unresolved", STATUS.other_payment_unresolved);
    }
    if (error.message !== "attempt_in_progress") {
      const code = paymentCode(error, "payment_start_failed");
      if (code === "payment_start_failed") await report("paymentStart", "payment", { code: error.code });
      return fail(code, STATUS[code] ?? 500);
    }
    // Another attempt of this payment is unresolved. The database has already checked the payment is this player's.
    // Ask the provider about it: if it has ended, this tap may start the next attempt (one more round).
    const { data: open } = await admin.from("payment_attempts").select("id, status, session_url, outcome, provider, created_at, end_reason")
      .eq("payment_id", paymentId).in("status", UNRESOLVED).order("attempt_no", { ascending: false }).limit(1).maybeSingle();
    if (!open) continue;                                                  // it ended meanwhile
    const now = open.provider === provider.name ? await settle(admin, provider, open.id, open.created_at) : (open as Unresolved);
    if (now && isUnresolved(now)) return answerFor(now, hosts);          // still unresolved: its page (re-checked), or "in progress"
    if (now?.status === "succeeded") return answerFor(now, hosts);       // it had been paid
    // failed or expired: loop once more and start the next attempt
  }
  if (!a) return fail("payment_in_progress", 409);

  // The same tap again: never call the provider a second time for one attempt.
  if (a.already) {
    let row: Unresolved | null = { id: a.attempt_id, status: a.status, session_url: a.session_url, outcome: null, end_reason: null };
    for (let i = 0; i < 6 && row?.status === "starting"; i++) {       // the first request may still be talking to the provider
      await sleep(500);
      row = await readAttempt(admin, a.attempt_id);
    }
    if (row?.status === "starting") row = await settle(admin, provider, a.attempt_id);   // its start timed out: ask the provider
    else if (row && row.status !== "open") row = await readAttempt(admin, a.attempt_id);
    return row ? answerFor(row, hosts) : fail("payment_in_progress", 409);
  }

  const attempt = a;
  const abandon = async (why: string) => { await admin.rpc("abandon_payment_attempt", { p_attempt: attempt.attempt_id, p_note: why }); };
  if (attempt.provider !== provider.name) { await abandon("provider not configured on this deployment"); return fail("payments_not_configured", 503); }
  // review 25 Nov (#40): real money needs charge-level reconciliation or an approved alternative; without it no payment
  // starts, on the website or in the app (getProvider's gate refuses too — this says why, as a configuration code)
  if (chargeCoverage(provider) === "missing") { await abandon("no charge-level reconciliation for this provider"); return fail("payments_not_configured", 503); }

  if (!d.origin && provider.name !== "simulated") { await abandon("PAYMENT_SITE_URL not configured"); return fail("payments_not_configured", 503); }
  const base = d.origin ?? "http://localhost";   // simulated: the URLs are never used

  let started;
  try {
    started = await provider.startAttempt({
      attemptId: attempt.attempt_id, amountUsd: Number(attempt.amount_usd), currency: "USD", description: "MatchSlot booking fee",
      returnUrl: d.returnUrl(base, attempt.attempt_id), callbackUrl: providerCallbackUrl(base, provider.name),
    });
  } catch (e) {
    if (e instanceof PaymentStartRefused) {
      await abandon("provider refused to start");
      return fail("gateway_error", 502, { attemptsLeft: 3 - attempt.attempt_no });
    }
    // Unknown outcome (timeout, dropped connection, server error): the provider may have created the payment. The
    // attempt stays 'starting' — the sweeper, the callback, the return page and the next tap all ask the provider.
    await report("paymentProvider", "payment", { code: "start_unknown" });
    return fail("payment_uncertain", 502);
  }

  if (started.kind === "immediate") {
    if (provider.name !== "simulated") {
      // a real provider claiming instant money: not trusted, not dropped — left for attemptStatus to settle
      await report("paymentProvider", "payment", { code: "unexpected_immediate" });
      return fail("payment_uncertain", 502);
    }
    const r = await recordEvidence(admin, attempt.attempt_id, started.evidence);
    if (!r.ok) { await report("paymentRecord", "payment", { code: r.code }); return fail("payment_record_failed", 500); }
    return ok({ attempt: attempt.attempt_id, outcome: r.outcome });
  }

  // 9 Dec (WS1): the provider HAS created a page here, so it may still take money: never closed by CourtBook. The
  // guard already turns such an answer into an unknown outcome before this point; this is the same rule if it did not.
  // A2 (8 Dec): the same exact-host rule as the app (src/lib/paymentPage.ts), with the provider's reviewed hosts.
  if (!isAllowedPaymentPage(started.url, hosts)) { await report("paymentProvider", "payment", { code: "unsafe_page_url" }); return fail("payment_uncertain", 502); }
  const { error: openError } = await admin.rpc("open_payment_attempt", { p_attempt: attempt.attempt_id, p_session_url: started.url, p_provider_session: started.session });
  if (openError) {
    // the page exists at the provider but is not stored: the attempt stays 'starting' and is settled by asking
    await report("paymentStart", "payment", { code: openError.code });
    return fail("payment_uncertain", 502);
  }
  return ok({ redirect: started.url });
}

/**
 * Where a fee payment stands, after asking the provider about an unresolved attempt (M12.4 "Check payment"). The
 * player's own client reads the rows (row-level security: someone else's payment is simply not found); only the
 * provider question and the money record use the service role, and only after ownership is established. Ownership
 * is the payment's profile_id, not row-level security alone (staff and admins can read other people's payments).
 *
 * state:
 *   confirmed        the booking is confirmed (the fee was paid)
 *   awaiting_payment the hold is live and no attempt is unresolved: the player may pay (if tries are left)
 *   payment_open     an attempt's payment page is open at the provider
 *   checking         an attempt's outcome is not known yet (its start timed out, or the provider cannot say yet)
 *   hold_expired     the hold ended and no money arrived
 *   refund_due       money arrived but no booking came of it: it is owed back
 *   cancelled        the booking was cancelled
 * A state that is not one of these is not answered as anything paid.
 *
 * If any of the reads fails (the payment, its attempts, the refunds owed), the answer is 503
 * `payment_status_unavailable` (not final): no state, no counts — never "nothing tried" or "nothing owed".
 */
/** Why an attempt ended, when the provider itself said nothing was taken (or it was never sent): 0109. */

export async function feePaymentStatus(d: Pick<FlowDeps, "player" | "admin" | "provider"> & { userId: string }, input: { paymentId: unknown }): Promise<FlowResult> {
  const { paymentId } = input;
  if (!isUuid(paymentId)) return fail("bad_request", 400);
  if (!isUuid(d.userId)) return fail("not_authenticated", 401);
  const { player, admin, provider } = d;
  type AttemptRead = { id: string; status: string; outcome: string | null; attempt_no: number; provider: string; created_at: string; end_reason: string | null };
  type Mine = { id: string; kind: string; status: string; booking_id: string; bookings: { status: string; hold_expires_at: string | null }; payment_attempts: AttemptRead[] | null };
  // 9 Dec (Aux W3): the payment, its booking and its attempts in ONE read, so ONE statement and one snapshot. Two reads
  // could see the booking still pending and then the attempt already succeeded (a payment confirmed in between), and
  // answer "awaiting_payment" for a booking just paid.
  const readMine = async () => {
    const { data, error } = await player.from("payments")
      .select("id, kind, status, booking_id, bookings!inner(status, hold_expires_at), payment_attempts(id, status, outcome, attempt_no, provider, created_at, end_reason)")
      .eq("id", paymentId).eq("profile_id", d.userId).maybeSingle();   // the player's own: club staff may read a club's payments, not ask about them here
    return { data: data as Mine | null, error };
  };
  // Fail closed (review of PR #37): a read that fails is never taken as "no attempts" or "no refund owed". The answer
  // is then a temporary error that says nothing about success, failure or refunds; the app keeps its key and asks again.
  const unavailable = async (what: string, code?: string) => {
    await report("paymentLookup", "payment", { code: code ?? what });
    return fail("payment_status_unavailable", 503);
  };
  // Ownership first, with the PLAYER's own read (row-level security, and profile_id = the token's user).
  const mine = await readMine();
  if (mine.error) return unavailable("payment", mine.error.code);
  if (!mine.data) return fail("not_found", 404);                              // not this player's (or does not exist)
  if (mine.data.kind !== "fee_only") return fail("wrong_payment_mode", 409);

  const attemptsOf = (rows: AttemptRead[] | null | undefined): { rows: AttemptRead[] } | { error: string } =>
    Array.isArray(rows) ? { rows: [...rows].sort((x, y) => y.attempt_no - x.attempt_no) } : { error: "attempts" };
  const first = attemptsOf(mine.data.payment_attempts);
  if ("error" in first) return unavailable("attempts", first.error);
  // 0132: also an attempt CourtBook timed out before the provider answered: asking may resolve it now
  const open = first.rows.find(isUnresolved);
  if (open && open.provider === provider.name) await settle(admin, provider, open.id, open.created_at);

  // 8 Dec (independent review): the answer comes from ONE statement that reads the payment, its booking, its attempts
  // AND its refund obligations together, so one snapshot: before, fee_charges was a separate later read. Charges are
  // service-role only, so this read uses the service key, after ownership was established above, and repeats the
  // ownership filter (profile_id) itself. Nothing but these rows is read.
  type Snap = Omit<Mine, "kind"> & { kind: string; fee_charges: { disposition: string }[] | null };
  const snapRes = await admin.from("payments")
    .select("id, kind, status, booking_id, bookings!inner(status, hold_expires_at), payment_attempts(id, status, outcome, attempt_no, provider, created_at, end_reason), fee_charges(disposition)")
    .eq("id", paymentId).eq("profile_id", d.userId).maybeSingle();
  if (snapRes.error) return unavailable("payment", snapRes.error.code);
  const snap = snapRes.data as Snap | null;
  if (!snap) return unavailable("payment", "snapshot_missing");               // it was there a moment ago: never "not found" now
  const read = attemptsOf(snap.payment_attempts);
  if ("error" in read) return unavailable("attempts", read.error);
  if (!Array.isArray(snap.fee_charges)) return unavailable("charges");
  const attempts = read.rows;
  const p = snap;
  const b = p.bookings;
  const latest = attempts[0] ?? null;
  const unresolved = attempts.find(isUnresolved) ?? null;   // 0132: a timed-out attempt is not resolved
  // refund obligations on this payment, from the same snapshot (counted here for the owner, nothing else returned)
  const refundsDue = snap.fee_charges.filter((c) => c.disposition === "refund_due").length;
  const holdLive = b.status === "pending" && !!b.hold_expires_at && Date.parse(b.hold_expires_at) > Date.now();

  const state =
    b.status === "confirmed" ? "confirmed"
    : b.status === "pending" && unresolved?.status === "open" ? "payment_open"
    : unresolved ? "checking"                       // outcome unknown — also after the hold ended: money may still arrive (then owed back)
    // never offer Pay for a booking whose payment already confirmed it (one snapshot makes this impossible; kept as a guard)
    : b.status === "pending" && latest?.status === "succeeded" && latest.outcome === "confirmed" ? "checking"
    : b.status === "pending" && holdLive ? "awaiting_payment"
    : refundsDue > 0 || p.status === "refund_due" ? "refund_due"
    : b.status === "cancelled" ? "cancelled"
    : "hold_expired";
  return ok({
    state,
    bookingStatus: b.status,
    paymentStatus: p.status,
    holdExpiresAt: b.hold_expires_at,
    attempt: latest ? { status: latest.status, outcome: latest.outcome, attemptNo: latest.attempt_no } : null,
    attemptsLeft: Math.max(0, 3 - attempts.length),
    refundsDue,
    // 0109 (M1): "no fee was taken" may be said only when every attempt is known to have taken nothing: refused or
    // expired by the provider itself, or never sent to it. CourtBook's own timeout (unknown_timeout) is not that.
    noFeeTaken: noFeeTaken(attempts, refundsDue),   // one definition: src/lib/checkoutTerms.ts
  });
}
