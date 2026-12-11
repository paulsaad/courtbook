import { randomUUID } from "node:crypto";
import Link from "next/link";
import PortalShell, { Card, Empty, Problem, Stat } from "@/components/club/PortalShell";
import { can, money, portalContext } from "@/lib/club/portal";
import { hhmm, prettyDate, shiftDate, todayIn } from "@/lib/time";
import { OpenDrawer, RecordedNotice, RecordPayment } from "./RecordForms";

type Row = { booking_id: string; court: string; start_at: string; end_at: string; status: string; source: string; customer: string | null;
  phone: string | null; price_cents: number; due_cents: number; paid_cents: number; refunded_cents: number; outstanding_cents: number; ledger_rev: number;
  refund_due_cents: number; paid_online: boolean; played: boolean };

export default async function MoneyPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ date?: string }> }) {
  const { slug } = await params; const { date: qd } = await searchParams;
  const { club, clubs, supabase } = await portalContext(slug);
  const day = qd && /^\d{4}-\d{2}-\d{2}$/.test(qd) ? qd : todayIn(club.timezone);
  const [{ data, error }, { data: sess }, { data: rep }] = await Promise.all([
    supabase.rpc("club_money_day", { p_club: club.club_id, p_day: day }),
    supabase.rpc("my_cash_session", { p_club: club.club_id }),
    can(club.rank, "money_totals") ? supabase.rpc("club_period_report", { p_club: club.club_id, p_from: day, p_to: day }) : Promise.resolve({ data: null }),
  ]);
  const rows = (data ?? []) as Row[];
  const session = ((sess ?? []) as { session_id: string; opened_at: string; float_cents: number; cash_in_cents: number }[])[0];
  const r = ((rep ?? []) as { cash_received_cents: number; card_received_cents: number; outstanding_cents: number; earned_cents: number; reserved_future_cents: number; waived_cents: number; refunds_at_club_cents: number }[])[0];
  const owing = rows.filter((x) => x.outstanding_cents > 0);
  const nav = (d: string) => `/staff/${slug}/money?date=${d}`;
  return (
    <PortalShell club={club} clubs={clubs} active="money" title="Money at the desk" subtitle={`${prettyDate(day)} · what customers paid at the club, and what is still owed`}
      actions={<div className="flex items-center gap-1">
        <Link href={nav(shiftDate(day, -1))} className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-3 text-sm" aria-label="Previous day">‹</Link>
        <Link href={nav(todayIn(club.timezone))} className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-3 text-sm font-semibold">Today</Link>
        <Link href={nav(shiftDate(day, 1))} className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-3 text-sm" aria-label="Next day">›</Link>
      </div>}>
      {error ? <Problem what="the day's money" /> : (
        <div className="space-y-5">
          {r && (
            <section aria-label="Day totals" className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label="Cash collected" value={money(r.cash_received_cents)} note="recorded this day" />
              <Stat label="Card at the desk" value={money(r.card_received_cents)} note="recorded this day" />
              <Stat label="Still owed" value={money(r.outstanding_cents)} tone={r.outstanding_cents > 0 ? "warn" : "good"} note={`of this day's played, no-show and late-cancelled bookings${r.waived_cents ? ` · ${money(r.waived_cents)} waived` : ""}`} />
              <Stat label="Earned" value={money(r.earned_cents)} note={`court price of bookings played, no-shows, late cancellations${r.reserved_future_cents ? ` · ${money(r.reserved_future_cents)} still to be played` : ""}`} />
            </section>
          )}
          {!r && <p className="text-sm text-muted">Day totals are shown to managers and owners. You can record payments below.</p>}

          <Card title="Your cash drawer">
            {session
              ? <p className="text-sm">Open since {hhmm(session.opened_at, club.timezone)} · started with {money(session.float_cents)} · cash recorded since: <b>{money(session.cash_in_cents)}</b></p>
              : <div className="space-y-2"><p className="text-sm text-muted">Cash payments are recorded into your open drawer. Card payments don&apos;t need one.</p><OpenDrawer slug={slug} club={club.club_id} /></div>}
          </Card>

          <Card title={`Still owed (${owing.length})`} aside={<span className="text-muted">record what the customer pays</span>}>
            <RecordedNotice>
            {owing.length === 0 ? <Empty title="Nothing owed for this day">Every booking that owes something here has been paid, or there are no bookings.</Empty> : (
              <ul className="divide-y divide-grid">
                {owing.map((x) => (
                  <li key={x.booking_id} className="grid gap-2 py-3 md:grid-cols-[1fr_auto] md:items-center">
                    <div className="min-w-0 text-sm">
                      <p className="font-semibold">{x.customer ?? "Unnamed"} <span className="font-normal text-muted">· {x.court} · {hhmm(x.start_at, club.timezone)}–{hhmm(x.end_at, club.timezone)}</span></p>
                      <p className="text-muted">
                        {x.status === "no_show" ? "No-show" : x.status === "cancelled" ? "Cancelled late (inside the cut-off)" : x.played ? "Played" : "Not played yet"}
                        {" · "}price {money(x.due_cents)}{x.paid_cents ? ` · paid ${money(x.paid_cents)}` : ""} · <b className="text-sand-deep">owes {money(x.outstanding_cents)}</b>
                      </p>
                    </div>
                    <RecordPayment slug={slug} booking={x.booking_id} outstandingCents={x.outstanding_cents} ledgerRev={x.ledger_rev} label={`${x.customer ?? "booking"} ${hhmm(x.start_at, club.timezone)}`} request={randomUUID()} />
                  </li>
                ))}
              </ul>
            )}
            </RecordedNotice>
          </Card>

          <Card title="All bookings this day">
            {rows.length === 0 ? <Empty title="No bookings" /> : (
              <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Every booking of the day">
                <table className="w-full min-w-[640px] text-sm">
                  <thead><tr className="border-b border-grid text-left text-muted"><th className="py-2 pr-3 font-medium">Time</th><th className="pr-3 font-medium">Court</th><th className="pr-3 font-medium">Customer</th><th className="pr-3 font-medium">Status</th><th className="pr-3 text-right font-medium">Owes</th><th className="pr-3 text-right font-medium">Paid</th><th className="text-right font-medium">Balance</th></tr></thead>
                  <tbody>
                    {rows.map((x) => (
                      <tr key={x.booking_id} className="border-b border-grid/60">
                        <td className="py-2 pr-3 tabular-nums">{hhmm(x.start_at, club.timezone)}–{hhmm(x.end_at, club.timezone)}</td>
                        <td className="pr-3">{x.court}</td>
                        <td className="pr-3">{x.customer ?? "-"}</td>
                        <td className="pr-3">{x.status === "no_show" ? "No-show" : x.status === "cancelled" ? "Cancelled" : x.played ? "Played" : "Booked"}{x.paid_online ? " · paid online" : ""}</td>
                        <td className="pr-3 text-right tabular-nums">{money(x.due_cents)}</td>
                        <td className="pr-3 text-right tabular-nums">{money(x.paid_cents - x.refunded_cents)}</td>
                        <td className={`text-right tabular-nums ${x.outstanding_cents > 0 ? "font-semibold text-sand-deep" : x.refund_due_cents > 0 ? "font-semibold text-cedar" : ""}`}>
                          {x.outstanding_cents > 0 ? `owes ${money(x.outstanding_cents)}` : x.refund_due_cents > 0 ? `refund ${money(x.refund_due_cents)}` : "settled"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <p className="text-xs text-muted">Definitions: “owes” is the court price for a booking that is played, a no-show or cancelled inside the cut-off, less what was recorded here. Cancelled before the cut-off owes nothing. MatchSlot&apos;s fee is never collected at the desk. Recording a payment never charges a card or starts an online payment.</p>
        </div>
      )}
    </PortalShell>
  );
}
