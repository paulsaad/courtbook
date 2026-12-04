import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { allLoaded, loaded } from "@/lib/load";
import { nowMs } from "@/lib/time";
import BookingsTabs, { type CourtTerms } from "./BookingsTabs";
import type { AgendaRow } from "@/lib/agenda";

export type { AgendaRow } from "@/lib/agenda";

/**
 * Bookings: one chronological agenda (Paul, 4 Dec: option A, as the app). Upcoming / Past and cancelled, filters All /
 * Courts / Games. Court rows carry the real terms of THEIR booking and club: the price paid at the club (desk and fee-online clubs;
 * never "$0"), the cancellation deadline from the club's cutoff, and a non-refundable booking fee kept apart from the
 * court's free cancellation (courtLine, the same rules as the app).
 */
export default async function MyCourtBook() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/me");
  const { data } = loaded(await supabase.rpc("my_agenda"), "your bookings");
  const rows = (data ?? []) as AgendaRow[];
  const now = nowMs();
  const live = (r: AgendaRow) => r.status !== "cancelled" && r.status !== "no_show" && new Date(r.end_at ?? r.start_at).getTime() > now;
  const upcoming = rows.filter(live).sort((a, b) => a.start_at.localeCompare(b.start_at));
  const past = rows.filter((r) => !live(r)).sort((a, b) => b.start_at.localeCompare(a.start_at)).slice(0, 50);

  const courtIds = upcoming.filter((r) => r.kind === "booking").map((r) => r.id);
  const terms: Record<string, CourtTerms> = {};
  if (courtIds.length) {
    // what was paid through MatchSlot decides the words, as on the booking page, not the club's mode today (it may have
    // changed since): no payment row, everything at the club; fee_only, court at the club and the fee kept; else online
    const [{ data: b }, { data: p }] = allLoaded(await Promise.all([
      supabase.from("bookings").select("id, price_usd, fee_usd, clubs(cancel_cutoff_hours)").in("id", courtIds),
      supabase.from("payments").select("booking_id, kind").in("booking_id", courtIds),
    ]), "your bookings");
    const paid = new Map(((p ?? []) as { booking_id: string; kind: string | null }[]).map((x) => [x.booking_id, x.kind === "fee_only" ? "fee_only" as const : "online" as const]));
    for (const r of (b ?? []) as unknown as { id: string; price_usd: number | string | null; fee_usd: number | string | null; clubs: { cancel_cutoff_hours: number } | null }[]) {
      if (r.clubs) terms[r.id] = { price: r.price_usd === null ? null : Number(r.price_usd), fee: Number(r.fee_usd ?? 0), paid: paid.get(r.id) ?? "none", cutoffHours: r.clubs.cancel_cutoff_hours };
    }
  }
  return <BookingsTabs upcoming={upcoming} past={past} terms={terms} now={now} />;
}
