"use client";

import Link from "next/link";
import { useState } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { hhmm } from "@/lib/time";
import { agendaPill, type AgendaRow } from "@/lib/agenda";
import { gameTitle } from "@/lib/noticeText";
import { knownPrice, usdShort } from "@/lib/courtPrice";

/** The court's terms: `price` and `fee` are the booking's own (bookings.price_usd, fee_usd); `paid` is what its payment
 *  record says was paid through MatchSlot (none: no payment row, everything at the club; fee_only: only the booking
 *  fee; online: the booking was paid in the app); `cutoffHours` is the club's. */
export type CourtTerms = { price: number | null; fee: number; paid: "none" | "fee_only" | "online"; cutoffHours: number };

function Pill({ r }: { r: AgendaRow }) { const [label, cls] = agendaPill(r); return <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${cls}`}>{label}</span>; }

/**
 * The court line of an upcoming booking, the same rules and words as the app (Aux, #199, 4 Dec, late):
 * - nothing paid through MatchSlot (a desk club, or fee-online with a $0 fee): "Pay $30 at the club · free cancellation
 *   until Fri 14:00"; no price (or 0): "Pay at the club · …", never "$0";
 * - the booking fee paid online (fee_only, fee above 0): the court's cancellation kept apart from the non-refundable fee:
 *   "Pay $30 at the club · court free to cancel until Fri 14:00 · booking fee not refundable";
 * - paid in the app: "Free cancellation until Fri 14:00";
 * Taken from the booking's own payment record, as the booking page, so a club that changed its mode since does not
 * change what this booking says.
 * - past the cutoff: "… · inside the cancellation cutoff" (with a fee: "inside the court's cancellation cutoff · booking
 *   fee not refundable").
 */
export function courtLine(r: AgendaRow, t: CourtTerms | undefined, now: number): string | null {
  if (!t) return null;
  const atClub = t.paid !== "online";
  const feeKept = t.paid === "fee_only" && t.fee > 0;
  const price = knownPrice(t.price);
  const pay = atClub ? (price === null ? "Pay at the club" : `Pay ${usdShort(price)} at the club`) : null;
  const cutoff = new Date(new Date(r.start_at).getTime() - t.cutoffHours * 3600_000);
  const until = formatInTimeZone(cutoff, r.timezone, "EEE HH:mm");
  const open = cutoff.getTime() > now;
  const cancel = feeKept
    ? `${open ? `court free to cancel until ${until}` : "inside the court's cancellation cutoff"} · booking fee not refundable`
    : open ? `free cancellation until ${until}` : "inside the cancellation cutoff";
  return pay ? `${pay} · ${cancel}` : cancel.charAt(0).toUpperCase() + cancel.slice(1);
}

function Row({ r, line }: { r: AgendaRow; line?: string | null }) {
  const d = new Date(r.start_at);
  return (
    <Link href={r.kind === "booking" ? `/bookings/${r.id}` : `/matches/${r.id}`} className="card flex gap-3.5 p-3.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-turf lg:gap-5 lg:p-5">
      <span className="flex w-14 shrink-0 flex-col items-center justify-center rounded-xl bg-night py-2 text-white lg:w-16" aria-hidden="true">
        <span className="text-[11px] font-semibold uppercase text-[#b9d6c7]">{formatInTimeZone(d, r.timezone, "EEE")}</span>
        <span className="text-[22px] font-bold leading-none">{formatInTimeZone(d, r.timezone, "d")}</span>
        <span className="text-[11px] font-medium uppercase text-[#b9d6c7]">{formatInTimeZone(d, r.timezone, "MMM")}</span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-start justify-between gap-2">
          <span className="text-[17px] font-bold tabular-nums">{hhmm(r.start_at, r.timezone)}{r.end_at ? `–${hhmm(r.end_at, r.timezone)}` : ""}</span>
          <Pill r={r} />
        </span>
        <span className="truncate text-[14px] text-ink">{r.kind === "booking" ? (r.title ?? "Court") : (gameTitle(r.title) ?? "Game")} · {r.club_name}</span>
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
