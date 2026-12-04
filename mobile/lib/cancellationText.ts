import { APP_NAME } from "./brand";

/**
 * How a club's cancellation rule is worded, from the club's payment mode (4 Dec visual review: "Free until …" read as
 * if everything were refunded, while at a fee_online club the MatchSlot booking fee is kept when the player cancels,
 * decision D1). Wording only: cancel_booking decides what happens.
 *
 * - at_desk, or fee_online with no fee: nothing is paid through the app, so there is no refund to promise;
 * - fee_online with a fee: the free cancellation is the court's; the fee is not refunded if the player cancels;
 * - anything else (paid online in full, the demo): the existing rule, refund before the cutoff and none after.
 */
export type CancellationText = { label: string; value: string; stat: string; head: string };

export function feeKeptOnCancel(mode: string | null | undefined, serviceFeeUsd: number | string | null | undefined): boolean {
  return mode === "fee_online" && Number(serviceFeeUsd ?? 0) > 0;
}

export function cancellationText(mode: string | null | undefined, serviceFeeUsd: number | string | null | undefined, cutoffHours: number): CancellationText {
  if (feeKeptOnCancel(mode, serviceFeeUsd))
    return {
      label: "Court cancellation",
      value: `The court is free to cancel until ${cutoffHours} h before. The ${APP_NAME} booking fee is not refunded if you cancel`,
      stat: "Free court cancellation",
      head: `Court free to cancel up to ${cutoffHours} h before`,
    };
  if (mode === "at_desk" || mode === "fee_online")
    return {
      label: "Cancellation",
      value: `Free until ${cutoffHours} h before. Nothing is paid through ${APP_NAME}`,
      stat: "Free cancellation",
      head: `Free cancellation up to ${cutoffHours} h before`,
    };
  return {
    label: "Free cancellation",
    value: `Until ${cutoffHours} h before; no refund after`,
    stat: "Free cancellation",
    head: `Free cancellation up to ${cutoffHours} h before`,
  };
}

/** The booking screen's cancellation row label and note for a confirmed booking (the value stays "Free until <time>"),
 *  as the website's ticket (#223): "Court cancellation" whenever the fee is kept on cancel; the fee sentence once it is paid. */
export function bookingCancelRow(feeKept: boolean, freeCancel: boolean, cutoffHours: number, feePaid = false): { label: string; note: string } {
  const label = feeKept ? "Court cancellation" : "Cancellation";
  const base = freeCancel ? `${cutoffHours} hours before you play` : `Less than ${cutoffHours} h before start. Please tell the club`;
  return { label, note: feeKept && feePaid ? `${base}. The ${APP_NAME} booking fee is not refunded if you cancel` : base };
}
