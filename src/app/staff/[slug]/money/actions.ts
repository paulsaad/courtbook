"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type RecordState = { ok?: string; error?: string; uncertain?: boolean } | null;

const REFUSAL: Record<string, string> = {
  more_than_owed: "That is more than this booking still owes. Nothing was recorded.",
  paid_online: "This booking was paid online. Nothing was recorded.",
  no_open_session: "Open your cash drawer first, in “Your cash drawer” on this page. Nothing was recorded.",
  bad_amount: "Enter an amount above zero. Nothing was recorded.",
  bad_method: "Choose cash or card. Nothing was recorded.",
  forbidden: "You can't record payments at this club. Nothing was recorded.",
  request_conflict: "This form was already used for a different amount. Reload the page and try again. Nothing new was recorded.",
  not_found: "That booking no longer exists. Nothing was recorded.",
  payment_changed_elsewhere: "This booking changed on another screen (a payment, a waiver or a new price) since this page was shown. Nothing was recorded. The list has been reloaded: check what it still owes before recording.",
  seen_required: "This page is out of date. Reload it and try again. Nothing was recorded.",
};

/**
 * Records money the club took at the desk (draft 0141, record_reception_payment). The request id comes from the form,
 * generated once when the form was drawn, so a double tap, a retry or a lost answer records it ONCE: the database
 * answers the first entry again ("replayed"). Never touches online payments.
 */
export async function recordPayment(_prev: RecordState, form: FormData): Promise<RecordState> {
  const slug = String(form.get("slug") ?? "");
  const booking = String(form.get("booking") ?? "");
  const request = String(form.get("request") ?? "");
  const method = String(form.get("method") ?? "");
  const amount = Math.round(Number(String(form.get("amount") ?? "").replace(",", ".")) * 100);
  const seenRaw = String(form.get("seen") ?? ""), seen = /^\d+$/.test(seenRaw) ? Number(seenRaw) : NaN;
  const revRaw = String(form.get("rev") ?? ""), rev = /^\d+$/.test(revRaw) ? Number(revRaw) : NaN;
  if (!Number.isFinite(amount) || amount <= 0) return { error: REFUSAL.bad_amount };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_reception_payment", { p_booking: booking, p_amount_cents: amount, p_method: method, p_request: request,
    p_seen_outstanding_cents: Number.isInteger(seen) ? seen : null, p_seen_ledger_rev: Number.isInteger(rev) ? rev : null });
  if (error) {
    const known = Object.keys(REFUSAL).find((k) => error.message?.includes(k));
    if (known === "payment_changed_elsewhere") revalidatePath(`/staff/${slug}/money`);
    if (known) return { error: REFUSAL[known] };
    return { uncertain: true, error: "We couldn't confirm whether that was recorded. The list has been reloaded: check the booking before trying again (the same form can be sent again safely)." };
  }
  revalidatePath(`/staff/${slug}/money`);
  const row = (Array.isArray(data) ? data[0] : data) as { outstanding_cents: number; replayed: boolean } | undefined;
  return { ok: row?.replayed ? "Already recorded (the first answer was lost). Nothing was added." : `Recorded. Still owed on this booking: $${((row?.outstanding_cents ?? 0) / 100).toFixed(2)}.` };
}

export async function openDrawer(_prev: RecordState, form: FormData): Promise<RecordState> {
  const slug = String(form.get("slug") ?? ""); const club = String(form.get("club") ?? "");
  const float = Math.round(Number(String(form.get("float") ?? "0").replace(",", ".")) * 100);
  if (!Number.isFinite(float) || float < 0) return { error: "Enter the cash already in the drawer (0 or more)." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("open_cash_session", { p_club: club, p_float_cents: float });
  if (error) return { error: error.message?.includes("session_already_open") ? "Your drawer is already open." : "Couldn't open the drawer. Nothing was changed." };
  revalidatePath(`/staff/${slug}/money`);
  return { ok: "Drawer open." };
}
