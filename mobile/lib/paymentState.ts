import { supabase } from "./supabase";

/**
 * P0 payment uncertainty (7 Dec, ChatGPT's review of #351). Whether this player may start anything new that takes money
 * in the app is the SERVER's answer (my_payment_state, proposal 0132 for Main), never a client lookup:
 *   clear      — nothing of theirs is being processed or awaits the provider's answer;
 *   active     — an attempt is starting or open: it may still take money;
 *   unresolved — CourtBook's own timeout ended an attempt before the provider answered; until the provider gives a
 *                final answer, a payment for that booking may still appear. A local timeout alone is not resolution.
 * The database refuses a new hold or payment in both cases too ('other_payment_unresolved', under a per-player lock), so
 * two taps at once cannot both pass. Here: anything that is not exactly a well-formed answer — an error, the function
 * missing (a server without it), a malformed or unknown state — is "unknown", and nothing new is started (fail closed).
 */
export type PaymentState =
  | { kind: "clear" }
  /**
   * The server has no my_payment_state (Main's final backend, #355): the server's own rules decide, as Main established
   * them on the real functions (#338 S25–S29): the same payment cannot be paid again once its hold ended; a NEW
   * reservation is allowed (an unrelated one is never blocked); a late success is recorded once and owed back. The app
   * then adds no rule of its own here (a commercial decision that is Main's and Paul's, not the app's); it still never
   * offers a second attempt on a payment whose earlier attempt is unknown (feePayment.ts payView).
   */
  | { kind: "server_rules" }
  | { kind: "blocked"; state: "active" | "unresolved"; paymentId: string | null; bookingId: string | null; holdEnded: boolean }
  | { kind: "unknown" };

type Rpc = (exceptPaymentId: string | null) => PromiseLike<{ data: unknown; error: unknown }>;
const defaultRpc: Rpc = (except) => supabase.rpc("my_payment_state", { p_except_payment: except });
const id = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null);

export function readPaymentState(data: unknown): PaymentState {
  if (!data || typeof data !== "object" || Array.isArray(data)) return { kind: "unknown" };
  const d = data as Record<string, unknown>;
  if (d.v !== 1) return { kind: "unknown" };
  if (d.state === "clear") return { kind: "clear" };
  if (d.state !== "active" && d.state !== "unresolved") return { kind: "unknown" };
  if (typeof d.hold_ended !== "boolean") return { kind: "unknown" };
  return { kind: "blocked", state: d.state, paymentId: id(d.payment_id), bookingId: id(d.booking_id), holdEnded: d.hold_ended };
}

/**
 * For a screen about to start something that takes money: anything but the server's "clear" stops it.
 * `exceptPaymentId`: the payment the player is about to pay (its own attempt is not "another" payment; the server
 * leaves it out). `who` is the account the screen acts for: the call is that session's (the caller checks it is current).
 */
export async function paymentBlock(_who: string, exceptPaymentId: string | null = null, rpc: Rpc = defaultRpc): Promise<PaymentState> {
  try {
    const { data, error } = await rpc(exceptPaymentId);
    if (error && (error as { code?: unknown }).code === "PGRST202") return { kind: "server_rules" };
    return error ? { kind: "unknown" } : readPaymentState(data);
  } catch { return { kind: "unknown" }; }
}

/**
 * The words: an expired booking hold is not a resolved payment, and no refund is promised as automatic (refunds of
 * money owed back are made by MatchSlot through the provider; the app shows them on the booking when done).
 */
export function blockedText(state: "active" | "unresolved", holdEnded = true): { title: string; body: string } {
  if (state === "unresolved" && !holdEnded) {
    return { title: "We're still confirming your earlier payment attempt",
      body: "The payment provider hasn't told us yet whether your earlier attempt went through. Until it does, no new payment can start. Check again in a moment." };
  }
  return state === "active"
    ? { title: "A payment is still in progress",
        body: "Your payment for another booking is still being processed. Finish or check it before starting another payment, to avoid paying twice." }
    : { title: "We're still confirming an earlier payment",
        body: "Your hold ended before the payment provider told us whether you paid. Until it does, no other payment can start. If money was taken, it is recorded as owed to you and MatchSlot refunds it; you'll see it on that booking." };
}
export const UNRESOLVED_UNKNOWN = "We couldn't check your earlier payments just now, so nothing new was started. Try again in a moment.";
