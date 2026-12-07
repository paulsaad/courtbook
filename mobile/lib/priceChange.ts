import { money } from "./queries";

/**
 * P0 price acceptance (7 Dec): what the player is asked when the database refused a reservation because the price
 * changed. Nothing was booked; the new amounts are the database's own. Pure, so every case is unit-tested.
 */
export type Shown = { price: number | null; fee?: number | null; minutes: number };
export type Now = { price: number; fee: number | null };

const changed = (a: number | null | undefined, b: number | null | undefined) =>
  a != null && b != null && Math.abs(a - b) >= 0.005;

export function priceChangeText(shown: Shown, now: Now): { title: string; message: string; accept: string } {
  const parts: string[] = [];
  if (changed(shown.price, now.price) || shown.price == null) {
    parts.push(`The court now costs ${money(now.price)} for ${shown.minutes} min${shown.price != null ? ` (it was ${money(shown.price)})` : ""}.`);
  }
  if (changed(shown.fee, now.fee)) parts.push(`The booking fee is now ${money(now.fee!)} (it was ${money(shown.fee!)}).`);
  if (parts.length === 0) parts.push(`The price is ${money(now.price)} for ${shown.minutes} min.`);
  parts.push("Nothing has been booked yet.");
  return { title: "The price has changed", message: parts.join(" "), accept: `Book at ${money(now.price)}` };
}
