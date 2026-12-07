/**
 * PROTOTYPE, NOT WIRED (C10, 7 Dec): what a pay-at-the-club booking says about the court price once the server can
 * tell whether the club's desk took the payment (Main's reception-money design, RM0–RM10, #287; not built). Until
 * that field exists, a desk booking says only "<price> at the club · Nothing was charged in the app" (booking page),
 * which is true. This helper is off unless the server sends `desk` (DESK_STATUS_AVAILABLE stays false until Paul
 * approves the policy and Main's contract lands), and it never turns an unknown into "paid".
 */
export const DESK_STATUS_AVAILABLE = false;

export type DeskStatus = { state: "due" | "paid" | "refunded" | "waived"; at: string | null } | null | undefined;

export function deskPaymentLine(price: number | null, desk: DeskStatus, enabled = DESK_STATUS_AVAILABLE): { value: string; note: string } {
  const amount = price != null && Number.isFinite(price) && price > 0 ? `$${price % 1 === 0 ? price : price.toFixed(2)}` : null;
  const due = { value: amount ? `${amount} at the club` : "At the club", note: "Nothing was charged in the app" };
  if (!enabled || !desk) return due;                      // the server says nothing: never a claim about the desk
  switch (desk.state) {
    case "paid": return { value: amount ? `${amount} paid at the club` : "Paid at the club", note: "Recorded by the club" };
    case "refunded": return { value: amount ? `${amount} refunded by the club` : "Refunded by the club", note: "Recorded by the club" };
    case "waived": return { value: "No court charge", note: "Recorded by the club" };
    default: return due;
  }
}
