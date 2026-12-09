import Link from "next/link";
import PortalShell, { Card, Empty, Problem } from "@/components/club/PortalShell";
import { money, portalContext } from "@/lib/club/portal";
import { bookingDate, dayBounds, hhmm, nextDayStart, prettyDate, shiftDate, todayIn } from "@/lib/time";

type Desk = { id: string; court_id: string; player_id: string | null; guest_name: string | null; guest_phone: string | null; start_at: string; end_at: string;
  status: string; source: string; price_usd: number | null };
type Cancelled = { id: string; court_id: string; guest_name: string | null; start_at: string; end_at: string; cancelled_at: string };

const STATUS: Record<string, string> = { confirmed: "Confirmed", pending: "Being paid", no_show: "No-show", cancelled: "Cancelled" };

export default async function BookingsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ date?: string; days?: string; status?: string; court?: string; q?: string }> }) {
  const { slug } = await params; const sp = await searchParams;
  const { club, clubs, supabase } = await portalContext(slug);
  const from = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : todayIn(club.timezone);
  const days = [1, 7, 14].includes(Number(sp.days)) ? Number(sp.days) : 1;
  const to = shiftDate(from, days - 1);
  const { dayStart } = dayBounds(from, club.timezone);
  const end = nextDayStart(to, club.timezone).toISOString();
  const status = ["confirmed", "pending", "no_show", "cancelled"].includes(sp.status ?? "") ? sp.status! : "";
  const q = (sp.q ?? "").trim().toLowerCase().slice(0, 60);
  const [courtsRes, deskRes, cancRes] = await Promise.all([
    supabase.from("courts").select("id, name, sport, sort").eq("club_id", club.club_id).eq("active", true).order("sort"),
    supabase.rpc("desk_bookings", { p_club: club.club_id, p_from: dayStart, p_to: end }),
    supabase.rpc("desk_cancelled_bookings", { p_club: club.club_id, p_from: dayStart, p_to: end }),
  ]);
  if (deskRes.error || courtsRes.error) return <PortalShell club={club} clubs={clubs} active="bookings" title="Bookings"><Problem what="the bookings" /></PortalShell>;
  const courts = new Map(((courtsRes.data ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
  const desk = (deskRes.data ?? []) as Desk[];
  const canc = (cancRes.data ?? []) as Cancelled[];
  const ids = desk.map((b) => b.id);
  const contacts = new Map<string, { name: string | null; phone: string | null }>();
  if (ids.length) {
    const { data } = await supabase.rpc("club_booking_contacts", { p_club: club.club_id, p_bookings: ids });
    ((data ?? []) as { booking_id: string; name: string | null; phone: string | null }[]).forEach((c) => contacts.set(c.booking_id, c));
  }
  type Row = { id: string; court: string; start: string; end: string; status: string; source: string; who: string; phone: string | null; price: number | null; when?: string };
  let rows: Row[] = [
    ...desk.map((b) => ({ id: b.id, court: courts.get(b.court_id) ?? "-", start: b.start_at, end: b.end_at, status: b.status, source: b.source,
      who: contacts.get(b.id)?.name ?? b.guest_name ?? "Player", phone: contacts.get(b.id)?.phone ?? b.guest_phone, price: b.price_usd })),
    ...canc.map((b) => ({ id: b.id, court: courts.get(b.court_id) ?? "-", start: b.start_at, end: b.end_at, status: "cancelled", source: "", who: b.guest_name ?? "Player", phone: null, price: null, when: b.cancelled_at })),
  ];
  if (status) rows = rows.filter((r) => r.status === status);
  if (sp.court && courts.has(sp.court)) rows = rows.filter((r) => r.court === courts.get(sp.court!));
  if (q) rows = rows.filter((r) => r.who.toLowerCase().includes(q) || (r.phone ?? "").replace(/\D/g, "").includes(q.replace(/\D/g, "") || "\u0000"));
  rows.sort((a, b) => a.start.localeCompare(b.start) || a.court.localeCompare(b.court));
  const link = (o: Record<string, string | number | null>) => `/staff/${slug}/bookings?${new URLSearchParams(Object.entries({ date: from, days, status: status || null, court: sp.court ?? null, q: q || null, ...o }).filter(([, v]) => v !== null && v !== "").map(([k, v]) => [k, String(v)]))}`;
  const counts = { all: desk.length + canc.length, confirmed: desk.filter((b) => b.status === "confirmed").length };
  return (
    <PortalShell club={club} clubs={clubs} active="bookings" title="Bookings" subtitle={days === 1 ? prettyDate(from) : `${prettyDate(from)} – ${prettyDate(to)}`}
      actions={<div className="flex items-center gap-1">
        <Link href={link({ date: shiftDate(from, -days) })} aria-label="Earlier" className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-3">‹</Link>
        <Link href={link({ date: todayIn(club.timezone) })} className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-3 text-sm font-semibold">Today</Link>
        <Link href={link({ date: shiftDate(from, days) })} aria-label="Later" className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-3">›</Link>
        <Link href={`/staff/${slug}?date=${from}`} className="ml-2 inline-flex min-h-11 items-center rounded-xl bg-turf px-4 text-sm font-semibold text-white">Open in calendar</Link>
      </div>}>
      <form className="mb-4 flex flex-wrap items-end gap-2" aria-label="Filters">
        <input type="hidden" name="date" value={from} />
        <label className="text-sm">Show<select name="days" defaultValue={String(days)} className="ml-2 h-10 rounded-lg border border-grid bg-white px-2"><option value="1">1 day</option><option value="7">7 days</option><option value="14">14 days</option></select></label>
        <label className="text-sm">Status<select name="status" defaultValue={status} className="ml-2 h-10 rounded-lg border border-grid bg-white px-2"><option value="">All</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="text-sm">Court<select name="court" defaultValue={sp.court ?? ""} className="ml-2 h-10 max-w-[12rem] rounded-lg border border-grid bg-white px-2"><option value="">All courts</option>{[...courts].map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        <label className="text-sm"><span className="sr-only">Name or phone</span><input name="q" defaultValue={q} placeholder="Name or phone" className="h-10 w-44 rounded-lg border border-grid px-2" /></label>
        <button className="h-10 rounded-lg border border-turf px-3 text-sm font-semibold text-turf">Apply</button>
        <span className="ml-auto text-sm text-muted">{rows.length} shown · {counts.confirmed} confirmed of {counts.all}</span>
      </form>
      {rows.length === 0 ? <Empty title="No bookings match">Change the days or filters, or add a walk-in from the calendar.</Empty> : (
        <Card>
          <ul className="divide-y divide-grid">
            {rows.map((r) => (
              <li key={r.id + r.status} className="grid gap-1 py-2.5 text-sm sm:grid-cols-[9rem_10rem_1fr_auto] sm:items-center sm:gap-3">
                <span className="tabular-nums">{days > 1 && <span className="text-muted">{prettyDate(bookingDate(r.start, club.timezone))} </span>}{hhmm(r.start, club.timezone)}–{hhmm(r.end, club.timezone)}</span>
                <span className="truncate font-medium" title={r.court}>{r.court}</span>
                <span className="min-w-0 truncate">{r.who}{r.phone && <span className="text-muted"> · {r.phone}</span>}{r.source && <span className="ml-2 text-xs text-muted">{r.source === "staff" ? "walk-in" : "app"}</span>}</span>
                <span className="flex items-center gap-2 justify-self-start sm:justify-self-end">
                  {r.price != null && <span className="tabular-nums text-muted">{money(Math.round(r.price * 100))}</span>}
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${r.status === "cancelled" ? "bg-cedar-soft text-cedar" : r.status === "pending" ? "bg-draft-soft text-draft" : r.status === "no_show" ? "bg-sand-soft text-sand-deep" : "bg-turf-soft text-turf"}`}>{STATUS[r.status] ?? r.status}</span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </PortalShell>
  );
}
