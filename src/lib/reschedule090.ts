/**
 * WS6 (15 Dec): staff-proposed rescheduling, the player's side on the website (draft 0149 → final 0144 numbering:
 * my_reschedule_proposals / accept_reschedule / decline_reschedule). Before this, a proposal made at the desk in the app
 * was invisible to a player who uses only the website. Same rules and words as the app (Aux: mobile/lib/reschedule.ts).
 * The original booking stays exactly as it is until the server answers "accepted"; nothing here decides anything.
 */
export type Proposal = {
  proposal_id: string; booking_id: string; club_name: string; status: string;
  from_court: string; from_start: string; from_end: string; to_court: string; to_start: string; to_end: string;
  price: number; current_price: number; expires_at: string; failure: string | null;
};
export type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
export type Decision = { kind: "accepted" } | { kind: "failed"; reason: string } | { kind: "expired" } | { kind: "declined" } | { kind: "unknown" };

export function proposalRows(data: unknown): Proposal[] {
  if (!Array.isArray(data)) return [];
  return data.map((r) => ({ ...(r as Proposal), price: Number((r as Proposal).price), current_price: Number((r as Proposal).current_price) }));
}
/** accept_reschedule answers {status, reason}; anything not understood is "unknown" — never assumed accepted. */
export async function accept(rpc: Rpc, proposalId: string): Promise<Decision> {
  try {
    const { data, error } = await rpc("accept_reschedule", { p_proposal: proposalId });
    if (error) return { kind: "unknown" };
    const o = (data ?? {}) as { status?: unknown; reason?: unknown };
    if (o.status === "accepted") return { kind: "accepted" };
    if (o.status === "expired") return { kind: "expired" };
    if (o.status === "failed") return { kind: "failed", reason: typeof o.reason === "string" ? o.reason : "unknown" };
    return { kind: "unknown" };
  } catch { return { kind: "unknown" }; }
}
export async function decline(rpc: Rpc, proposalId: string): Promise<Decision> {
  try {
    const { data, error } = await rpc("decline_reschedule", { p_proposal: proposalId });
    if (error) return { kind: "unknown" };
    return data === "declined" ? { kind: "declined" } : { kind: "unknown" };
  } catch { return { kind: "unknown" }; }
}
/** The proposal a booking page shows: the open one for this booking, or the latest decided one. */
export function proposalFor(rows: Proposal[], bookingId: string): Proposal | null {
  const mine = rows.filter((r) => r.booking_id === bookingId);
  return mine.find((r) => r.status === "open") ?? [...mine].sort((a, b) => b.expires_at.localeCompare(a.expires_at))[0] ?? null;
}
/** Open proposals still inside their time, for the bookings list's notice. */
export function openProposals(rows: Proposal[], now: number): Proposal[] {
  return rows.filter((r) => r.status === "open" && Date.parse(r.expires_at) > now);
}
export const FAILURE_TEXT: Record<string, string> = {
  slot_taken: "The proposed time was booked by someone else meanwhile. Your booking stays as it was.",
  price_changed: "The club's prices changed since the proposal. Your booking stays as it was; the club can propose again.",
  booking_changed: "Your booking changed since the proposal. It stays as it is now.",
  not_confirmed: "Your booking is no longer confirmed, so the change wasn't made.",
  paid_length_change: "This booking was paid online, so its length can't change. Your booking stays as it was.",
  collected_exceeds_new_price: "More was paid than the new time costs. Your booking stays as it was; contact the club.",
  hours: "The proposed time is now outside the club's hours. Your booking stays as it was.",
};
export function decisionText(d: Decision): string {
  switch (d.kind) {
    case "accepted": return "Done: your booking is now at the new time.";
    case "declined": return "Declined. Your booking stays as it was.";
    case "expired": return "This proposal has expired. Your booking stays as it was.";
    case "failed": return FAILURE_TEXT[d.reason] ?? "The change couldn't be made. Your booking stays as it was.";
    default: return "We couldn't confirm the answer. Your booking is shown as the server has it now.";
  }
}
export function statusText(p: Proposal): string {
  return p.status === "accepted" ? "Accepted: your booking was moved." : p.status === "declined" ? "You declined it. Your booking stayed as it was."
    : p.status === "withdrawn" ? "The club withdrew it. Your booking stays as it was." : p.status === "failed" ? (FAILURE_TEXT[p.failure ?? ""] ?? "It couldn't be made. Your booking stayed as it was.")
    : "It expired. Your booking stays as it was.";
}
