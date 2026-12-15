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
export function panelText(i: Parameters<typeof bookingPanelText>[0]): PanelText {
  const t = bookingPanelText(i);
  if (i.courtUsd === null || knownPrice(i.courtUsd) !== null) return t;
  const fee = Number(i.serviceFeeUsd);
  if (i.mode === "at_desk" || (i.mode === "fee_online" && !(fee > 0))) return { ...t, total: "Set by the club" };
  if (i.mode === "fee_online") return { ...t, priceLine: "Court price at the club + booking fee now" };
  return t;
}
