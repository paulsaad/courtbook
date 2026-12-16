import { randomUUID } from "node:crypto";
import Link from "next/link";
import PortalShell, { Card, Empty, Problem, Stat } from "@/components/club/PortalShell";
import { can, money, portalContext } from "@/lib/club/portal";
import { bookingDate, hhmm, prettyDate, shiftDate, todayIn } from "@/lib/time";
import { staffCloseErrorText, staffCloseRows } from "@/lib/desk/reception090";
import { CloseDrawer, OpenDrawer, OwnerCloseDrawer, OwnerEntry, RecordedNotice, RecordPayment, VoidEntry } from "./RecordForms";

type Row = { booking_id: string; court: string; start_at: string; end_at: string; status: string; source: string; customer: string | null;
  phone: string | null; price_cents: number; due_cents: number; paid_cents: number; refunded_cents: number; outstanding_cents: number; ledger_rev: number;
  refund_due_cents: number; paid_online: boolean; played: boolean };

export default async function MoneyPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ date?: string; b?: string }> }) {
  const { slug } = await params; const { date: qd, b: qb } = await searchParams;
  const { club, clubs, supabase } = await portalContext(slug, "money");
  const day = qd && /^\d{4}-\d{2}-\d{2}$/.test(qd) ? qd : todayIn(club.timezone);
  const [{ data, error }, { data: sess }, { data: rep }, { data: od }] = await Promise.all([
    supabase.rpc("club_money_day", { p_club: club.club_id, p_day: day }),
    supabase.rpc("my_cash_session", { p_club: club.club_id }),
    can(club.rank, "money_totals") ? supabase.rpc("club_period_report", { p_club: club.club_id, p_from: day, p_to: day }) : Promise.resolve({ data: null }),
    club.rank >= 3 ? supabase.rpc("club_open_drawers", { p_club: club.club_id }) : Promise.resolve({ data: null }),   // D1: the owner's view
  ]);
  // WS6 (14 Dec, draft 0147): end-of-day staff close, read only. The server decides who sees which day (receptionist:
  // own row, today; manager: 93 days; owner: any) and whether the staff rows add up to the club's report.
  const [sc, scCheck] = await Promise.all([
    supabase.rpc("club_staff_close", { p_club: club.club_id, p_day: day }),
    supabase.rpc("club_staff_close_check", { p_club: club.club_id, p_day: day }),
  ]);
  const closeRows = sc.error ? [] : staffCloseRows(sc.data);
  const reconciled = scCheck.error ? null : Boolean((scCheck.data as { reconciled?: boolean } | null)?.reconciled);
  const openDrawers = ((od ?? []) as { session_id: string; opened_by: string; name: string | null; current_member: boolean; opened_at: string; float_cents: number; cash_in_cents: number; expected_cents: number }[])
    .filter((x) => x.session_id !== (((sess ?? []) as { session_id: string }[])[0]?.session_id));
  // D2: a drawer may stay open across midnight; the reminder says so when it was opened before today (club day)
  const openedBeforeToday = (t: string) => bookingDate(t, club.timezone) < todayIn(club.timezone);
  const rows = (data ?? []) as Row[];
  const session = ((sess ?? []) as { session_id: string; opened_at: string; float_cents: number; cash_in_cents: number }[])[0];
  const r = ((rep ?? []) as { cash_received_cents: number; card_received_cents: number; outstanding_cents: number; earned_cents: number; reserved_future_cents: number; waived_cents: number; refunds_at_club_cents: number }[])[0];
  const owing = rows.filter((x) => x.outstanding_cents > 0);
  // WS4 (14 Dec): two different amounts, named differently. "Owed" = a completed booking (played, no-show, late
  // cancellation) not paid in full — the summary card, club_period_report.outstanding_cents. "To collect" = an upcoming
  // booking not paid yet — shown per booking only. Same database figures as before; only the words differ.
  const upcoming = (x: Row) => x.status === "confirmed" && !x.played;
  // campaign III: one booking's money entries (0152 club_booking_ledger), with void and the owner's corrections
  const picked = qb && rows.find((x) => x.booking_id === qb);
  const led = picked ? await supabase.rpc("club_booking_ledger", { p_booking: picked.booking_id, p_limit: 50, p_offset: 0 }) : null;
  const entries = (led?.data ?? []) as { entry_id: number; kind: string; method: string | null; amount_cents: number; recorded_at: string; actor_is_me: boolean; actor_name: string | null;
    reason: string | null; reverses_entry: number | null; reversed_by_entry: number | null; can_void: boolean }[];
  const KIND: Record<string, string> = { payment: "Payment", void: "Void", refund: "Money handed back", waiver: "Waiver", adjustment: "Adjustment", price_change: "Price change" };
  const nav = (d: string) => `/staff/${slug}/money?date=${d}`;
  return (
    <PortalShell club={club} clubs={clubs} active="money" title="Money at the desk" subtitle={`${prettyDate(day)} · what customers paid at the club, and what is still owed`}
      actions={<div className="flex items-center gap-1">
        <Link href={nav(shiftDate(day, -1))} className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-3 text-sm" aria-label="Previous day">‹</Link>
        <Link href={nav(todayIn(club.timezone))} className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-3 text-sm font-semibold">Today</Link>
        <Link href={nav(shiftDate(day, 1))} className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-3 text-sm" aria-label="Next day">›</Link>
      </div>}>
      {error?.message?.startsWith("outside_money_window") ? <Empty title="Shown to the owner only">Money older than the last 93 club days is shown to the owner only. Contact the club&apos;s owner for it.</Empty> : error ? <Problem what="the day's money" /> : (
        <div className="space-y-5">
          {r && (
            <section aria-label="Day totals" className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label="Cash collected" value={money(r.cash_received_cents)} note="recorded this day" />
              <Stat label="Card at the desk" value={money(r.card_received_cents)} note="recorded this day" />
              <Stat label="Owed for completed bookings" value={money(r.outstanding_cents)} tone={r.outstanding_cents > 0 ? "warn" : "good"} note={`played, no-shows and late cancellations of this day, less what was paid; upcoming bookings are not counted here${r.waived_cents ? ` · ${money(r.waived_cents)} waived` : ""}`} />
              <Stat label="Earned" value={money(r.earned_cents)} note={`court price of the completed bookings${r.reserved_future_cents ? ` · upcoming bookings of this day: ${money(r.reserved_future_cents)}, not earned yet` : ""}`} />
            </section>
          )}
          {r && (
            <p data-testid="money-corrections" className="-mt-2 text-xs text-muted">
              Cash and card are after corrections (voided entries subtracted).
              {r.refunds_at_club_cents ? ` Refunds handed back at the club: ${money(r.refunds_at_club_cents)}.` : " No refunds handed back."}
              {r.waived_cents ? ` Waived: ${money(r.waived_cents)}.` : ""} Drawer counts are under “Your cash drawer” and “End of day”.
            </p>
          )}
          {!r && <p className="text-sm text-muted">Day totals are shown to managers and owners. You can record payments below.</p>}

          <Card title="Your cash drawer">
            <RecordedNotice>
            {session
              ? <div className="space-y-2"><p className="text-sm">Open since {openedBeforeToday(session.opened_at) ? `${prettyDate(bookingDate(session.opened_at, club.timezone))}, ` : ""}{hhmm(session.opened_at, club.timezone)} · started with {money(session.float_cents)} · cash recorded since: <b>{money(session.cash_in_cents)}</b></p>
                  <p role="note" className={`text-sm ${openedBeforeToday(session.opened_at) ? "font-semibold text-sand-deep" : "text-muted"}`}>{openedBeforeToday(session.opened_at) ? "This drawer has been open since an earlier day. Count it and close it at the end of your shift." : "Count and close your drawer at the end of your shift."}</p>
                  <CloseDrawer slug={slug} session={session.session_id} expectedCents={session.float_cents + session.cash_in_cents} /></div>
              : <div className="space-y-2"><p className="text-sm text-muted">Cash payments are recorded into your open drawer. Card payments don&apos;t need one.</p><OpenDrawer slug={slug} club={club.club_id} /></div>}
            </RecordedNotice>
          </Card>

          {openDrawers.length > 0 && (
            <Card title={`Other drawers still open (${openDrawers.length})`} aside={<span className="text-muted">owner only</span>}>
              <p className="mb-2 text-sm text-muted">Close a drawer for someone who can&apos;t: count the cash, choose why, and explain any difference. They stay recorded as its cashier. Record only payments, voids and refunds here; cash taken out for change or expenses is a difference to explain, not a payment.</p>
              <ul className="space-y-3">{openDrawers.map((x) => (
                <li key={x.session_id} className="rounded-xl border border-grid p-3">
                  <p className="mb-2 text-sm"><b>{x.name ?? "A former member"}</b>{!x.current_member && " (no longer on the team)"} · open since {prettyDate(bookingDate(x.opened_at, club.timezone))} {hhmm(x.opened_at, club.timezone)} · should hold <b>{money(x.expected_cents)}</b></p>
                  <OwnerCloseDrawer slug={slug} session={x.session_id} expectedCents={x.expected_cents} request={randomUUID()} cashier={x.name ?? "a former member"} />
                </li>))}</ul>
            </Card>
          )}

          <Card title={`Not paid in full (${owing.length})`} aside={<span className="text-muted">owed for completed bookings, to collect for upcoming ones</span>}>
            <RecordedNotice>
            {owing.length === 0 ? <Empty title="Nothing to collect for this day">Every booking of this day has been paid in full, or there are no bookings.</Empty> : (
              <ul className="divide-y divide-grid">
                {owing.map((x) => (
                  <li key={x.booking_id} className="grid gap-2 py-3 md:grid-cols-[1fr_auto] md:items-center">
                    <div className="min-w-0 text-sm">
                      <p className="font-semibold">{x.customer ?? "Unnamed"} <span className="font-normal text-muted">· {x.court} · {hhmm(x.start_at, club.timezone)}–{hhmm(x.end_at, club.timezone)}</span></p>
                      <p className="text-muted">
                        {x.status === "no_show" ? "No-show" : x.status === "cancelled" ? "Cancelled late (inside the cut-off)" : x.played ? "Played" : "Not played yet"}
                        {" · "}price {money(x.due_cents)}{x.paid_cents ? ` · paid ${money(x.paid_cents)}` : ""} · <b className="text-sand-deep">{upcoming(x) ? "to collect" : "owes"} {money(x.outstanding_cents)}</b>
                      </p>
                    </div>
                    <RecordPayment slug={slug} booking={x.booking_id} outstandingCents={x.outstanding_cents} ledgerRev={x.ledger_rev} label={`${x.customer ?? "booking"} ${hhmm(x.start_at, club.timezone)}`} request={randomUUID()} />
                  </li>
                ))}
              </ul>
            )}
            </RecordedNotice>
          </Card>

          {picked && (
            <Card title={`Money entries: ${picked.customer ?? "booking"} ${hhmm(picked.start_at, club.timezone)}`} aside={<Link href={nav(day)} className="text-sm underline-offset-2 hover:underline">Close</Link>}>
              <RecordedNotice>
              {led?.error ? <Problem what="this booking's entries" /> : entries.length === 0 ? <p className="text-sm text-muted">Nothing recorded for this booking.</p> : (
                <ul className="divide-y divide-grid text-sm">
                  {entries.map((e) => (
                    <li key={e.entry_id} className="grid gap-1 py-2">
                      <p><b>{KIND[e.kind] ?? e.kind}</b>{e.method ? ` (${e.method})` : ""} · <span className="tabular-nums">{money(e.amount_cents)}</span> · {hhmm(e.recorded_at, club.timezone)} · {e.actor_is_me ? "you" : e.actor_name ?? "another staff member"}
                        {e.reversed_by_entry ? " · voided" : ""}{e.reverses_entry ? ` · voids #${e.reverses_entry}` : ""}</p>
                      {e.reason && <p className="text-muted">Reason: {e.reason}</p>}
                      {e.can_void && <VoidEntry slug={slug} entry={e.entry_id} request={randomUUID()} label={`payment of ${money(e.amount_cents)}`} />}
                    </li>
                  ))}
                </ul>
              )}
              </RecordedNotice>
              {club.rank >= 3 && <div className="mt-3 border-t border-grid pt-3"><p className="mb-2 text-sm font-semibold">Owner correction</p>
                <OwnerEntry slug={slug} booking={picked.booking_id} request={randomUUID()} refundDueCents={picked.refund_due_cents} outstandingCents={picked.outstanding_cents} /></div>}
            </Card>
          )}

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
                        <td className="pr-3"><Link href={`${nav(day)}&b=${x.booking_id}`} className="underline-offset-2 hover:underline" aria-label={`Money entries for ${x.customer ?? "this booking"}`}>{x.customer ?? "-"}</Link></td>
                        <td className="pr-3">{x.status === "no_show" ? "No-show" : x.status === "cancelled" ? "Cancelled" : x.played ? "Played" : "Booked"}{x.paid_online ? " · paid online" : ""}</td>
                        <td className="pr-3 text-right tabular-nums">{money(x.due_cents)}</td>
                        <td className="pr-3 text-right tabular-nums">{money(x.paid_cents - x.refunded_cents)}</td>
                        <td className={`text-right tabular-nums ${x.outstanding_cents > 0 ? "font-semibold text-sand-deep" : x.refund_due_cents > 0 ? "font-semibold text-cedar" : ""}`}>
                          {x.outstanding_cents > 0 ? `${upcoming(x) ? "to collect" : "owes"} ${money(x.outstanding_cents)}` : x.refund_due_cents > 0 ? `refund ${money(x.refund_due_cents)}` : "settled"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <Card title="End of day: by staff member">
            <div data-testid="staff-close" className="space-y-3">
              <p className="text-xs text-muted">Club day {prettyDate(day)} ({club.timezone}). Amounts as recorded at the club; online payments are not here.</p>
              {reconciled !== null && (
                <p role={reconciled ? undefined : "alert"} className={`text-sm font-semibold ${reconciled ? "text-turf" : "text-danger"}`}>
                  {reconciled ? "✓ The staff rows add up to the club's report for this day." : "! The staff rows do NOT add up to the club's report for this day. Tell the owner."}
                </p>
              )}
              {sc.error ? <p className="text-sm">{staffCloseErrorText(sc.error.message)}</p>
                : closeRows.length === 0 ? <p className="text-sm text-muted">No money was recorded by anyone this day.</p>
                : closeRows.map((x) => (
                  <section key={x.profile_id ?? "none"} aria-label={x.name ?? "No recorded person"} className="rounded-xl border border-grid p-3">
                    <h3 className="text-sm font-semibold">{x.name ?? "No recorded person"}{x.role ? ` · ${x.role}` : ""}{x.current_member ? "" : " · no longer at the club"}</h3>
                    <dl className="mt-1 grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 text-sm tabular-nums">
                      <dt>Cash taken</dt><dd className="text-right">{money(x.cash_cents)}</dd>
                      <dt>Card taken</dt><dd className="text-right">{money(x.card_cents)}</dd>
                      {x.voids_cents !== 0 && <><dt>Corrections (voids)</dt><dd className="text-right">{money(x.voids_cents)}</dd></>}
                      {x.refunds_cents !== 0 && <><dt>Refunds given{x.refunds_cash_cents ? ` (cash ${money(x.refunds_cash_cents)})` : ""}</dt><dd className="text-right">{money(x.refunds_cents)}</dd></>}
                      {x.waivers_cents !== 0 && <><dt>Waived</dt><dd className="text-right">{money(x.waivers_cents)}</dd></>}
                      {x.adjustments_cents !== 0 && <><dt>Adjustments</dt><dd className="text-right">{money(x.adjustments_cents)}</dd></>}
                      <dt>Entries</dt><dd className="text-right">{x.entries}</dd>
                      <dt>Drawers{x.drawers_open ? ` (${x.drawers_open} still open)` : ""}</dt><dd className="text-right">{x.drawers}</dd>
                      {x.drawers > 0 && <><dt>Starting float</dt><dd className="text-right">{money(x.float_cents)}</dd></>}
                      {x.expected_cents !== null && <><dt>Cash expected in the drawer</dt><dd className="text-right">{money(x.expected_cents)}</dd></>}
                      {x.counted_cents !== null ? <><dt>Cash counted at close</dt><dd className="text-right">{money(x.counted_cents)}</dd></>
                        : x.drawers_open > 0 ? <><dt>Cash counted</dt><dd className="text-right">not closed yet</dd></> : null}
                      {x.difference_cents !== null && <><dt>Difference</dt><dd className={`text-right ${x.difference_cents !== 0 ? "font-semibold text-danger" : ""}`}>{x.difference_cents > 0 ? "+" : ""}{money(x.difference_cents)}</dd></>}
                    </dl>
                    {x.difference_notes && <p className="mt-1 text-sm text-muted">Explanation: {x.difference_notes}</p>}
                  </section>
                ))}
            </div>
          </Card>
          <p className="text-xs text-muted">Definitions: “owes” is the court price of a completed booking (played, a no-show, or cancelled inside the cut-off) less what was recorded here; the summary card adds these up. “To collect” is the same for a booking that has not been played yet: it is not counted as owed until the booking time has passed. Cancelled before the cut-off owes nothing. MatchSlot&apos;s fee is never collected at the desk. Recording a payment never charges a card or starts an online payment.</p>
        </div>
      )}
    </PortalShell>
  );
}
