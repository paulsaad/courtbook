/**
 * Paul's decision E3 (12 Dec; Main #441, draft 0146 trigger arrived_cancel_needs_reason): a booking that is checked in
 * can no longer be cancelled the ordinary way. A manager or the owner cancels it after check-in, with a reason code,
 * on the website (club_cancel_after_arrival); the app does not offer that path. The server refuses anyway; this only
 * keeps the phone from offering a button the server will refuse.
 */
export type CancelOffer = { kind: "ordinary" } | { kind: "checked_in"; note: string } | { kind: "none" };

export function cancelOffer(ended: boolean, arrivedAt: string | null | undefined, rank: string): CancelOffer {
  if (ended) return { kind: "none" };
  if (!arrivedAt) return { kind: "ordinary" };
  return {
    kind: "checked_in",
    note: rank === "owner" || rank === "manager"
      ? "Checked in, so it can't be cancelled here. A manager or the owner can cancel it after check-in, with a reason, on the website."
      : "Checked in, so it can't be cancelled here. Ask a manager or the owner: they can cancel it with a reason.",
  };
}
