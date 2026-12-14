import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { allLoaded, loaded } from "@/lib/load";
import { nowMs } from "@/lib/time";
import BookingsTabs, { type CourtPay, type CourtTerms } from "./BookingsTabs";
import type { AgendaRow } from "@/lib/agenda";
import { effectiveCutoff } from "@/lib/cutoff";
import Link from "next/link";
import { openProposals, proposalRows } from "@/lib/reschedule090";

export type { AgendaRow } from "@/lib/agenda";

/**
 * Bookings: one chronological agenda (Paul, 4 Dec: option A, as the app). Upcoming / Past and cancelled, filters All /
 * Courts / Games. Court rows carry the real terms of THEIR booking and club: the price paid at the club (desk and fee-online clubs;
 * never "$0"), the cancellation deadline from the club's cutoff, and, only for a PAID booking fee, that it is not
 * refunded if the player cancels (courtLine, word for word as the app).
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
    const [{ data: b }] = allLoaded([await supabase.from("bookings").select("id, price_usd, fee_usd, cancel_cutoff_hours, clubs(cancel_cutoff_hours)").in("id", courtIds)], "your bookings");
    // the payment records, read on their own (as the app): a failed read is not "no payment", so every line then makes
    // no payment claim ("unknown"). "*": `kind` exists only from 0105; missing = court_and_fee (paid in the app).
    const pays = await supabase.from("payments").select("*").in("booking_id", courtIds);
    const recs = pays.error ? null : new Map(((pays.data ?? []) as Record<string, unknown>[]).map((x) =>
      [String(x.booking_id), { kind: typeof x.kind === "string" ? x.kind : "court_and_fee", paid: x.status === "paid" }]));
    for (const r of (b ?? []) as unknown as { id: string; price_usd: number | string | null; fee_usd: number | string | null; cancel_cutoff_hours?: number | null; clubs: { cancel_cutoff_hours: number } | null }[]) {
      if (!r.clubs) continue;
      const rec = recs?.get(r.id);
      const pay: CourtPay = !recs ? "unknown" : rec === undefined ? "at_club"
        : rec.kind === "fee_only" ? (!(Number(r.fee_usd ?? 0) > 0) ? "at_club" : rec.paid ? "fee_only" : "fee_unsettled")
        : "online";
      terms[r.id] = { price: r.price_usd === null ? null : Number(r.price_usd), cutoffHours: effectiveCutoff(r.cancel_cutoff_hours, r.clubs.cancel_cutoff_hours), pay };   // 0127
    }
  }
  // WS6 (15 Dec, 0149): a time proposed by a club is shown before the list, so a player who uses only the website sees it.
  const props = await supabase.rpc("my_reschedule_proposals");
  const offers = props.error ? [] : openProposals(proposalRows(props.data), now);
  if (!offers.length) return <BookingsTabs upcoming={upcoming} past={past} terms={terms} now={now} />;
  return (
    <>
      <div className="mx-auto max-w-md px-5 pt-5 md:max-w-2xl lg:max-w-[720px]" data-testid="proposals-notice">
        <div role="status" className="rounded-2xl border-2 border-cedar bg-card p-4 text-sm">
          <p className="font-semibold">{offers.length === 1 ? `${offers[0].club_name} proposes another time for a booking.` : `Clubs propose another time for ${offers.length} bookings.`}</p>
          <ul className="mt-1">{offers.map((o) => <li key={o.proposal_id}><Link href={`/bookings/${o.booking_id}`} className="text-action underline">See the proposal ({o.club_name})</Link></li>)}</ul>
        </div>
      </div>
      <BookingsTabs upcoming={upcoming} past={past} terms={terms} now={now} />
    </>
  );
}
