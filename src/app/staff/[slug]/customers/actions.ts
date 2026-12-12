"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { ERRORS } from "@/lib/types";

export type RemoveState = { ok?: string; error?: string } | null;

/** A walk-in guest's removal request (club_remove_guest_details, 0151). The member selects the bookings one by one
 *  (never by name: two people can share a name or a phone); the reason is a code; the database makes the reference.
 *  Nothing typed here is stored or logged. The database decides who may and when it is refused. */
export async function removeGuest(_p: RemoveState, form: FormData): Promise<RemoveState> {
  const slug = String(form.get("slug")), club = String(form.get("club")), reason = String(form.get("reason") ?? ""), identity = String(form.get("identity") ?? "");
  const bookings = form.getAll("booking").map(String).filter((b) => /^[0-9a-f-]{36}$/.test(b));
  if (bookings.length === 0) return { error: "Tick the bookings that belong to the person asking. Only those are changed." };
  if (!identity) return { error: "Choose how you checked that the person asking is the person on these bookings." };
  if (form.get("confirm") !== "yes") return { error: "Confirm that you checked who is asking and that these bookings are theirs." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("club_remove_guest_details", { p_club: club, p_bookings: bookings, p_reason: reason, p_identity: identity, p_request: randomUUID() });
  if (error) {
    const code = Object.keys(ERRORS).find((k) => error.message?.startsWith(k));
    return { error: code ? ERRORS[code] : error.message?.startsWith("forbidden") ? "Only the club's managers and owners can do this." : "Couldn't do that. Nothing was changed. Try again." };
  }
  revalidatePath(`/staff/${slug}/customers`);
  const d = data as { bookings?: number; reference?: string } | null;
  const n = d?.bookings ?? 0;
  return { ok: `Removed: the name and phone are gone from ${n} booking${n === 1 ? "" : "s"}. Reference ${d?.reference ?? ""}: keep it with the request. Amounts and dates stay in the club's records.` };
}
