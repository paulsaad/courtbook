/**
 * Staff-proposed rescheduling, the player's side (Main's draft 0149). The original booking stays exactly as it is,
 * valid, until an acceptance COMMITS on the server; the app never shows the new time as the booking's time before the
 * server's answer says accepted. A proposal reserves nothing: the time can be taken meanwhile (acceptance then fails
 * slot_taken and the original stays). Nothing here decides anything: the server answers accepted / failed / expired.
 */
import { isMissingFunction } from "./missingFunction";

export type Proposal = {
  proposal_id: string; booking_id: string; club_name: string; status: "open" | "accepted" | "declined" | "withdrawn" | "expired" | "failed" | string;
  from_court: string; from_start: string; from_end: string; to_court: string; to_start: string; to_end: string;
  price: number; current_price: number; expires_at: string; failure: string | null;
};
export type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
export type ProposalsRead = { kind: "ok"; rows: Proposal[]; owner: string } | { kind: "unavailable" } | { kind: "error" };

export const proposalsKey = (userId: string) => ["reschedule-proposals", userId] as const;

/** The signed-in player's proposals. The account that asked is recorded with the answer (owner), so a screen can drop
 *  an answer that arrives after an account switch. */
export async function fetchProposals(rpc: Rpc, owner: string): Promise<ProposalsRead> {
  try {
    const { data, error } = await rpc("my_reschedule_proposals", {});
    if (error) return isMissingFunction(error) ? { kind: "unavailable" } : { kind: "error" };
    if (!Array.isArray(data)) return { kind: "error" };
    return { kind: "ok", owner, rows: data.map((r) => ({ ...(r as Proposal), price: Number((r as Proposal).price), current_price: Number((r as Proposal).current_price) })) };
  } catch { return { kind: "error" }; }
}

export type Decision = { kind: "accepted" } | { kind: "failed"; reason: string } | { kind: "expired" } | { kind: "declined" } | { kind: "unknown" };

/** accept_reschedule answers {status, reason}; only not_authenticated/not_found raise. Anything not understood is
 *  "unknown": the screen then re-reads the booking and the proposals before saying anything. Never assumed accepted. */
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

/** The proposal the booking screen shows: the open one for this booking, or the latest decided one. */
export function proposalFor(rows: Proposal[], bookingId: string): Proposal | null {
  const mine = rows.filter((r) => r.booking_id === bookingId);
  return mine.find((r) => r.status === "open") ?? mine.sort((a, b) => b.expires_at.localeCompare(a.expires_at))[0] ?? null;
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
