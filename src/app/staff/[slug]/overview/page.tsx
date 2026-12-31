import Link from "next/link";
import PortalShell, { Card, Empty, Problem, Stat } from "@/components/club/PortalShell";
import { can, money, pct, portalContext } from "@/lib/club/portal";
import { bookingDate, hhmm, prettyDate } from "@/lib/time";
import { hoursLine } from "@/lib/club/hours";

type Overview = {
  day: string; as_of: string; open_time: string; close_time: string; is_open_now: boolean; timezone: string;
  hours_today?: { open: string; close: string }[];   // 0143 days (several intervals; [] = closed); absent before WS10
  courts_active: number; free_now: number; occupied_now: number; closed_now: number; closures_today: number; upcoming_7d: number;
  today: { confirmed: number; walk_ins: number; app: number; being_paid: number; cancelled: number; no_shows: number; still_to_come: number };
  occupancy_today: { booked_min: number; available_min: number; ratio: number | null };
  recent: { booking_id: string; event: "booked" | "cancelled"; at: string; start_at: string; court: string; source: string; status: string; customer: string | null }[];
  money: { state: "not_permitted" | "not_recorded" | "recorded"; cash_cents?: number; card_cents?: number; refunded_cents?: number; outstanding_today_cents?: number };
};

export default async function OverviewPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await portalContext(slug);
  const { club, clubs, supabase } = ctx;
  const { data, error } = await supabase.rpc("club_overview", { p_club: club.club_id });
  const o = data as Overview | null;
  const today = o ? prettyDate(o.day) : "";
  return (
    <PortalShell club={club} clubs={clubs} active="overview" title="Overview"
      subtitle={o ? `${today} · ${hoursLine(o)}${o.is_open_now ? " · open now" : " · closed now"}` : undefined}
      actions={<>
        <Link href={`/staff/${slug}`} className="inline-flex min-h-11 items-center rounded-xl bg-turf px-4 text-sm font-semibold text-white">New walk-in</Link>
        <Link href={`/staff/${slug}/customers`} className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-4 text-sm font-semibold">Find a customer</Link>
        {can(club.rank, "money_record") && <Link href={`/staff/${slug}/money`} className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-4 text-sm font-semibold">Record a payment</Link>}
      </>}>
      {error || !o ? <Problem what="the overview" /> : (
        <div className="space-y-5">
          <section aria-label="Courts right now" className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {o.is_open_now
              ? <Stat label="Courts free now" value={`${o.free_now} of ${o.courts_active}`} tone="good" note="not booked, not closed" />
              : <Stat label="Courts free now" value="Club closed" note={`outside opening hours · ${o.courts_active} court${o.courts_active === 1 ? "" : "s"}`} />}
            <Stat label="Being played now" value={o.occupied_now} note="confirmed bookings in progress" />
            <Stat label="Courts under a closure now" value={o.closed_now} tone={o.closed_now ? "warn" : "plain"} note={`${o.closures_today} closure${o.closures_today === 1 ? "" : "s"} today`} />
            <Stat label="Booked today" value={pct(o.occupancy_today.ratio)} note={`${Math.round(o.occupancy_today.booked_min / 60)} of ${Math.round(o.occupancy_today.available_min / 60)} court hours`} />
          </section>

          <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
            <Card title="Today's bookings" aside={<Link href={`/staff/${slug}/bookings`} className="font-medium text-turf underline-offset-2 hover:underline">All bookings</Link>}>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
                <Fig k="Confirmed" v={o.today.confirmed} />
                <Fig k="Still to come" v={o.today.still_to_come} />
                <Fig k="Walk-ins (desk)" v={o.today.walk_ins} />
                <Fig k="In the app" v={o.today.app} />
                <Fig k="Being paid now" v={o.today.being_paid} />
                <Fig k="Cancelled" v={o.today.cancelled} />
                <Fig k="No-shows" v={o.today.no_shows} />
                <Fig k="Next 7 days" v={o.upcoming_7d} />
              </dl>
              <OccupancyBar booked={o.occupancy_today.booked_min} available={o.occupancy_today.available_min} />
            </Card>

            <Card title="Money today" aside={can(club.rank, "money_record") ? <Link href={`/staff/${slug}/money`} className="font-medium text-turf underline-offset-2 hover:underline">Open Money</Link> : null}>
              {o.money.state === "not_permitted" && <p className="text-sm text-muted">Money figures are shown to managers and owners.</p>}
              {o.money.state === "not_recorded" && (
                <div className="text-sm">
                  <p className="font-semibold">Not recorded in MatchSlot</p>
                  <p className="mt-1 text-muted">This club has not recorded any payment at the desk yet, so MatchSlot shows no collected or outstanding amounts. Nothing is estimated from bookings.</p>
                </div>
              )}
              {o.money.state === "recorded" && (
                <dl className="grid grid-cols-2 gap-4">
                  <Fig k="Cash collected" v={money(o.money.cash_cents)} />
                  <Fig k="Card at the desk" v={money(o.money.card_cents)} />
                  <Fig k="Owed: played and no-shows today" v={money(o.money.outstanding_today_cents)} warn={(o.money.outstanding_today_cents ?? 0) > 0} />
                  <Fig k="Refunded at the desk" v={money(o.money.refunded_cents)} />
                </dl>
              )}
              <p className="mt-3 text-xs text-muted">Recorded at the desk only. Online payments are off.</p>
            </Card>
          </div>

          <Card title="Recent activity" aside={<span className="text-muted">last 2 days</span>}>
            {o.recent.length === 0 ? <Empty title="Nothing yet">New bookings and cancellations appear here.</Empty> : (
              <ul className="divide-y divide-grid">
                {o.recent.map((r) => (
                  <li key={r.booking_id + r.event} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
                    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${r.event === "cancelled" ? "bg-cedar-soft text-[#A51C20]" : "bg-turf-soft text-turf"}`}>
                      {r.event === "cancelled" ? "Cancelled" : r.source === "staff" ? "Walk-in" : "App booking"}
                    </span>
                    <span className="font-medium">{r.customer ?? "Unnamed"}</span>
                    <span>{r.court}</span>
                    <span className="text-muted">{prettyDate(bookingDate(r.start_at, o.timezone))} {hhmm(r.start_at, o.timezone)}</span>
                    <span className="ms-auto text-xs text-muted">{r.event === "cancelled" ? "cancelled" : "made"}{bookingDate(r.at, o.timezone) === bookingDate(o.as_of, o.timezone) ? "" : ` ${prettyDate(bookingDate(r.at, o.timezone))}`} {hhmm(r.at, o.timezone)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <p className="text-xs text-muted">As of {hhmm(o.as_of, o.timezone)}. Figures are the database&apos;s own (draft 0142): the website and the app show the same numbers.</p>
        </div>
      )}
    </PortalShell>
  );
}

function Fig({ k, v, warn }: { k: string; v: React.ReactNode; warn?: boolean }) {
  return (
    <div>
      <dt className="text-sm text-muted">{k}</dt>
      <dd className={`text-xl font-bold tabular-nums ${warn ? "text-sand-deep" : ""}`}>{v}</dd>
    </div>
  );
}

function OccupancyBar({ booked, available }: { booked: number; available: number }) {
  const p = available > 0 ? Math.min(100, Math.round((booked / available) * 100)) : 0;
  return (
    <div className="mt-4">
      <div className="flex justify-between text-xs text-muted"><span>Court time booked today</span><span>{available > 0 ? `${p}%` : "no open court time"}</span></div>
      <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-soft" role="img" aria-label={`${p}% of today's open court time is booked`}>
        <div className="h-full rounded-full bg-turf" style={{ width: `${p}%` }} />
      </div>
    </div>
  );
}
