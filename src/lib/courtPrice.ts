/**
 * A court price as a player reads it (Aux's app corrections, Paul, 4 Dec, late; #199). A booking made at the desk can
 * carry no price, and a price of 0 means the club has not set one: neither is ever shown as "$0". The words then say
 * where the price comes from instead.
 */

import { bookingPanelText, type PanelText } from "./fees";

/** The price when there is one (a finite amount above 0); otherwise null. */
export function knownPrice(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** "$30" for a whole amount, "$30.50" otherwise (the agenda's short form, as the app). */
export const usdShort = (n: number) => `$${n % 1 === 0 ? n : n.toFixed(2)}`;

/** "$30.00", or "Set by the club" when there is no price. */
export const courtAmount = (v: number | string | null | undefined) => {
  const p = knownPrice(v);
  return p === null ? "Set by the club" : `$${p.toFixed(2)}`;
};

/**
 * The website's booking panel words: `bookingPanelText` (lib/fees.ts, shared with the app and kept equal to its copy by
 * check:shared) with one website rule on top: paid at the club, a quoted price of 0 is a price the club has not set, so it
 * reads "Set by the club", never "$0.00" (Aux, #199). The app has the same rule in its own panel (#234 8454eea0), so the
 * shared file stays unchanged and needs no new copies. Loading ("…") and online amounts are unchanged.
 */
/** WS5 (device test 12 Dec, Device Fee Club): online payment is off for real clubs (the database refuses an online
 *  fee while the payment provider is not a real one, payments_not_configured). The panel then never offers it: the same
 *  words and button as the app (mobile/lib/reserveButton.ts ONLINE_PAYMENT_UNAVAILABLE), Reserve disabled. */
export const ONLINE_PAYMENT_UNAVAILABLE = "Online payment for this club isn't available at the moment. Book at the club's desk or contact the club.";
export const ONLINE_PAYMENT_UNAVAILABLE_LABEL = "Online payment not available";
const takesMoneyOnline = (mode: unknown, fee: number) => (mode === "fee_online" && fee > 0) || mode === "simulated";

export function panelText(i: Parameters<typeof bookingPanelText>[0] & { onlineOff?: boolean }): PanelText & { blocked?: boolean } {
  if (i.onlineOff && takesMoneyOnline(i.mode, Number(i.serviceFeeUsd))) {
    return { priceLine: "Court at the club", total: courtAmount(i.courtUsd), button: ONLINE_PAYMENT_UNAVAILABLE_LABEL, footnote: ONLINE_PAYMENT_UNAVAILABLE, blocked: true };
  }
  const t = bookingPanelText(i);
  if (i.courtUsd === null || knownPrice(i.courtUsd) !== null) return t;
  const fee = Number(i.serviceFeeUsd);
  if (i.mode === "at_desk" || (i.mode === "fee_online" && !(fee > 0))) return { ...t, total: "Set by the club" };
  if (i.mode === "fee_online") return { ...t, priceLine: "Court price at the club + booking fee now" };
  return t;
}
