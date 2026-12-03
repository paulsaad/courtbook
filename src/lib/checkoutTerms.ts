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

/** The booking fee's line, from the payment record only (the authoritative-evidence rule, #147/#179): never "paid"
 *  unless the record says so. A refund is "due" until it is completed with a provider reference, then "refunded". */
export function bookingFeeLine(paymentStatus: string | null | undefined, fee: number): { label: string; amount: string } {
  const amount = usd(fee);
  switch (paymentStatus) {
    case "paid": return { label: "Booking fee — paid online", amount };
    case "refund_due": return { label: "Booking fee — refund due", amount };
    case "refunded": return { label: "Booking fee — refunded", amount };
    case "pending": return { label: "Booking fee — not paid yet", amount };
    case "failed": case "expired": return { label: "Booking fee — not paid", amount };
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
