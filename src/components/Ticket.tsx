import type { ReactNode } from "react";

/**
 * The booking ticket (Direction A+, approved 13 Dec; the same anatomy as the app's): an emerald stub with the weekday,
 * the day number and the month, two notches on the perforation, then the time and the details on white. The details are
 * passed in, so every payment, refund and cancellation sentence still comes from the booking itself.
 * Server-renderable (no state).
 */

/** "Saturday 19 December" → ["Sat", "19", "Dec"]; anything else is shown whole in the stub's first line. */
export function stubParts(date: string): [string, string, string] {
  const m = date.match(/^([A-Za-z]{3})[A-Za-z]*,?\s+(\d{1,2})\s+([A-Za-z]{3})/);
  return m ? [m[1], m[2], m[3]] : [date, "", ""];
}

function Stub({ date }: { date: string }) {
  const [wd, day, mon] = stubParts(date);
  return (
    <div className="flex w-[84px] shrink-0 flex-col items-center justify-center gap-0.5 bg-turf px-1.5 py-4 text-white" data-testid="ticket-date" aria-hidden="true">
      <span className="text-[12px] font-medium uppercase tracking-[0.08em] text-[#BFD6CD]">{wd}</span>
      {day && <span className="text-[32px] font-semibold leading-none tracking-[-0.02em] tabular-nums">{day}</span>}
      {mon && <span className="text-[12px] font-medium uppercase tracking-[0.08em] text-[#BFD6CD]">{mon}</span>}
    </div>
  );
}

const Notches = () => (
  <span aria-hidden="true" data-testid="ticket-perforation">
    <span className="absolute start-[73px] top-[-11px] h-[22px] w-[22px] rounded-full bg-paper" />
    <span className="absolute bottom-[-11px] start-[73px] h-[22px] w-[22px] rounded-full bg-paper" />
  </span>
);

/** The booking page's ticket: stub and time, then the rows (club, court, status or cancellation, payment). */
export function Ticket({ date, start, end, sport, children, label }: {
  date: string; start: string; end?: string | null; sport?: string | null; children: ReactNode; label?: string;
}) {
  return (
    <section className="overflow-hidden rounded-[18px] border border-grid bg-white shadow-[var(--shadow-float)]" aria-label={label ?? `${date}, ${start}${end ? ` to ${end}` : ""}`} data-testid="ticket">
      <div className="relative flex">
        <Stub date={date} />
        <Notches />
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 px-5 py-4">
          <span className="sr-only">{date}</span>
          <div className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
            <span className="text-[28px] font-semibold leading-tight tracking-[-0.015em]" data-testid="ticket-start">{start}</span>
            {end ? <span className="text-[20px] font-medium leading-tight text-muted" data-testid="ticket-end">to&nbsp;{end}</span> : null}
          </div>
          {sport ? <span className="self-start rounded-[7px] border border-turf-soft-2 bg-turf-soft px-2 py-0.5 text-[12px] font-medium text-turf-ink" data-testid="ticket-sport">{sport}</span> : null}
        </div>
      </div>
      <div className="border-t border-grid px-5 py-1">{children}</div>
    </section>
  );
}

/** A compact ticket for lists and Home (the next booking): stub, time, title · club, and the status pill. */
export function TicketCard({ date, time, title, sub, pill, pillClass, logo }: {
  date: string; time: string; title: string; sub?: string | null; pill?: string | null; pillClass?: string; logo?: ReactNode;
}) {
  return (
    <div className="relative flex overflow-hidden rounded-[18px] border border-grid bg-white shadow-[var(--shadow-float)]" data-testid="ticket-card">
      <Stub date={date} />
      <Notches />
      <div className="flex min-w-0 flex-1 items-start gap-3 px-4 py-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="sr-only">{date}</span>
          <span className="text-[20px] font-semibold leading-tight tracking-[-0.015em] tabular-nums">{time}</span>
          <span className="line-clamp-2 text-[15px] text-muted">{title}</span>
          {sub ? <span className="text-[13px] text-muted">{sub}</span> : null}
          {pill ? <span className={`mt-1 self-start rounded-[7px] px-2 py-0.5 text-[12px] font-semibold ${pillClass ?? "bg-turf-soft text-turf-ink"}`}>{pill}</span> : null}
        </div>
        {logo}
      </div>
    </div>
  );
}

export function TicketRow({ label, value, note, danger = false, last = false }: { label: string; value: string; note?: string | null; danger?: boolean; last?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-3 py-3 text-sm ${last ? "" : "border-b border-grid"}`}>
      <span className="text-muted">{label}</span>
      <span className="flex min-w-0 flex-col items-end text-end">
        {danger
          ? <span className="rounded-[7px] bg-[#FDECEA] px-2.5 py-1 text-[13px] font-semibold uppercase tracking-[0.04em] text-danger" data-testid="status-badge">{value}</span>
          : <span className="font-semibold text-ink">{value}</span>}
        {note ? <span className="text-xs text-muted">{note}</span> : null}
      </span>
    </div>
  );
}
