"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { explainBookingError } from "@/lib/report";
import { BOOKING_OFFLINE, isNetworkFailure } from "@/lib/reserve";

/** `keptFee`: the booking fee of a fee_online booking (M12.1). It is not refunded when the player cancels, at any time
 *  (decision D1); the court itself was never paid through MatchSlot. `feePaid`: the fee's payment record says "paid".
 *  A record existing is not proof of payment (5 Dec, as the app's feeCancelNote): without it nothing claims the fee was
 *  taken; only the fee rule is stated. */
/** The fee rule itself, said when the fee's payment is not recorded as paid (the app's FEE_TERMS). */
export const FEE_RULE = "The MatchSlot booking fee is not refunded if you cancel. It is refunded if the club cancels or your booking cannot be confirmed.";

export default function CancelButton({ bookingId, freeCancel, cutoffHours, cutoffLabel, nothingPaid, keptFee, feePaid = false, clubPhone = null, clubInfoHref }: {
  bookingId: string; freeCancel: boolean; cutoffHours: number; cutoffLabel: string; nothingPaid?: boolean; keptFee?: number; feePaid?: boolean;
  /** PR-9b: the club's callable public phone (already checked by callableClubPhone), and its Info page as the fallback */
  clubPhone?: string | null; clubInfoHref?: string;
}) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cancel() {
    setBusy(true); setError(null);
    const { error } = await createClient().rpc("cancel_booking", { p_booking: bookingId, p_club_caused: false });
    // No connection: say so (W5, Paul 26 Nov; the same sentence as Reserve offline) and stay on this panel. Nothing
    // else is sent and nothing is reloaded; "Yes, cancel" tries again, and a cancel that did arrive answers
    // "This booking is no longer active."
    if (error) {
      setBusy(false); setError(explainBookingError(error.message, error.code, isNetworkFailure(error.message) ? BOOKING_OFFLINE : undefined));
      // H14: the booking is no longer confirmed (an earlier cancel arrived with its answer lost, or the club changed
      // it): show the page as it now is ("Status: cancelled", no cancel/share/open-to-players), not this panel
      if (error.message?.includes("not_confirmed")) router.refresh();
      return;
    }
    router.replace("/bookings");
    router.refresh();
  }

  if (!confirm) {
    return (
      <div className="mt-2 flex flex-col gap-1">
        <button onClick={() => setConfirm(true)} className="btn btn-danger">Cancel booking</button>
        <p className="text-center text-xs text-muted">
          {keptFee !== undefined
            ? `${freeCancel ? `Free to cancel the court before ${cutoffLabel}.` : `Less than ${cutoffHours} h before start. Please tell the club.`}${feePaid ? ` The $${keptFee.toFixed(2)} booking fee is not refunded.` : ""}`
            : nothingPaid
            ? (freeCancel ? `Free to cancel before ${cutoffLabel}. Nothing was paid through MatchSlot.` : `Less than ${cutoffHours} h before start. Please tell the club.`)
            : (freeCancel ? `Full refund if you cancel before ${cutoffLabel}.` : `Less than ${cutoffHours} h before start: no refund.`)}
        </p>
        {nothingPaid && !freeCancel && (clubPhone ? (
          <a href={`tel:${clubPhone}`} className="btn btn-secondary">Call the club</a>
        ) : clubInfoHref ? (
          <Link href={clubInfoHref} className="btn btn-secondary">Club info</Link>
        ) : null)}
      </div>
    );
  }
  return (
    <div className="card mt-2 flex flex-col gap-3 p-4" role="alertdialog" aria-label="Cancel this booking?">
      {error && <p className="rounded-xl bg-[#fdf2f2] px-3.5 py-2.5 text-sm text-danger">{error}</p>}
      <p className="text-sm">
        {keptFee !== undefined
          ? `${feePaid ? `The $${keptFee.toFixed(2)} booking fee is not refunded when you cancel; the court was never paid through MatchSlot.` : `The court was never paid through MatchSlot. ${FEE_RULE}`}${freeCancel ? "" : " This is inside the cutoff. The club is expecting you, so let them know."}`
          : nothingPaid
          ? (freeCancel ? "Nothing was paid through MatchSlot, so there is nothing to refund." : "This is inside the cutoff. The club is expecting you, so let them know.")
          : (freeCancel ? "You will be refunded in full." : "This is inside the cutoff: the payment is not refunded.")} Cancel this booking?
      </p>
      <button disabled={busy} onClick={cancel} className="btn btn-danger disabled:opacity-50">{busy ? "Cancelling…" : "Yes, cancel booking"}</button>
      <button disabled={busy} onClick={() => setConfirm(false)} className="btn btn-primary">Keep booking</button>
    </div>
  );
}
