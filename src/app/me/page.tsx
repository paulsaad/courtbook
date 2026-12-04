import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { allLoaded, loaded } from "@/lib/load";
import { nowMs } from "@/lib/time";
import BookingsTabs, { type CourtTerms } from "./BookingsTabs";
import type { AgendaRow } from "@/lib/agenda";

export type { AgendaRow } from "@/lib/agenda";

/**
 * Bookings: one chronological agenda (Paul, 4 Dec: option A, as the app). Upcoming / Past and cancelled, filters All /
 * Courts / Games. Court rows carry the real terms of THEIR club: how to pay (only "Pay at the club" for desk clubs; other
 * modes say nothing here, the booking page has the payment record) and the cancellation deadline from the club's cutoff.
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
    const [{ data: b }] = allLoaded([await supabase.from("bookings").select("id, price_usd, clubs(payment_mode, cancel_cutoff_hours)").in("id", courtIds)], "your bookings");
    for (const r of (b ?? []) as unknown as { id: string; price_usd: number | string | null; clubs: { payment_mode: string; cancel_cutoff_hours: number } | null }[]) {
      if (r.clubs) terms[r.id] = { price: Number(r.price_usd ?? 0), atDesk: r.clubs.payment_mode === "at_desk", cutoffHours: r.clubs.cancel_cutoff_hours };
    }
  }
  return <BookingsTabs upcoming={upcoming} past={past} terms={terms} now={now} />;
}
