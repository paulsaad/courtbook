import Link from "next/link";
import { redirect } from "next/navigation";
import PortalShell, { Problem } from "@/components/club/PortalShell";
import { portalContext } from "@/lib/club/portal";
import { viewerTag } from "@/lib/club/viewer";
import { BookingsView, type Row } from "./BookingsView";
import { dayBounds, nextDayStart, prettyDate, shiftDate, todayIn } from "@/lib/time";

type Desk = { id: string; court_id: string; player_id: string | null; guest_name: string | null; guest_phone: string | null; start_at: string; end_at: string;
  status: string; source: string; price_usd: number | null };
type Cancelled = { id: string; court_id: string; guest_name: string | null; start_at: string; end_at: string; cancelled_at: string };

const STATUS: Record<string, string> = { confirmed: "Confirmed", pending: "Being paid", no_show: "No-show", cancelled: "Cancelled" };

export default async function BookingsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ date?: string; days?: string; status?: string; court?: string; q?: string; all?: string; from?: string; to?: string; page?: string }> }) {
  const { slug } = await params; const sp = await searchParams;
  // Paul's P2: a name-or-phone search never stays in the address; an old link carrying one (or the old every-date
  // address) opens the same page without it
  if (sp.q !== undefined || sp.all !== undefined || sp.from !== undefined || sp.to !== undefined || sp.page !== undefined) {
    const keep = new URLSearchParams(Object.entries({ date: sp.date, days: sp.days, status: sp.status, court: sp.court }).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== ""));
    redirect(`/staff/${slug}/bookings${keep.size ? `?${keep}` : ""}`);
  }
  const { club, clubs, supabase, userId } = await portalContext(slug, "bookings");
  const from = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : todayIn(club.timezone);
  const days = [1, 7, 14].includes(Number(sp.days)) ? Number(sp.days) : 1;
  const to = shiftDate(from, days - 1);
  const { dayStart } = dayBounds(from, club.timezone);
  const end = nextDayStart(to, club.timezone).toISOString();
  const status = ["confirmed", "pending", "no_show", "cancelled"].includes(sp.status ?? "") ? sp.status! : "";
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
  let rows: Row[] = [
    ...desk.map((b) => ({ id: b.id, court: courts.get(b.court_id) ?? "-", start: b.start_at, end: b.end_at, status: b.status, source: b.source,
      who: contacts.get(b.id)?.name ?? b.guest_name ?? "Player", phone: contacts.get(b.id)?.phone ?? b.guest_phone, price: b.price_usd })),
    ...canc.map((b) => ({ id: b.id, court: courts.get(b.court_id) ?? "-", start: b.start_at, end: b.end_at, status: "cancelled", source: "", who: b.guest_name ?? "Player", phone: null, price: null, when: b.cancelled_at })),
  ];
  if (status) rows = rows.filter((r) => r.status === status);
  if (sp.court && courts.has(sp.court)) rows = rows.filter((r) => r.court === courts.get(sp.court!));
  rows.sort((a, b) => a.start.localeCompare(b.start) || a.court.localeCompare(b.court));
  const link = (o: Record<string, string | number | null>) => `/staff/${slug}/bookings?${new URLSearchParams(Object.entries({ date: from, days, status: status || null, court: sp.court ?? null, ...o }).filter(([, v]) => v !== null && v !== "").map(([k, v]) => [k, String(v)]))}`;
  const counts = { all: desk.length + canc.length, confirmed: desk.filter((b) => b.status === "confirmed").length };
  return (
    <PortalShell club={club} clubs={clubs} active="bookings" title="Bookings" subtitle={days === 1 ? prettyDate(from) : `${prettyDate(from)} – ${prettyDate(to)}`}
      actions={<div className="flex flex-wrap items-center gap-1">
        <Link href={link({ date: shiftDate(from, -days) })} aria-label="Earlier" className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-3">‹</Link>
        <Link href={link({ date: todayIn(club.timezone) })} className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-3 text-sm font-semibold">Today</Link>
        <Link href={link({ date: shiftDate(from, days) })} aria-label="Later" className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-3">›</Link>
        <Link href={`/staff/${slug}?date=${from}`} className="ml-2 inline-flex min-h-11 items-center rounded-xl bg-turf px-4 text-sm font-semibold text-white">Open in calendar</Link>
      </div>}>
      {/* the filters name nobody: an ordinary GET form; the name-or-phone search is BookingsView's (memory only) */}
      <form method="get" className="mb-2 flex flex-wrap items-end gap-2" aria-label="Filters">
        <input type="hidden" name="date" value={from} />
        <label className="text-sm">Show<select name="days" defaultValue={String(days)} className="ml-2 h-10 rounded-lg border border-grid bg-white px-2"><option value="1">1 day</option><option value="7">7 days</option><option value="14">14 days</option></select></label>
        <label className="text-sm">Status<select name="status" defaultValue={status} className="ml-2 h-10 rounded-lg border border-grid bg-white px-2"><option value="">All</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="text-sm">Court<select name="court" defaultValue={sp.court ?? ""} className="ml-2 h-10 max-w-[12rem] rounded-lg border border-grid bg-white px-2"><option value="">All courts</option>{[...courts].map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        <button className="h-10 rounded-lg border border-turf px-3 text-sm font-semibold text-turf">Apply</button>
      </form>
      <BookingsView key={`${club.club_id}:${club.role}:${viewerTag(userId)}:${from}:${days}`} slug={slug} timezone={club.timezone} rank={club.rank} viewer={viewerTag(userId)} rows={rows} days={days} counts={counts} />
    </PortalShell>
  );
}

