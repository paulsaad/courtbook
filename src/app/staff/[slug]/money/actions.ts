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
  return { ok: row?.replayed ? "Already recorded (the first answer was lost). Nothing was added." : `Recorded. Left to pay on this booking: $${((row?.outstanding_cents ?? 0) / 100).toFixed(2)}.` };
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

const CORRECTION: Record<string, string> = {
  not_your_entry: "Only the person who recorded a payment can void it. Ask the owner to correct it.",
  already_voided: "That payment was already voided. Nothing was changed.",
  too_late_ask_owner: "Payments can be voided at the desk for 24 hours. Ask the owner to correct it.",
  session_closed_ask_owner: "That payment's drawer is closed. Ask the owner to correct it.",
  refunded_ask_owner: "Part of that payment was already handed back. Ask the owner to correct it.",
  reason_required: "Write the reason first. Nothing was changed.",
  request_conflict: "This form was already used for something else. Reload the page. Nothing new was recorded.",
  more_than_refund_due: "That is more than the club owes back on this booking. Nothing was recorded.",
  more_than_owed: "That is more than this booking still owes. Nothing was recorded.",
  bad_amount: "Enter an amount (above zero; an adjustment may be negative). Nothing was recorded.",
  bad_kind: "Choose a refund, a waiver or an adjustment.",
  bad_method: "A refund is cash or card; a waiver or an adjustment has no method.",
  note_required: "The count differs from what the drawer should hold: write a short note. The drawer stays open.",
  session_closed: "That drawer is already closed.",
  forbidden: "You can't do that at this club. Nothing was changed.",
  not_found: "That no longer exists. Reload the page.",
};
const refusal = (m: string | undefined) => CORRECTION[Object.keys(CORRECTION).find((k) => m?.includes(k)) ?? ""];
const cents = (v: FormDataEntryValue | null) => Math.round(Number(String(v ?? "").replace(",", ".")) * 100);

/** Close the caller's own drawer (0141 close_cash_session): the counted cash, and a note when it differs. */
export async function closeDrawer(_prev: RecordState, form: FormData): Promise<RecordState> {
  const slug = String(form.get("slug") ?? ""); const session = String(form.get("session") ?? "");
  const counted = cents(form.get("counted")); const note = String(form.get("note") ?? "");
  if (!Number.isFinite(counted) || counted < 0) return { error: "Enter the cash you counted (0 or more)." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("close_cash_session", { p_session: session, p_counted_cents: counted, p_note: note || null });
  if (error) return { error: refusal(error.message) ?? "We couldn't confirm the close. Reload the page: it shows whether the drawer is still open." , uncertain: !refusal(error.message) };
  revalidatePath(`/staff/${slug}/money`);
  const diff = Number(data ?? 0);
  return { ok: diff === 0 ? "Drawer closed. The count matches." : `Drawer closed. Difference recorded: ${diff > 0 ? "+" : "−"}$${(Math.abs(diff) / 100).toFixed(2)}.` };
}

/** Void one's own payment (0141 void_reception_payment): a reason; the same form twice voids once. */
export async function voidPayment(_prev: RecordState, form: FormData): Promise<RecordState> {
  const slug = String(form.get("slug") ?? ""); const entry = Number(form.get("entry")); const request = String(form.get("request") ?? "");
  const reason = String(form.get("reason") ?? "");
  const supabase = await createClient();
  const { error } = await supabase.rpc("void_reception_payment", { p_entry: entry, p_reason: reason, p_request: request });
  if (error) return { error: refusal(error.message) ?? "We couldn't confirm the void. Reload the page: the entries show whether it was recorded (sending the same form again is safe).", uncertain: !refusal(error.message) };
  revalidatePath(`/staff/${slug}/money`);
  return { ok: "Payment voided. The booking owes it again." };
}

/** Owner only (0141 owner_money_entry): money handed back, a waiver, or an adjustment, each with a reason. */
export async function ownerEntry(_prev: RecordState, form: FormData): Promise<RecordState> {
  const slug = String(form.get("slug") ?? ""); const booking = String(form.get("booking") ?? ""); const request = String(form.get("request") ?? "");
  const kind = String(form.get("kind") ?? ""); const amount = cents(form.get("amount")); const reason = String(form.get("reason") ?? "");
  const method = kind === "refund" ? String(form.get("method") ?? "cash") : null;
  if (!Number.isFinite(amount) || amount === 0) return { error: CORRECTION.bad_amount };
  const supabase = await createClient();
  const { error } = await supabase.rpc("owner_money_entry", { p_booking: booking, p_kind: kind, p_amount_cents: amount, p_method: method, p_reason: reason, p_request: request, p_session: null });
  if (error) return { error: refusal(error.message) ?? "We couldn't confirm whether that was recorded. Reload the page: the entries show it (sending the same form again is safe).", uncertain: !refusal(error.message) };
  revalidatePath(`/staff/${slug}/money`);
  return { ok: kind === "refund" ? "Money handed back, recorded." : kind === "waiver" ? "Waiver recorded." : "Adjustment recorded." };
}

const CLOSE_REFUSAL: Record<string, string> = {
  forbidden: "Only the club's owner can close another person's drawer. Nothing was changed.",
  note_required: "Explain the difference (or the reason \"other\"): how much and why, without customer names. Nothing was changed.",
  bad_close_reason: "Choose why you are closing this drawer. Nothing was changed.",
  session_closed: "That drawer is already closed. Nothing was changed.",
  use_own_close: "This is your own drawer: close it in \u201cYour cash drawer\u201d. Nothing was changed.",
  bad_amount: "Enter the cash you counted (0 or more). Nothing was changed.",
  not_found: "That drawer no longer exists. Nothing was changed.",
};
/** Paul's D1 (12 Dec): the owner closes a drawer someone else left open (a revoked or unavailable cashier), counted,
 *  with a reason code and, when it differs, an explanation (D3). The cashier stays the drawer's cashier. */
export async function ownerCloseDrawer(_prev: RecordState, form: FormData): Promise<RecordState> {
  const slug = String(form.get("slug") ?? ""); const session = String(form.get("session") ?? ""); const request = String(form.get("request") ?? "");
  const counted = cents(form.get("counted")); const reason = String(form.get("reason") ?? ""); const note = String(form.get("note") ?? "").trim();
  if (!Number.isFinite(counted) || counted < 0) return { error: "Enter the cash you counted (0 or more)." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("owner_close_cash_session", { p_session: session, p_counted_cents: counted, p_reason: reason, p_note: note || null, p_request: request });
  if (error) {
    const code = Object.keys(CLOSE_REFUSAL).find((k) => error.message?.startsWith(k));
    return code ? { error: CLOSE_REFUSAL[code] } : { error: "We couldn't confirm the close. Reload the page: it shows whether the drawer is still open.", uncertain: true };
  }
  revalidatePath(`/staff/${slug}/money`);
  const d = data as { difference_cents?: number; replayed?: boolean } | null; const diff = Number(d?.difference_cents ?? 0);
  return { ok: `${d?.replayed ? "Already closed by this form." : "Drawer closed on their behalf."} ${diff === 0 ? "The count matches." : `Difference recorded: ${diff > 0 ? "+" : "\u2212"}$${(Math.abs(diff) / 100).toFixed(2)}.`} The cashier stays recorded as the cashier.` };
}
