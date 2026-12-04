/**
 * The booking page's payment line and status, in the app's words (mobile/lib/paymentStatus.ts, #147; mobile
 * app/booking/[id].tsx). "Paid" is shown only when the payments row says paid (or refund due / refunded, which follow
 * a payment); pending, failed, expired and missing describe CourtBook's record only and never claim that money was or
 * wasn't charged. Before 2 Dec the website showed "Paid $X" for every booking at a club that takes payment online,
 * including an expired hold and a booking with no payment ("Paid $0.00"). Cross-platform wording: bookingPayment.test.ts.
 */
export type PaymentLine = { label: string; value: string; note?: string; danger?: boolean };

const usd = (n: number) => `$${n.toFixed(2)}`;

export function paymentLine(payment: { status: string; total_usd: number | string | null } | null | undefined,
  amounts: { court: number; fee: number }): PaymentLine {
  if (!payment) return { label: "Payment", value: "No payment on record" };
  const total = usd(Number(payment.total_usd ?? amounts.court + amounts.fee));
  switch (payment.status) {
    case "paid": return { label: "Paid", value: total };
    case "refund_due": return { label: "Paid", value: total, note: "Refund due" };   // an obligation, not a refund started (review of #199)
    case "refunded": return { label: "Refunded", value: total, note: "Refunded in full" };
    case "pending": return { label: "Payment", value: "Waiting for payment", note: `${total} · not confirmed yet` };
    case "failed": return { label: "Payment", value: "Payment failed", note: "Payment not confirmed", danger: true };
    case "expired": return { label: "Payment", value: "Payment window expired", note: "The time to pay ran out", danger: true };
    default: return { label: "Payment", value: "Payment status unknown" };   // never "Paid" for a status we don't know
  }
}

/** A booking that is not confirmed, in the app's words (null when confirmed). */
export function bookingStatusLine(status: string): string | null {
  switch (status) {
    case "confirmed": return null;
    case "cancelled": return "Cancelled";
    case "no_show": return "Marked as a no-show";
    case "pending": return "Waiting for payment";
    case "expired": return "Not booked because the hold expired";
    default: return "Check this booking";
  }
}
