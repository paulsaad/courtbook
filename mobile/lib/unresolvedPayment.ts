import { supabase } from "./supabase";

/**
 * P0 payment uncertainty (7 Dec). A payment whose outcome is not known yet (its attempt is starting or open) may still
 * take money. While one exists, no other booking fee is started and no new fee hold is made from the app: a new hold
 * would end the earlier booking and a second fee could be paid (P-19 on the local database). The database will refuse
 * it too once Main's 0130 is in ('payment_in_progress'); this read works on today's servers.
 * The player's own attempts only (row-level security), with the owner checked again here.
 */
export type Unresolved = { paymentId: string; bookingId: string };
export type UnresolvedRead = { kind: "none" } | { kind: "found"; payment: Unresolved } | { kind: "unknown" };

type Read = (userId: string) => PromiseLike<{ data: unknown; error: unknown }>;
const defaultRead: Read = (userId) =>
  supabase.from("payment_attempts").select("payment_id, status, payments!inner(booking_id, profile_id)")
    .in("status", ["starting", "open"]).eq("payments.profile_id", userId).limit(5);

export async function unresolvedPayment(userId: string, exceptPaymentId: string | null = null, read: Read = defaultRead): Promise<UnresolvedRead> {
  try {
    const { data, error } = await read(userId);
    if (error || !Array.isArray(data)) return { kind: "unknown" };
    for (const r of data as { payment_id?: unknown; status?: unknown; payments?: { booking_id?: unknown; profile_id?: unknown } | null }[]) {
      if (r.status !== "starting" && r.status !== "open") continue;
      if (r.payments?.profile_id !== userId || typeof r.payment_id !== "string" || typeof r.payments?.booking_id !== "string") continue;
      if (r.payment_id === exceptPaymentId) continue;
      return { kind: "found", payment: { paymentId: r.payment_id, bookingId: r.payments.booking_id } };
    }
    return { kind: "none" };
  } catch { return { kind: "unknown" }; }
}

export const UNRESOLVED_TITLE = "A payment is still being checked";
export const UNRESOLVED_BODY = "We don't know yet whether your payment for another booking went through. Check it before paying for anything else, so you are never charged twice.";
export const UNRESOLVED_UNKNOWN = "We couldn't check your earlier payments just now, so nothing new was started. Try again in a moment.";
