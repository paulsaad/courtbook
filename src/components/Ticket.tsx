import type { ReactNode } from "react";

/**
 * A booking or a game, drawn as the app draws it (mobile/components/Ticket.tsx and game/GameHero.tsx, approved
 * 3 Dec): a red top edge, a dark-emerald band with the date and the time set like a scoreboard (the start time large,
 * "to <end>" smaller on its own line, never one line that might not fit), then the details on white.
 * The details are passed in, so every payment, refund and cancellation sentence still comes from the booking itself.
 * Server-renderable (no state).
 */
const RED_ON_DARK = "text-[#F2A0AC]";      // the app's redOnDark: red text on the dark band (7.6:1)
const ON_DARK_MUTED = "text-[#CFE6D8]";

export function Ticket({ date, start, end, sport, children, label }: {
  date: string; start: string; end?: string | null; sport?: string | null; children: ReactNode; label?: string;
}) {
  return (
    <section className="overflow-hidden rounded-[22px] border border-grid bg-white" aria-label={label ?? `${date}, ${start}${end ? ` to ${end}` : ""}`} data-testid="ticket">
      <div className="h-1.5 bg-signature" aria-hidden="true" />
      <div className="bg-night px-5 pb-4 pt-4 text-white">
        <div className="flex items-center justify-between gap-2">
          <span className={`min-w-0 text-sm font-bold uppercase tracking-[0.06em] ${RED_ON_DARK}`} data-testid="ticket-date">{date}</span>
          {sport ? <span className="shrink-0 rounded-full bg-white/10 px-2.5 py-1 text-[13px] font-bold" data-testid="ticket-sport">{sport}</span> : null}
        </div>
        <div className="mt-1 text-[50px] font-bold leading-[54px] tabular-nums" data-testid="ticket-start">{start}</div>
        {end ? <div className={`text-[26px] font-semibold leading-[30px] tabular-nums ${ON_DARK_MUTED}`} data-testid="ticket-end">to&nbsp;{end}</div> : null}
      </div>
      <div className="relative h-0.5" aria-hidden="true" data-testid="ticket-perforation">
        <div className="mx-4 border-t-2 border-dashed border-signature" />
        <span className="absolute -left-[11px] -top-[10px] h-5 w-5 rounded-full border-r border-grid bg-paper" />
        <span className="absolute -right-[11px] -top-[10px] h-5 w-5 rounded-full border-l border-grid bg-paper" />
      </div>
      <div className="px-5 py-1">{children}</div>
    </section>
  );
}

export function TicketRow({ label, value, note, danger = false, last = false }: { label: string; value: string; note?: string | null; danger?: boolean; last?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-3 py-3 text-sm ${last ? "" : "border-b border-[#EEEAE1]"}`}>
      <span className="text-muted">{label}</span>
      <span className="flex min-w-0 flex-col items-end text-right">
        {danger
          ? <span className="rounded-full bg-[#FDECEA] px-2.5 py-1 text-[13px] font-semibold uppercase tracking-[0.04em] text-danger" data-testid="status-badge">{value}</span>
          : <span className="font-semibold text-ink">{value}</span>}
        {note ? <span className="text-xs text-muted">{note}</span> : null}
      </span>
    </div>
  );
}
