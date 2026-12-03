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

/**
 * Money owed back on a booking that otherwise stands (my_booking_money, 0114): a confirmed booking never hides a
 * refund obligation. Null when there is nothing to say.
 */
export function extraPaymentLine(m: { owedBackUsd: number; refundedUsd: number } | null): { label: string; amount: string; note: string } | null {
  if (!m) return null;
  if (m.owedBackUsd > 0) {
    return { label: "Extra payment — being refunded", amount: usd(m.owedBackUsd),
      note: `Your booking is confirmed. You were charged more than once; ${usd(m.owedBackUsd)} is being refunded to you.` };
  }
  if (m.refundedUsd > 0) {
    return { label: "Extra payment — refunded", amount: usd(m.refundedUsd),
      note: `Your booking is confirmed. The extra ${usd(m.refundedUsd)} you were charged has been refunded.` };
  }
  return null;
}
