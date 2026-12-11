import { formatInTimeZone } from "date-fns-tz";
import type { MatchRow } from "./MatchBoard";
import { fitLabel, rangeLabel } from "@/lib/levels";
import { codeLabel } from "@/lib/labels";
import { hhmm } from "@/lib/time";
import { SeenZone } from "@/components/seen/Seen";

/** The same status words as the game lists (MatchCard): open spots, full, cancelled, court cancelled, private. */
export function gameStatusLabel(m: Pick<MatchRow, "status" | "closed_reason" | "players_needed" | "joined">): string {
  const spots = Math.max(0, m.players_needed - m.joined);
  if (m.status === "open") return spots === 0 ? "Full" : `${spots} spot${spots === 1 ? "" : "s"} left`;
  if (m.status === "cancelled") return "Cancelled";
  return m.closed_reason === "full" ? "Full" : m.closed_reason === "no_court" ? "Court cancelled" : "Private";
}
export const NO_COURT = "No court booked through MatchSlot";   // the app's wording (P1): never implies a reservation

/**
 * A game's header, as the app's GameHero (approved 3 Dec): dark emerald with a red top edge; the sport and date;
 * the start time large and "to <end>" smaller on the line below; one status pill (how many spots are left); then the
 * club and the court. Who organises, your status, the level fit and the note follow on white, as before.
 */
/**
 * `seen` (the game page only, 0.8.0 read rules §7 review, 7 Dec): the parts that SHOW a notice's content become read
 * zones, each only while it shows that content: the dark block (time, court) is "court"; its status pill is
 * "cancelled" only for a cancelled game; the "you're in" line is "status:accepted" only while the player is in.
 * Anywhere else GameHero renders exactly as before.
 */
export function GameHero({ m, tz, sportName, seen = false }: { m: MatchRow; tz: string; sportName?: string | null; seen?: boolean }) {
  const sport = sportName?.trim() || codeLabel(m.sport);
  const minutes = m.end_at ? Math.round((new Date(m.end_at).getTime() - new Date(m.start_at).getTime()) / 60000) : null;
  const status = gameStatusLabel(m);
  const fit = !m.i_organize && m.level_min != null ? fitLabel(m.my_level, m.level_min, m.level_max) : null;
  return (
    <section className="card overflow-hidden" aria-label={`${sport}, ${formatInTimeZone(new Date(m.start_at), tz, "EEEE d MMMM, HH:mm")}, ${status}`} data-testid="game-hero">
      <div className="h-1 bg-signature" aria-hidden="true" />
      <Zone on={seen} zones={["court"]} className="flex flex-col gap-2 bg-night p-5 text-white">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <span className="min-w-0 text-[13px] font-bold uppercase tracking-[0.06em] text-[#F2A0AC]">{sport} · {formatInTimeZone(new Date(m.start_at), tz, "EEE d MMM")}</span>
          <span className="rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-xs font-bold uppercase tracking-[0.05em]">{rangeLabel(m.level_min, m.level_max, m.level_legacy)}</span>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
          <div>
            <div className="text-[38px] font-bold leading-[44px] tabular-nums" data-testid="game-hero-start">{hhmm(m.start_at, tz)}</div>
            {m.end_at ? <div className="text-[22px] font-semibold leading-7 tabular-nums text-[#CFE6D8]" data-testid="game-hero-end">to&nbsp;{hhmm(m.end_at, tz)}</div> : null}
          </div>
          {minutes ? <span className="text-lg font-semibold uppercase text-[#CFE6D8]">{minutes}&nbsp;min</span> : null}
        </div>
        <Zone on={seen && m.status === "cancelled"} zones={["cancelled"]} as="span" className="self-start rounded-[10px] border border-white/20 bg-white/15 px-2.5 py-1 text-sm font-semibold" testId="game-status">{status}</Zone>
        <div className="my-1 h-px bg-white/15" aria-hidden="true" />
        <div className="text-[15px] font-semibold">{m.club_name}</div>
        <div className={`text-sm ${m.court_name ? "text-white" : "text-[#CFE6D8]"}`} data-testid="game-court">{m.court_name ? `${m.court_name} · Booked through MatchSlot` : NO_COURT}</div>
      </Zone>
      <div className="flex flex-col gap-1 p-4 text-sm">
        <Zone on={seen && !m.i_organize && m.my_status === "accepted"} zones={["status:accepted"]} className="text-muted">By {m.organizer_name ?? "player"}{m.i_organize ? " (you)" : m.my_status === "accepted" ? " · you're in" : m.my_status === "pending" ? " · requested" : ""}{m.i_organize && m.pending > 0 ? ` · ${m.pending} waiting` : ""}</Zone>
        {fit && <div className={`text-xs ${fit.tone === "ok" ? "text-turf" : fit.tone === "warn" ? "text-sand" : "text-muted"}`}>{fit.text}</div>}
        {m.note && <p className="mt-1">{m.note}</p>}
      </div>
    </section>
  );
}

/** A read zone when `on`, otherwise the plain element (same tag, class and test id), so the layout never changes. */
function Zone({ on, zones, as = "div", className, testId, children }: { on: boolean; zones: string[]; as?: "div" | "span"; className: string; testId?: string; children: React.ReactNode }) {
  if (on) return <SeenZone zones={zones} as={as} className={className} label={false} testId={testId}>{children}</SeenZone>;
  const Tag = as;
  return <Tag className={className} data-testid={testId}>{children}</Tag>;
}
