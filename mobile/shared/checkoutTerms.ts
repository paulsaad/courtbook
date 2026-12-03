/**
 * What a player is told about money for a fee-online booking (Model 2: the court is paid at the club, only the
 * booking fee online), before paying and afterwards. Shared with the app (copied to mobile/shared/checkoutTerms.ts;
 * npm run check:shared keeps them equal), so the website and the app never word it differently.
 *
 * Fee policy (Paul, 3 Dec; subject to legal and provider confirmation): the booking fee is kept when the player
 * cancels; it is refunded when the club cancels, when the booking can't be confirmed, when MatchSlot fails to provide
 * the booking, and any extra or duplicate charge is refunded. The court's own price is settled with the club only.
 */

const usd = (n: number) => `$${n.toFixed(2)}`;

export type CheckoutTerms = {
  /** label, amount — in this order: the court at the club, the fee now */
  lines: { label: string; amount: string }[];
  total: { label: string; amount: string };
  /** said before the player pays, every time */
  conditions: string[];
};

export function feeOnlyCheckout(o: { price: number; fee: number; cutoffHours: number; clubName: string }): CheckoutTerms {
  return {
    lines: [
      { label: `Court — pay ${o.clubName} at the club`, amount: usd(o.price) },
      { label: "Booking fee — pay online now", amount: usd(o.fee) },
    ],
    total: { label: "Total for this booking", amount: usd(o.price + o.fee) },
    conditions: [
      `Only the ${usd(o.fee)} booking fee is paid online now. The court price is paid to ${o.clubName} when you arrive; it is never charged online.`,
      `If you cancel, the booking fee is not refunded. You can cancel in the app until ${o.cutoffHours} hours before the start; after that, please tell the club.`,
      "The booking fee is refunded if the club cancels, if your booking can't be confirmed, or if we fail to provide your booking because of a problem on our side. If you are charged more than once, the extra is refunded.",
    ],
  };
}

/** An amount in its own currency. USD as "$1.00"; any other currency named, never converted: "LBP 90,000". */
export function formatMoney(amount: number, currency: string): string {
  if (currency === "USD") return usd(amount);
  const whole = Number.isInteger(amount);
  return `${currency} ${amount.toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/**
 * 0109 (M1, reviewed): "no fee was taken" may be said only when EVERY attempt is known to have taken nothing — refused
 * or expired by the provider itself, or never sent to it — and nothing is owed back. CourtBook's own timeout
 * (unknown_timeout) is not that. The one definition, used by the server's status (startFlow.ts), the website and the app.
 */
export const NO_CHARGE_REASONS = ["provider_failed", "provider_expired", "abandoned"];
export function noFeeTaken(attempts: { status: string; end_reason?: string | null }[], refundsDue: number): boolean {
  return refundsDue === 0 && attempts.every((x) => (x.status === "failed" || x.status === "expired") && NO_CHARGE_REASONS.includes(x.end_reason ?? ""));
}
export const NOT_CONFIRMED_NOTE = "If you were charged, the fee will be refunded.";

/** The booking fee's line, from the payment record only (the authoritative-evidence rule, #147/#179): never "paid"
 *  unless the record says so, and never "not charged" unless noFeeTaken (above) says so. A refund is "due" until it is
 *  completed with a provider reference, then "refunded". */
export function bookingFeeLine(paymentStatus: string | null | undefined, fee: number, feeNotTaken = false): { label: string; amount: string; note?: string } {
  const amount = usd(fee);
  switch (paymentStatus) {
    case "paid": return { label: "Booking fee — paid online", amount };
    case "refund_due": return { label: "Booking fee — refund due", amount };
    case "refunded": return { label: "Booking fee — refunded", amount };
    case "pending": return { label: "Booking fee — not confirmed yet", amount };
    case "failed": case "expired":
      // verified non-payment, or an uncertain outcome: never the first without the evidence (review of bfdb39d)
      return feeNotTaken ? { label: "Booking fee — not charged", amount } : { label: "Booking fee — not confirmed", amount, note: NOT_CONFIRMED_NOTE };
    default: return { label: "Booking fee — status unknown", amount };
  }
}

/** One row per currency, as my_booking_money (0114) answers: amounts in different currencies are never added. */
export type MoneyRow = { currency: string; kept: number; owedBack: number; refunded: number };

/**
 * Money owed back and money refunded on this booking, whatever the booking's status (a cancelled booking can still
 * have an extra charge owed back). "Refund due" is an obligation, not a refund already started; "Refunded" only once
 * completed. One line per currency. Empty when there is nothing owed or refunded.
 */
export function refundLines(rows: MoneyRow[]): { label: string; amount: string }[] {
  const out: { label: string; amount: string }[] = [];
  for (const r of rows) if (r.owedBack > 0) out.push({ label: "Refund due to you", amount: formatMoney(r.owedBack, r.currency) });
  for (const r of rows) if (r.refunded > 0) out.push({ label: "Refunded to you", amount: formatMoney(r.refunded, r.currency) });
  return out;
}
export const REFUND_DUE_NOTE = "A refund due is owed to you; it shows as refunded once the refund has been completed.";
