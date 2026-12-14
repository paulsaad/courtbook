import Link from "next/link";
import { directionsUrl } from "@/lib/places";
import { notFound, redirect } from "next/navigation";
import { formatInTimeZone } from "date-fns-tz";
import { createClient } from "@/lib/supabase/server";
import { allLoaded, loaded } from "@/lib/load";
import { isMissingFunction } from "@/lib/missingFunction";
import { REFUND_DUE_NOTE, bookingFeeLine, noFeeTaken, refundLines, type MoneyRow } from "@/lib/checkoutTerms";
import { isMalformedId } from "@/lib/ids";
import { hhmm, nowMs } from "@/lib/time";
import CancelButton from "./CancelButton";
import RescheduleProposal from "./RescheduleProposal";
import { proposalFor, proposalRows } from "@/lib/reschedule090";
import { clubPhoneFrom } from "@/lib/clubContactPhone";
import { bookingStatusLine, paymentLine } from "@/lib/bookingPayment";
import OpenToPlayers, { type BookingMatch } from "./OpenToPlayers";
import { Ticket, TicketRow } from "@/components/Ticket";
import { sportLabel } from "@/lib/labels";
import { courtAmount, knownPrice } from "@/lib/courtPrice";
import { effectiveCutoff } from "@/lib/cutoff";

export default async function BookingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  const { id } = await params;
  const { new: isNew } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const read = await supabase
    .from("bookings")
    .select("id, club_id, status, start_at, end_at, price_usd, fee_usd, cancelled_at, cancel_cutoff_hours, clubs(name, slug, timezone, cancel_cutoff_hours, location_url, payment_mode, lat, lng), courts!bookings_court_id_fkey(name, sport)")
    .eq("id", id)
    .eq("player_id", user.id)
    .single();
  // a malformed id (a link cut short when shared, a typo) names no booking: Not found, not a failed read (as #78)
  if (isMalformedId(read.error)) notFound();
  const { data: b } = loaded(read, "this booking");
  if (!b) notFound();
  if (b.status === "pending") redirect(`/pay/${id}`);

  const [{ data: pay }, { data: bm }, { data: sportRows }] = allLoaded(await Promise.all([
    supabase.from("payments").select("id, status, total_usd, kind").eq("booking_id", id).maybeSingle(),
    supabase.rpc("booking_match", { p_booking: id }),
    supabase.from("sports").select("code, name_en"),
  ]), "this booking");
  const match = ((bm ?? []) as NonNullable<BookingMatch>[])[0] ?? null;
  const sportNames = new Map(((sportRows ?? []) as { code: string; name_en: string }[]).map((x) => [x.code, x.name_en]));
  const clubRow = b.clubs as unknown as { name: string; slug: string; timezone: string; cancel_cutoff_hours: number; location_url: string | null; payment_mode: string | null; lat: number | string | null; lng: number | string | null };
  // 0127: the rule this booking was made under, unless the club has since lowered it
  const club = { ...clubRow, cancel_cutoff_hours: effectiveCutoff((b as { cancel_cutoff_hours?: number | null }).cancel_cutoff_hours, clubRow.cancel_cutoff_hours) };
  const directions = directionsUrl(club.lat, club.lng, club.location_url);
  // What was paid through CourtBook decides the wording, not the club's mode today (it may have changed since):
  //   no payment row — desk booking, pay-at-the-desk club or a $0 fee: everything is paid at the club;
  //   fee_only — the court is paid at the club, only the booking fee was paid online (M12.1).
  const atDesk = !pay;
  const feeOnly = pay?.kind === "fee_only";
  // 0114 (review of #199): money owed back or refunded is shown whatever the booking's status, one line per currency,
  // never added across currencies. Only for a fee payment; before 0114 the function is missing and nothing extra is
  // said; any other failure stops the page (W1): an owed refund is never hidden by a lost answer.
  // WS6 (15 Dec, 0149): a time the club proposed for this booking. A failed read hides the box (the booking itself is
  // unchanged until the player accepts, so nothing is hidden that changes it).
  const props = await supabase.rpc("my_reschedule_proposals");
  const proposal = props.error ? null : proposalFor(proposalRows(props.data), id);
  const moneyRes = feeOnly ? await supabase.rpc("my_booking_money", { p_booking: id }) : null;
  const moneyRows: MoneyRow[] = moneyRes && !(moneyRes.error && isMissingFunction(moneyRes.error))
    ? ((loaded(moneyRes, "this booking").data ?? []) as { currency: string; kept: number | string; owed_back: number | string; refunded: number | string }[])
        .map((r) => ({ currency: r.currency, kept: Number(r.kept), owedBack: Number(r.owed_back), refunded: Number(r.refunded) }))
    : [];
  const refunds = refundLines(moneyRows);
  // a failed or expired fee payment says "not charged" only with the attempts' evidence (0109 M1, review of bfdb39d)
  const uncertain = feeOnly && (pay?.status === "failed" || pay?.status === "expired");
  const attemptsRes = uncertain ? await supabase.from("payment_attempts").select("status, end_reason").eq("payment_id", pay!.id) : null;
  const attemptRows = attemptsRes ? ((loaded(attemptsRes, "this booking").data ?? []) as { status: string; end_reason: string | null }[]) : [];
  const feeLine = bookingFeeLine(pay?.status, Number(b.fee_usd ?? 0), uncertain && noFeeTaken(attemptRows, moneyRows.reduce((n, r) => n + (r.owedBack > 0 ? 1 : 0), 0)));
  const court = b.courts as unknown as { name: string; sport: string };
  const tz = club.timezone;
  const day = formatInTimeZone(new Date(b.start_at), tz, "EEEE d MMMM");
  const time = `${hhmm(b.start_at, tz)}–${hhmm(b.end_at, tz)}`;
  const cutoffAt = new Date(new Date(b.start_at).getTime() - club.cancel_cutoff_hours * 3600_000);
  const freeCancel = b.status === "confirmed" && cutoffAt.getTime() > nowMs();
  const upcoming = b.status === "confirmed" && new Date(b.end_at).getTime() > nowMs();

  // PR-9b: when the cancellation notice asks the player to tell the club, a way to: the club's own public contact
  // phone (clubs.contact_phone; never a staff member's number). Read only then; no number or a failed read → Info link.
  const tellClub = upcoming && atDesk && !freeCancel;
  const clubPhone = tellClub ? clubPhoneFrom(await supabase.from("clubs").select("contact_phone").eq("id", b.club_id).maybeSingle()) : null;

  const payLine = paymentLine(pay as { status: string; total_usd: number | string | null } | null, { court: Number(b.price_usd ?? 0), fee: Number(b.fee_usd ?? 0) });

  const waText = encodeURIComponent(`Court booked ✅ ${club.name}, ${court.name}\n${day}, ${time}\n${directions ?? ""}`.trim());

  return (
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-5 p-5">
      <Link href="/me" className="text-sm font-medium text-muted">‹ Bookings</Link>
      {isNew && b.status === "confirmed" && <p className="self-start rounded-full bg-turf-soft px-3 py-1 text-sm font-medium text-turf">{atDesk || feeOnly ? (knownPrice(b.price_usd) === null ? "Reservation confirmed · Pay at the club" : `Reservation confirmed · Pay ${courtAmount(b.price_usd)} at the club`) : "Booked"}</p>}
      <h1 className="sr-only">{club.name}, {court.name}</h1>
      {/* The app's booking ticket (review 3 Dec): date and time on the emerald band; club, court, status and cancellation
          rows; then the payment box exactly as before, inside the ticket (its wording comes from the payment record) */}
      <Ticket date={day} start={hhmm(b.start_at, tz)} end={hhmm(b.end_at, tz)} sport={sportLabel(court.sport, sportNames.get(court.sport))} label={`${club.name}, ${court.name}, ${day}, ${time}`}>
        <TicketRow label="Club" value={club.name} />
        <TicketRow label="Court" value={court.name} />
        {bookingStatusLine(b.status)
          ? <TicketRow label="Status" value={bookingStatusLine(b.status)!} danger={b.status === "cancelled" || b.status === "expired"} />
          // visual review 4 Dec: with a booking fee paid online, the free cancellation is the COURT's; the fee is kept
          : <TicketRow label={feeOnly ? "Court cancellation" : "Cancellation"} value={freeCancel ? `Free until ${formatInTimeZone(cutoffAt, tz, "EEE d MMM HH:mm")}` : "Inside the cutoff"}
              note={`${freeCancel ? `${club.cancel_cutoff_hours} hours before you play` : `Less than ${club.cancel_cutoff_hours} h before start`}${feeOnly && pay?.status === "paid" ? ". The MatchSlot booking fee is not refunded if you cancel." : ""}`} />}

      <div className="py-3 text-sm" data-testid="payment-box">
        {/* at the club, a missing price is never "$0" (Aux, #199): the Court row is left out and "Pay at the club" reads
            "Set by the club" (once, not twice); a price paid online is the record's */}
        {!((atDesk || feeOnly) && knownPrice(b.price_usd) === null) && <div className="flex justify-between py-1" data-testid="court-line"><span>Court</span><span>${Number(b.price_usd ?? 0).toFixed(2)}</span></div>}
        {atDesk ? (
          // H9: only a confirmed booking is paid at the club; a cancelled one (or a no-show) has nothing to settle here
          // with no price there is no Court row above, so no divider either
          b.status === "confirmed" && <div className={`flex justify-between font-semibold ${knownPrice(b.price_usd) === null ? "py-1" : "mt-2 border-t border-grid pt-3"}`}><span>Pay at the club</span><span>{courtAmount(b.price_usd)}</span></div>
        ) : feeOnly ? (
          <>
            {/* the fee as the payment record says it, never "paid" without the record (#147/#179) */}
            <div className="flex justify-between py-1" data-testid="fee-line"><span>{feeLine.label}</span><span>{feeLine.amount}</span></div>
            {feeLine.note && <p className="text-xs text-muted" data-testid="fee-note">{feeLine.note}</p>}
            {/* H9, as at the desk: the court is paid at the club only while the booking is confirmed */}
            {b.status === "confirmed" && <div className="mt-2 flex justify-between border-t border-grid pt-3 font-semibold"><span>Pay at the club</span><span>{courtAmount(b.price_usd)}</span></div>}
            {refunds.length > 0 && <div className="mt-2 border-t border-grid pt-3" data-testid="refunds">
              {refunds.map((r) => <div key={r.label + r.amount} className="flex justify-between py-0.5 font-semibold"><span>{r.label}</span><span>{r.amount}</span></div>)}
              {refunds.some((r) => r.label === "Refund due to you") && <p className="mt-1 text-xs text-muted">{REFUND_DUE_NOTE}</p>}
            </div>}
            {b.status === "confirmed" && pay?.status === "paid" && <p className="mt-2 text-xs text-muted">
              {`The court is paid to ${club.name} when you arrive. The booking fee is not refunded if you cancel; it will be refunded if the club cancels or if we fail to provide your booking because of a problem on our side.`}
            </p>}
          </>
        ) : (
          <>
            <div className="flex justify-between py-1"><span>Booking fee</span><span>${Number(b.fee_usd ?? 0).toFixed(2)}</span></div>
            {/* "Paid" only when the payments row says so; otherwise what the record says (lib/bookingPayment.ts, as the app) */}
            <div className="mt-2 flex justify-between border-t border-grid pt-3 font-semibold" data-testid="payment-line"><span>{payLine.label}</span><span className={payLine.danger ? "text-danger" : undefined}>{payLine.value}</span></div>
            {payLine.note && <p className="mt-2 text-muted">{payLine.note}</p>}
          </>
        )}
        {atDesk && <p className="mt-2 text-xs text-muted">{b.status === "confirmed" ? `Nothing is paid through MatchSlot. Settle with ${club.name} when you arrive.` : "Nothing was paid through MatchSlot."}</p>}
      </div>
      </Ticket>

      {proposal && <RescheduleProposal proposal={proposal} tz={tz} />}

      {upcoming && <OpenToPlayers bookingId={b.id} sport={court.sport} sportName={sportLabel(court.sport, sportNames.get(court.sport))} match={match} />}

      {upcoming && (
        <>
          <a href={`https://wa.me/?text=${waText}`} target="_blank" rel="noreferrer" className="btn btn-secondary">Share on WhatsApp</a>
          {directions && <a href={directions} target="_blank" rel="noreferrer" className="btn btn-secondary">Directions</a>}
          <CancelButton bookingId={b.id} freeCancel={freeCancel} cutoffHours={club.cancel_cutoff_hours} cutoffLabel={`${formatInTimeZone(cutoffAt, tz, "EEE d MMM HH:mm")}`} nothingPaid={atDesk || (feeOnly && !(Number(b.fee_usd ?? 0) > 0))}
            keptFee={feeOnly && Number(b.fee_usd ?? 0) > 0 ? Number(b.fee_usd ?? 0) : undefined} feePaid={pay?.status === "paid"} clubPhone={clubPhone} clubInfoHref={`/club/${club.slug}/info`} />
        </>
      )}
    </main>
  );
}
