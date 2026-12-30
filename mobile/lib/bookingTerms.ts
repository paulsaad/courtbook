import { isArabic } from "./i18n";
import { formatInTimeZone } from "date-fns-tz";
import { APP_NAME } from "./brand";

/**
 * Main M7 (26-27 Dec), the booking confirmation before Reserve. Everything the player agrees to, in the panel itself:
 *  - the fee line: "No MatchSlot fee" where the database takes none (pay at the club, or a $0 fee), otherwise the fee and
 *    where it is paid; never $1 where nothing is charged;
 *  - the total = court + fee (the same sum booking_quote returns as `total`; the tap re-reads booking_quote and asks again
 *    if anything differs, so nothing here is new or decisive);
 *  - the cancellation deadline as a date and time in the club's time zone, not only "N h before";
 *  - the refund rule in every mode.
 * Only for the two modes this build books in (pay at the club, and the fee club); other modes keep their own line.
 * The words are the agenda's (lib/bookings.ts courtLine) and the fee note's (panelText.feeOnlineNote), split into sentences.
 */
export type PanelTerms = {
  /** null: the club has not set a price ("Set by the club" is shown instead of an amount) */
  total: number | null;
  /** the parts of the price line, each its own catalogue entry */
  parts: string[];
  deadline: string | null;
  /** Paul A3 / Main M2 (27 Dec): what happens after the deadline (RM6: the court is recorded as owed to the club). */
  late: string | null;
  /** the refund rule, sentence by sentence (each its own catalogue entry: the one-sentence fee note has a whole sentence
   *  in a gap, which the translator refuses, so it stayed English in Arabic) */
  refund: string[];
};

const money = (n: number) => `$${n % 1 === 0 ? n : n.toFixed(2)}`;

export function panelTerms(o: {
  price: number | null; fee: number; feeClub: boolean; atDesk: boolean;
  cutoffHours: number | null; start: string; timezone: string; holdMinutes?: number | null; now: number;
  /** Paul A16: what is booked for this sport (catalogue `facility`): the line names it ("Lane $12, paid at the club") */
  facility?: "court" | "lane" | "pitch" | "table";
}): PanelTerms | null {
  if (!o.atDesk && !o.feeClub) return null;
  const fee = o.feeClub ? o.fee : 0;
  const known = o.price !== null && o.price > 0;   // paid at the club, a quoted 0 is a price the club has not set (#235)
  const noun = ({ court: "Court", lane: "Lane", pitch: "Pitch", table: "Table" } as const)[o.facility ?? "court"];
  const court = known ? `${noun} ${money(o.price!)}, paid at the club` : `${noun} price set by the club, paid at the club`;
  const feePart = fee > 0 ? `${APP_NAME} booking fee ${money(fee)}, paid in the app` : `No ${APP_NAME} fee`;
  let deadline: string | null = null, late: string | null = null;
  if (o.cutoffHours !== null) {
    const at = new Date(Date.parse(o.start) - o.cutoffHours * 3_600_000);
    const open = at.getTime() > o.now;
    // Arabic takes its own comma (Paul, 28 Dec: "26 كانون الأول, 15:00" showed a Latin comma)
    const until = formatInTimeZone(at, o.timezone, isArabic ? "EEE d MMM'،' HH:mm" : "EEE d MMM, HH:mm");
    deadline = fee > 0
      ? (open ? `Court free to cancel until ${until}` : "Inside the court's cancellation cutoff")
      : (open ? `Free cancellation until ${until}` : "Inside the cancellation cutoff");
    late = open ? "After that, a cancellation or no-show is recorded as owed to the club." : "A cancellation or no-show is recorded as owed to the club.";
  }
  return {
    total: known ? o.price! + fee : null,
    parts: [court, feePart],
    deadline,
    late,
    refund: fee > 0
      ? [
        // Main M7b: the number goes in one gap with the unit written out, so Arabic number agreement applies (10 دقائق, 11 دقيقة)
        o.holdMinutes === 1 ? "The court is held for 1 minute while you pay."
          : o.holdMinutes ? `The court is held for ${o.holdMinutes} minutes while you pay.` : "The court is held for a few minutes while you pay.",
        `The ${APP_NAME} booking fee is not refunded if you cancel. It is refunded if the club cancels or your booking cannot be confirmed.`,
      ]
      : ["Confirmed straight away. Nothing is paid in the app, so there is nothing to refund."],
  };
}
