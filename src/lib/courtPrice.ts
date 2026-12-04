/**
 * A court price as a player reads it (Aux's app corrections, Paul, 4 Dec, late; #199). A booking made at the desk can
 * carry no price, and a price of 0 means the club has not set one: neither is ever shown as "$0". The words then say
 * where the price comes from instead.
 */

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
