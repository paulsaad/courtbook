"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { ERRORS } from "@/lib/types";

export type RemoveState = { ok?: string; error?: string } | null;

/** WS2 (review of #435, round 2): a walk-in guest's removal request (club_remove_guest_details, 0151). The database
 *  decides everything: who may (owner, manager), when it is refused (a booking ahead, money open), what is erased. */
export async function removeGuest(_p: RemoveState, form: FormData): Promise<RemoveState> {
  const slug = String(form.get("slug")), club = String(form.get("club")), key = String(form.get("key"));
  const reference = String(form.get("reference") ?? "").trim(), reason = String(form.get("reason") ?? "").trim();
  if (!reference || !reason) return { error: "Write the request's reference and how it was made (for example: asked at the desk, identity checked)." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("club_remove_guest_details", { p_club: club, p_customer: key, p_reference: reference.slice(0, 120), p_reason: reason.slice(0, 500), p_request: randomUUID() });
  if (error) {
    const code = Object.keys(ERRORS).find((k) => error.message?.startsWith(k));
    return { error: code ? ERRORS[code] : error.message?.startsWith("forbidden") ? "Only the club's managers and owners can do this." : "Couldn't do that. Nothing was changed. Try again." };
  }
  revalidatePath(`/staff/${slug}/customers`);
  const d = data as { bookings?: number } | null;
  return { ok: `Removed: the name and phone are gone from ${d?.bookings ?? 0} booking(s). Amounts and dates stay in the club's records.` };
}
