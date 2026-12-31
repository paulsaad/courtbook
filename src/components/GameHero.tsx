import { formatInTimeZone } from "date-fns-tz";
import type { MatchRow } from "./MatchBoard";
import { fitLabel, rangeLabel } from "@/lib/levels";
import { codeLabel } from "@/lib/labels";
import { hhmm } from "@/lib/time";
import { SeenZone } from "@/components/seen/Seen";
import { SportIcon } from "@/components/SportIcon";

/** The same status words as the game lists (MatchCard): open spots, full, cancelled, court cancelled, private. */
export function gameStatusLabel(m: Pick<MatchRow, "status" | "closed_reason" | "players_needed" | "joined">): string {
  const spots = Math.max(0, m.players_needed - m.joined);
  if (m.status === "open") return spots === 0 ? "Full" : `${spots} spot${spots === 1 ? "" : "s"} left`;
  if (m.status === "cancelled") return "Cancelled";
  return m.closed_reason === "full" ? "Full" : m.closed_reason === "no_court" ? "Court cancelled" : "Private";
}
export const NO_COURT = "No court booked through MatchSlot";   // the app's wording (P1): never implies a reservation

/** A game's header (Direction A+, the same parts as the app's GameHero): sport, date, time, club, court, level range,
 *  one status pill (how many spots are left), then who organises, your status, the level fit and the note. */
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
  // Direction A+ (approved 13 Dec): one white card. A sport tile, the date and the time (start and "to <end>"), the club
  // and the court; the level range, how many minutes, and one status pill; who organises, your status, fit and note.
  return (
    <section className="card overflow-hidden" aria-label={`${sport}, ${formatInTimeZone(new Date(m.start_at), tz, "EEEE d MMMM, HH:mm")}, ${status}`} data-testid="game-hero">
      <Zone on={seen} zones={["court"]} className="flex flex-col gap-3 p-4 lg:p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-turf-soft text-turf"><SportIcon sport={m.sport} size={26} /></span>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold uppercase tracking-[0.06em] text-turf">{sport} · {formatInTimeZone(new Date(m.start_at), tz, "EEE d MMM")}</div>
            <div className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
              <span className="text-[28px] font-semibold leading-tight tracking-[-0.015em]" data-testid="game-hero-start">{hhmm(m.start_at, tz)}</span>
              {m.end_at ? <span className="text-[18px] font-medium text-muted" data-testid="game-hero-end">to&nbsp;{hhmm(m.end_at, tz)}</span> : null}
              {minutes ? <span className="text-[14px] text-muted">· {minutes}&nbsp;min</span> : null}
            </div>
            <div className="mt-0.5 text-[15px] font-medium">{m.club_name}</div>
            <div className="text-sm text-muted" data-testid="game-court">{m.court_name ? `${m.court_name} · Booked through MatchSlot` : NO_COURT}</div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-[7px] border border-turf-soft-2 bg-turf-soft px-2 py-0.5 text-[12px] font-medium text-turf-ink">{rangeLabel(m.level_min, m.level_max, m.level_legacy)}</span>
          <Zone on={seen && m.status === "cancelled"} zones={["cancelled"]} as="span" className={`rounded-[7px] border px-2 py-0.5 text-[12px] font-semibold ${m.status === "cancelled" ? "border-[#F5C9CB] bg-cedar-soft text-[#A51C20]" : "border-grid bg-surface-2 text-ink"}`} testId="game-status">{status}</Zone>
          {m.join_mode === "approval" ? <span className="rounded-[7px] border border-grid bg-surface-2 px-2 py-0.5 text-[12px] font-medium text-muted">Organiser approves</span> : null}
        </div>
      </Zone>
      <div className="flex flex-col gap-1 border-t border-grid p-4 text-sm">
        <Zone on={seen && !m.i_organize && m.my_status === "accepted"} zones={["status:accepted"]} className="text-muted">By {m.organizer_name ?? "player"}{m.i_organize ? " (you)" : m.my_status === "accepted" ? " · you're in" : m.my_status === "pending" ? " · requested" : ""}{m.i_organize && m.pending > 0 ? ` · ${m.pending} waiting` : ""}</Zone>
        {fit && <div className={`text-xs ${fit.tone === "ok" ? "text-turf" : fit.tone === "warn" ? "text-sand-deep" : "text-muted"}`}>{fit.text}</div>}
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
