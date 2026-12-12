"use server";
import { randomUUID } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { ERRORS } from "@/lib/types";
import { memberOf } from "../memberOf";

export type RemoveState = { ok?: string; error?: string } | null;

/** A walk-in guest's removal request (club_remove_guest_details, 0151). The member selects the bookings one by one
 *  (never by name: two people can share a name or a phone); the reason is a code; the database makes the reference.
 *  Nothing typed here is stored or logged. The database decides who may and when it is refused. */
export async function removeGuest(_p: RemoveState, form: FormData): Promise<RemoveState> {
  const club = String(form.get("club")), reason = String(form.get("reason") ?? ""), identity = String(form.get("identity") ?? "");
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
  const d = data as { bookings?: number; reference?: string } | null;
  const n = d?.bookings ?? 0;
  return { ok: `Removed: the name and phone are gone from ${n} booking${n === 1 ? "" : "s"}. Reference ${d?.reference ?? ""}: keep it with the request. Amounts and dates stay in the club's records.` };
}

/* Paul's P2 (12 Dec; review of #441, final): a customer search is NEVER stored — not in the address, a cookie or the
 * browser's storage. The name or phone travels only in the body of these POSTs (server actions), the results only in
 * the answer and in the page's memory; a reload, a sign-out, another account or another club starts empty. Every call
 * checks the caller's CURRENT membership of the club first (a removed or demoted member gets nothing more), and the
 * database decides what each rank may read. */
export type Customer = { customer_key: string; kind: "player" | "walk_in"; name: string | null; phone: string | null; bookings: number; upcoming: number;
  cancelled: number; no_shows: number; last_visit: string | null; next_visit: string | null; booked_min: number; total_matches?: number };
export type Visit = { booking_id: string; court: string; start_at: string; end_at: string; status: string; source: string; attendance: string;
  price_cents: number | null; paid_cents: number | null; outstanding_cents: number | null; refund_due_cents: number | null; upcoming: boolean; total_matches: number; money_hidden?: boolean };
export type Answer<T> = { ok: true; rows: T[]; total: number; rank: number; viewer: string } | { ok: false; error: "not_member" | "failed" };
const PAGE = 50, VISITS = 30;   // the same numbers as CustomersView

export async function searchCustomers(slug: string, q: string, page: number): Promise<Answer<Customer>> {
  const m = await memberOf(slug); if (!m) return { ok: false, error: "not_member" };
  const p = Math.min(Math.max(Math.floor(Number(page)) || 1, 1), 1000), search = String(q ?? "").trim().slice(0, 60);
  const { data, error } = await m.supabase.rpc("club_customers", { p_club: m.club.club_id, p_search: search || null, p_limit: PAGE, p_offset: (p - 1) * PAGE });
  if (error) return { ok: false, error: "failed" };
  const rows = (data ?? []) as Customer[];
  return { ok: true, rows, total: Number(rows[0]?.total_matches ?? rows.length), rank: m.club.rank, viewer: m.viewer };
}

export async function customerVisits(slug: string, key: string, page: number): Promise<Answer<Visit>> {
  const m = await memberOf(slug); if (!m) return { ok: false, error: "not_member" };
  if (!/^(player|guest):/.test(String(key ?? ""))) return { ok: false, error: "failed" };
  const p = Math.min(Math.max(Math.floor(Number(page)) || 1, 1), 1000);
  const { data, error } = await m.supabase.rpc("club_customer_bookings", { p_club: m.club.club_id, p_customer: String(key).slice(0, 200), p_limit: VISITS, p_offset: (p - 1) * VISITS });
  if (error) return { ok: false, error: "failed" };
  const rows = (data ?? []) as Visit[];
  return { ok: true, rows, total: Number(rows[0]?.total_matches ?? 0), rank: m.club.rank, viewer: m.viewer };
}
