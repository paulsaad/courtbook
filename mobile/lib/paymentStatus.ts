import { money } from "./queries";

/**
 * The Payment row of a booking at a club that takes payment in the app (overnight audit, 1 Dec; before M12 in-app
 * payments are enabled). It used to read "Paid" for every payment that was not refund_due or refunded — a pending,
 * failed or expired payment, a booking with no payment yet, a read still loading and a read that failed all showed
 * "Paid $X". "Paid" is now said only when the payments row says paid (or refund_due / refunded, which were paid).
 *
 * Statuses are the database's payment_status (0012): pending, paid, failed, expired, refund_due, refunded.
 * Pay-at-the-club bookings never come here (they have no payment row).
 */
export type PaymentRead = "loading" | "offline" | "failed" | "stale" | "ready";
export type PaymentRow = { label: string; value: string; note?: string; tone?: "danger"; retry?: boolean };

export function paymentRow(read: PaymentRead, payment: { status: string; total_usd: number | null } | null | undefined,
  amounts: { court: number; fee: number }, asOf?: string): PaymentRow {
  if (read === "loading") return { label: "Payment", value: "Checking…" };
  if (read === "offline") return { label: "Payment", value: "Can't check while offline", note: "Shows when you're back online" };
  if (read === "failed") return { label: "Payment", value: "Couldn't check the payment", retry: true };
  // A reload failed but an earlier answer is loaded: show it, and say it may not be current (R1, 2 Dec). A payment can
  // move on (paid → refund due, pending → paid), so the older status is never shown as if it were today's.
  // The earlier explanation ("Refund on its way", "not confirmed yet") stays, with the warning after it (review, 2 Dec).
  if (read === "stale") {
    const was = paymentRow("ready", payment, amounts);
    return { ...was, note: [was.note, `couldn't refresh · as of ${asOf ?? "earlier"}`].filter(Boolean).join(" · "), retry: true };
  }
  // missing, pending, failed and expired describe CourtBook's record only: they never claim that no money was charged (#147 review)
  if (!payment) return { label: "Payment", value: "No payment on record" };

  const total = money(Number(payment.total_usd ?? amounts.court + amounts.fee));
  const parts = `Court ${money(amounts.court)} + fee ${money(amounts.fee)}`;
  switch (payment.status) {
    case "paid": return { label: "Paid", value: total, note: parts };
    case "refund_due": return { label: "Paid", value: total, note: "Refund on its way" };
    case "refunded": return { label: "Refunded", value: total, note: "Refunded in full" };
    case "pending": return { label: "Payment", value: "Waiting for payment", note: `${total} · not confirmed yet` };
    case "failed": return { label: "Payment", value: "Payment failed", note: "Payment not confirmed", tone: "danger" };
    case "expired": return { label: "Payment", value: "Payment window expired", note: "The time to pay ran out", tone: "danger" };
    default: return { label: "Payment", value: "Payment status unknown" };   // never "Paid" for a status we don't know
  }
}
