import Link from "next/link";
import PortalShell, { Card, Empty, Problem, Stat } from "@/components/club/PortalShell";
import { can, hours, money, pct, portalContext } from "@/lib/club/portal";
import { prettyDate, shiftDate, todayIn } from "@/lib/time";

type Usage = {
  totals: { bookings: number; cancelled: number; no_shows: number; walk_ins: number; app: number; booked_min: number; available_min: number; closed_min: number; occupancy: number | null };
  days: { day: string; ahead: boolean; bookings: number; cancelled: number; booked_min: number; available_min: number; occupancy: number | null }[];
  courts: { court_id: string; name: string; sport: string; bookings: number; booked_min: number; available_min: number; occupancy: number | null }[];
  sports: { sport: string; bookings: number; booked_min: number; available_min: number; occupancy: number | null }[];
  hours: { hour: number; booked_min: number; available_min: number; occupancy: number | null }[];
};
type MoneyDay = { day: string; bookings_played: number; no_shows: number; cancelled: number; earned_cents: number; cash_received_cents: number;
  card_received_cents: number; waived_cents: number; outstanding_cents: number; refunds_at_club_cents: number };

const PRESETS = [["7", "Last 7 days"], ["30", "Last 30 days"], ["next7", "Next 7 days"]] as const;

export default async function ReportsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ range?: string; court?: string; sport?: string }> }) {
  const { slug } = await params; const sp = await searchParams;
  const { club, clubs, supabase } = await portalContext(slug);
  const today = todayIn(club.timezone);
  const range = PRESETS.some(([k]) => k === sp.range) ? sp.range! : "7";
  const [from, to] = range === "next7" ? [today, shiftDate(today, 6)] : [shiftDate(today, -(Number(range) - 1)), today];
  const court = sp.court && /^[0-9a-f-]{36}$/.test(sp.court) ? sp.court : null;
  const sport = sp.sport && /^[a-z_]{2,20}$/.test(sp.sport) ? sp.sport : null;
  if (!can(club.rank, "reports")) {
    return <PortalShell club={club} clubs={clubs} active="reports" title="Reports"><Empty title="Reports are for managers and owners" /></PortalShell>;
  }
  const [{ data, error }, money90, totalsRes] = await Promise.all([
    supabase.rpc("club_usage_report", { p_club: club.club_id, p_from: from, p_to: to, p_court: court, p_sport: sport }),
    // money: owners for any range; managers today and yesterday (the database refuses the rest: shown as such)
    range === "next7" ? Promise.resolve({ data: null, error: null }) : supabase.rpc("club_period_report", { p_club: club.club_id, p_from: from, p_to: to }),
    // the period's totals, from the database (the app shows the same numbers; never added up here)
    range === "next7" ? Promise.resolve({ data: null, error: null }) : supabase.rpc("club_period_totals", { p_club: club.club_id, p_from: from, p_to: to }),
  ]);
  const tot = ((totalsRes.data ?? []) as MoneyDay[])[0] ?? null;
  const u = data as Usage | null;
  const m = (money90.data ?? null) as MoneyDay[] | null;
  const q = (o: Record<string, string | null>) => `/staff/${slug}/reports?${new URLSearchParams(Object.entries({ range, court, sport, ...o }).filter(([, v]) => v) as [string, string][])}`;
  const maxH = Math.max(1, ...(u?.hours ?? []).map((h) => Number(h.occupancy ?? 0)));
  return (
    <PortalShell club={club} clubs={clubs} active="reports" title="Reports" subtitle={`${prettyDate(from)} – ${prettyDate(to)}${range === "next7" ? " · reservations ahead, not played time" : ""}`}
      actions={<a href={`/staff/${slug}/reports/csv?from=${from}&to=${to}`} className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-4 text-sm font-semibold">Download CSV</a>}>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Period">
        {PRESETS.map(([k, label]) => (
          <Link key={k} href={q({ range: k })} aria-current={k === range ? "true" : undefined}
            className={`inline-flex min-h-10 items-center rounded-full border px-3 text-sm ${k === range ? "border-turf bg-turf font-semibold text-white" : "border-grid bg-white"}`}>{label}</Link>
        ))}
        {u && u.sports.length > 1 && (<>
          <span className="mx-1 self-center text-sm text-muted">Sport:</span>
          <Link href={q({ sport: null })} className={`inline-flex min-h-10 items-center rounded-full border px-3 text-sm ${!sport ? "border-turf font-semibold" : "border-grid bg-white"}`}>All</Link>
          {u.sports.map((s) => <Link key={s.sport} href={q({ sport: s.sport, court: null })} className={`inline-flex min-h-10 items-center rounded-full border px-3 text-sm capitalize ${sport === s.sport ? "border-turf font-semibold" : "border-grid bg-white"}`}>{s.sport.replace("_", " ")}</Link>)}
        </>)}
      </div>
      {error || !u ? <Problem what="the report" /> : (
        <div className="space-y-5">
          <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Totals">
            <Stat label="Court time booked" value={pct(u.totals.occupancy)} note={`${hours(u.totals.booked_min)} of ${hours(u.totals.available_min)} open`} tone="good" />
            <Stat label="Bookings" value={u.totals.bookings} note={`${u.totals.walk_ins} walk-in · ${u.totals.app} app`} />
            <Stat label="Cancelled" value={u.totals.cancelled} note={u.totals.bookings + u.totals.cancelled > 0 ? `${Math.round(100 * u.totals.cancelled / (u.totals.bookings + u.totals.cancelled))}% of bookings made` : undefined} />
            <Stat label="No-shows" value={u.totals.no_shows} note={`closures took ${hours(u.totals.closed_min)}`} />
          </section>

          <Card title="By day" aside={<span className="text-muted">court time booked</span>}>
            <div className="flex h-40 items-end gap-1" role="img" aria-label="Court time booked per day">
              {u.days.map((d) => (
                <div key={d.day} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${d.day}: ${pct(d.occupancy)} (${d.bookings} bookings)`}>
                  <div className={`w-full rounded-t ${d.ahead ? "bg-turf/40" : "bg-turf"}`} style={{ height: `${Math.round(Number(d.occupancy ?? 0) * 100)}%` }} />
                </div>
              ))}
            </div>
            <div className="mt-1 flex justify-between text-xs text-muted"><span>{prettyDate(from)}</span><span>{prettyDate(to)}</span></div>
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="By court">
              <table className="w-full text-sm"><thead><tr className="text-left text-muted"><th className="py-1 font-medium">Court</th><th className="text-right font-medium">Bookings</th><th className="text-right font-medium">Booked</th><th className="text-right font-medium">Use</th></tr></thead>
                <tbody>{u.courts.map((c) => (
                  <tr key={c.court_id} className="border-t border-grid/60"><td className="py-1.5"><Link href={q({ court: c.court_id, sport: null })} className="hover:underline">{c.name}</Link></td><td className="text-right tabular-nums">{c.bookings}</td><td className="text-right tabular-nums">{hours(c.booked_min)}</td><td className="text-right tabular-nums">{pct(c.occupancy)}</td></tr>
                ))}</tbody></table>
            </Card>
            <Card title="Busy and quiet hours" aside={<span className="text-muted">share of open court time booked</span>}>
              <ul className="space-y-1">
                {u.hours.map((h) => (
                  <li key={h.hour} className="grid grid-cols-[3.5rem_1fr_3rem] items-center gap-2 text-sm">
                    <span className="tabular-nums text-muted">{String(h.hour).padStart(2, "0")}:00</span>
                    <span className="h-3 rounded bg-slate-soft"><span className="block h-3 rounded bg-turf" style={{ width: `${Math.round(100 * Number(h.occupancy ?? 0) / maxH)}%` }} /></span>
                    <span className="text-right tabular-nums">{pct(h.occupancy)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          <Card title="Money recorded at the desk">
            {range === "next7" ? <p className="text-sm text-muted">Money is reported for days that have passed.</p>
              : money90.error ? <p className="text-sm text-muted">{club.rank >= 3 ? "Couldn't load the money report." : "The money report is shown for the period your role allows (owners: up to 93 days)."}</p>
              : !m || m.length === 0 ? <Empty title="No money recorded" /> : (
                <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Money by day table"><table className="w-full min-w-[560px] text-sm">
                  <thead><tr className="text-left text-muted"><th className="py-1 font-medium">Day</th><th className="text-right font-medium">Played</th><th className="text-right font-medium">Earned</th><th className="text-right font-medium">Cash</th><th className="text-right font-medium">Card</th><th className="text-right font-medium">Waived</th><th className="text-right font-medium">Still owed</th></tr></thead>
                  <tbody>{m.map((d) => (
                    <tr key={d.day} className="border-t border-grid/60"><td className="py-1.5">{prettyDate(d.day)}</td><td className="text-right tabular-nums">{d.bookings_played}</td><td className="text-right tabular-nums">{money(d.earned_cents)}</td><td className="text-right tabular-nums">{money(d.cash_received_cents)}</td><td className="text-right tabular-nums">{money(d.card_received_cents)}</td><td className="text-right tabular-nums">{money(d.waived_cents)}</td><td className={`text-right tabular-nums ${d.outstanding_cents ? "text-sand-deep" : ""}`}>{money(d.outstanding_cents)}</td></tr>
                  ))}</tbody>
                  {tot && <tfoot><tr className="border-t-2 border-grid font-semibold"><td className="py-1.5">Total</td><td className="text-right tabular-nums">{tot.bookings_played}</td><td className="text-right tabular-nums">{money(tot.earned_cents)}</td><td className="text-right tabular-nums">{money(tot.cash_received_cents)}</td><td className="text-right tabular-nums">{money(tot.card_received_cents)}</td><td className="text-right tabular-nums">{money(tot.waived_cents)}</td><td className="text-right tabular-nums">{money(tot.outstanding_cents)}</td></tr></tfoot>}
                </table></div>
              )}
            <p className="mt-2 text-xs text-muted">“Earned” is the court price of bookings played, no-shows and late cancellations of that day, not money received; bookings still to be played are not counted. Cash and card are what was recorded at the desk on that day. Online payments are off.</p>
          </Card>
        </div>
      )}
    </PortalShell>
  );
}
