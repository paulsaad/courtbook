"use server";
/* Paul's P2 (12 Dec; review of #441, final): "Find on every date". The name or phone travels only in this POST's
 * body; the answer only to the page's memory. Every call checks the caller's CURRENT membership first. */
import { findSearchable } from "@/lib/club/findQuery";
import { memberOf } from "../memberOf";

export type Found = { booking_id: string; court_id: string; court_name: string; start_at: string; end_at: string; status: string; source: string;
  name: string | null; phone: string | null; upcoming: boolean; total_matches: number };
export type FindAnswer = { ok: true; rows: Found[]; total: number; rank: number; viewer: string } | { ok: false; error: "not_member" | "too_short" | "failed" };
const PAGE = 50;   // the same as BookingsView
const ymd = (v: unknown) => { const s = String(v ?? ""); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; };

export async function findEveryDate(slug: string, q: string, from: string, to: string, page: number): Promise<FindAnswer> {
  const m = await memberOf(slug); if (!m) return { ok: false, error: "not_member" };
  const term = String(q ?? "").trim().toLowerCase().slice(0, 60);
  if (!findSearchable(term)) return { ok: false, error: "too_short" };
  const p = Math.min(Math.max(Math.floor(Number(page)) || 1, 1), 1000);
  // never silently partial: every row carries the total; the page pages through all of them
  const { data, error } = await m.supabase.rpc("club_find_bookings", { p_club: m.club.club_id, p_search: term, p_limit: PAGE, p_offset: (p - 1) * PAGE,
    p_from: ymd(from), p_to: ymd(to) });
  if (error) return { ok: false, error: "failed" };
  const rows = (data ?? []) as Found[];
  return { ok: true, rows, total: Number(rows[0]?.total_matches ?? 0), rank: m.club.rank, viewer: m.viewer };
}
