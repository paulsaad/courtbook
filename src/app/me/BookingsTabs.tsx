"use client";

import Link from "next/link";
import { useState } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { hhmm } from "@/lib/time";
import { agendaPill, type AgendaRow } from "@/lib/agenda";
import { gameTitle } from "@/lib/noticeText";
import { knownPrice, usdShort } from "@/lib/courtPrice";

/**
 * A court booking's own terms for its agenda line (the app's model, #234 a16c6029; Aux, #199, 5 Dec). The money words
 * come from THE BOOKING'S OWN payment record, never from the club's current mode:
 *  - at_club: no payment record (read successfully), or a fee_only record with a $0 fee: the court is paid at the club;
 *  - fee_only: a fee_only record with a fee above $0 and status "paid": the booking fee was taken online;
 *  - fee_unsettled: a fee_only record with any other status (pending, failed, expired, refund_due, refunded, or one added
 *    later). A record existing is not proof of payment, so nothing is said about the fee;
 *  - online: any other record: paid in the app;
 *  - unknown: the payment records could not be read, so no payment claim at all.
 */
export type CourtPay = "at_club" | "fee_only" | "fee_unsettled" | "online" | "unknown";
export type CourtTerms = { price: number | null; cutoffHours: number; pay: CourtPay };

function Pill({ r }: { r: AgendaRow }) { const [label, cls] = agendaPill(r); return <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${cls}`}>{label}</span>; }

/**
 * The agenda line of an upcoming court booking, word for word as the app (mobile/lib/bookings.ts courtLine):
 *  - at_club: "Pay $30 at the club · free cancellation until Fri 14:00" ("Pay at the club" without a price, never $0);
 *  - fee_only: "Pay $30 at the club · court free to cancel until Fri 14:00 · booking fee not refunded if you cancel"
 *    (the fee IS refunded if the club cancels, so the words name the player's own cancellation);
 *  - fee_unsettled: "Pay $30 at the club · court free to cancel until Fri 14:00" (no claim about the fee);
 *  - online: "Free cancellation until Fri 14:00" (the booking page has the payment record);
 *  - unknown: "Court free to cancel until Fri 14:00", with no claim about paying or refunds.
 *  Past the cutoff: "inside the cancellation cutoff" / "inside the court's cancellation cutoff".
 */
export function courtLine(r: Pick<AgendaRow, "start_at" | "timezone">, t: CourtTerms | undefined, now: number): string | null {
  if (!t) return null;
  const atClub = t.pay === "at_club" || t.pay === "fee_only" || t.pay === "fee_unsettled";
  const price = knownPrice(t.price);
  const pay = atClub ? (price === null ? "Pay at the club" : `Pay ${usdShort(price)} at the club`) : null;
  const cutoff = new Date(new Date(r.start_at).getTime() - t.cutoffHours * 3600_000);
  const until = formatInTimeZone(cutoff, r.timezone, "EEE HH:mm");
  const open = cutoff.getTime() > now;
  const courtOnly = t.pay === "fee_only" || t.pay === "fee_unsettled" || t.pay === "unknown";
  const cancel = courtOnly
    ? (open ? `court free to cancel until ${until}` : "inside the court's cancellation cutoff")
    : (open ? `free cancellation until ${until}` : "inside the cancellation cutoff");
  const line = [pay, cancel, t.pay === "fee_only" ? "booking fee not refunded if you cancel" : null].filter(Boolean).join(" · ");
  return line.charAt(0).toUpperCase() + line.slice(1);
}

function Row({ r, line }: { r: AgendaRow; line?: string | null }) {
  const d = new Date(r.start_at);
  return (
    <Link href={r.kind === "booking" ? `/bookings/${r.id}` : `/matches/${r.id}`} className="card flex gap-3.5 p-3.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-turf lg:gap-5 lg:p-5">
      <span className="flex w-14 shrink-0 flex-col items-center justify-center rounded-[12px] bg-turf py-2 text-white lg:w-16" aria-hidden="true">
        <span className="text-[12px] font-semibold uppercase text-[#BFD6CD]">{formatInTimeZone(d, r.timezone, "EEE")}</span>
        <span className="text-[22px] font-bold leading-none">{formatInTimeZone(d, r.timezone, "d")}</span>
        <span className="text-[12px] font-medium uppercase text-[#BFD6CD]">{formatInTimeZone(d, r.timezone, "MMM")}</span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-start justify-between gap-2">
          <span className="text-[17px] font-bold tabular-nums">{hhmm(r.start_at, r.timezone)}{r.end_at ? `–${hhmm(r.end_at, r.timezone)}` : ""}</span>
          <Pill r={r} />
        </span>
        <span className="line-clamp-2 text-[14px] text-ink">{r.kind === "booking" ? (r.title ?? "Court") : (gameTitle(r.title) ?? "Game")} · {r.club_name}</span>
        {line && <span className="text-[13px] text-muted">{line}</span>}
      </span>
    </Link>
  );
}

/** One chronological agenda (option A, as the app): Upcoming / Past and cancelled, filters All / Courts / Games. */
export default function BookingsTabs({ upcoming, past, terms = {}, now = 0 }: { upcoming: AgendaRow[]; past: AgendaRow[]; terms?: Record<string, CourtTerms>; now?: number }) {   // now: from the server (nowMs)
  const [when, setWhen] = useState<"upcoming" | "past">("upcoming");
  const [kind, setKind] = useState<"all" | "booking" | "match">("all");
  const list = (when === "upcoming" ? upcoming : past).filter((r) => kind === "all" || r.kind === kind);
  const seg = (on: boolean) => `flex-1 rounded-[10px] px-3 py-2 text-[15px] font-semibold ${on ? "bg-white text-ink shadow-[var(--shadow-card)]" : "text-muted"}`;
  const chip = (on: boolean) => `chip ${on ? "chip-on" : ""}`;
  return (
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-3xl flex-col gap-4 p-5 pt-8 lg:gap-6 lg:py-12">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[28px] font-bold tracking-[-0.02em] lg:text-[36px]">Bookings</h1>
        <Link href="/courts" className="rounded-[14px] bg-turf px-4 py-2.5 text-[15px] font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-turf">Book a court</Link>
      </div>
      <div className="flex rounded-[14px] bg-slate-soft p-1" role="group" aria-label="When">
        <button type="button" onClick={() => setWhen("upcoming")} aria-pressed={when === "upcoming"} className={seg(when === "upcoming")}>Upcoming</button>
        <button type="button" onClick={() => setWhen("past")} aria-pressed={when === "past"} className={seg(when === "past")}>Past and cancelled</button>
      </div>
      <div className="flex gap-2" role="group" aria-label="Show">
        <button type="button" onClick={() => setKind("all")} aria-pressed={kind === "all"} className={chip(kind === "all")}>All</button>
        <button type="button" onClick={() => setKind("booking")} aria-pressed={kind === "booking"} className={chip(kind === "booking")}>Courts</button>
        <button type="button" onClick={() => setKind("match")} aria-pressed={kind === "match"} className={chip(kind === "match")}>Games</button>
      </div>
      {list.length === 0 ? (
        <section className="card flex flex-col items-center gap-3 p-8 text-center">
          <p className="text-[17px] font-bold">{when === "upcoming" ? (kind === "match" ? "No games coming up" : kind === "booking" ? "No courts booked" : "Nothing booked yet") : "Nothing here yet"}</p>
          <p className="text-[14px] text-muted">{when === "upcoming" ? "Your courts and games appear here, in date order." : "Past and cancelled bookings and games appear here."}</p>
          {when === "upcoming" && <div className="flex flex-wrap justify-center gap-2.5 pt-1">
            {kind !== "match" && <Link href="/courts" className="btn btn-primary w-auto px-6 py-3 text-[15px]">Book a court</Link>}
            {kind !== "booking" && <Link href="/play" className="btn btn-secondary w-auto px-6 py-3 text-[15px]">Find a game</Link>}
          </div>}
        </section>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((r) => <li key={r.kind + r.id}><Row r={r} line={when === "upcoming" && r.kind === "booking" ? courtLine(r, terms[r.id], now) : null} /></li>)}
        </ul>
      )}
    </main>
  );
}
