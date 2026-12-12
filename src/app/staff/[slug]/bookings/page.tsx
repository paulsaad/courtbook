import { phoneMatches } from "@/lib/club/phone";
import Link from "next/link";
import { redirect } from "next/navigation";
import { privateSearch } from "../privateSearch";
import { readPrivate } from "../privateState";
import PortalShell, { Card, Empty, Problem } from "@/components/club/PortalShell";
import { findSearchable } from "@/lib/club/findQuery";
import { money, portalContext } from "@/lib/club/portal";
import { bookingDate, dayBounds, hhmm, nextDayStart, prettyDate, shiftDate, todayIn } from "@/lib/time";

type Desk = { id: string; court_id: string; player_id: string | null; guest_name: string | null; guest_phone: string | null; start_at: string; end_at: string;
  status: string; source: string; price_usd: number | null };
type Cancelled = { id: string; court_id: string; guest_name: string | null; start_at: string; end_at: string; cancelled_at: string };

const STATUS: Record<string, string> = { confirmed: "Confirmed", pending: "Being paid", no_show: "No-show", cancelled: "Cancelled" };

export default async function BookingsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ date?: string; days?: string; status?: string; court?: string; q?: string; all?: string; from?: string; to?: string; page?: string }> }) {
  const { slug } = await params; const sp = await searchParams;
  // Paul's P2: the name-or-phone search never stays in the address; an old link carrying one opens the same page without it
  if (sp.q !== undefined) {
    const keep = new URLSearchParams(Object.entries({ date: sp.date, days: sp.days, status: sp.status, court: sp.court }).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== ""));
    redirect(`/staff/${slug}/bookings${keep.size ? `?${keep}` : ""}`);
  }
  const { club, clubs, supabase, userId } = await portalContext(slug);
  const from = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : todayIn(club.timezone);
  const days = [1, 7, 14].includes(Number(sp.days)) ? Number(sp.days) : 1;
  const to = shiftDate(from, days - 1);
  const { dayStart } = dayBounds(from, club.timezone);
  const end = nextDayStart(to, club.timezone).toISOString();
  const status = ["confirmed", "pending", "no_show", "cancelled"].includes(sp.status ?? "") ? sp.status! : "";
  const q = (await readPrivate("bookings", { supabase, userId, club })).q.trim().toLowerCase().slice(0, 60);
  // R1: Find on every date (the last 93 days and everything ahead), from the database, this club only
  const searchable = findSearchable(q);
  if (sp.all === "1" && searchable) {
    const ymd = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
    const page = Math.max(1, Math.min(1000, Math.floor(Number(sp.page)) || 1));
    return FindEveryDate({ slug, q, from, club, clubs, supabase, range: { from: ymd(sp.from), to: ymd(sp.to) }, page });
  }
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
  if (q) rows = rows.filter((r) => r.who.toLowerCase().includes(q) || phoneMatches(r.phone, q));
  rows.sort((a, b) => a.start.localeCompare(b.start) || a.court.localeCompare(b.court));
  const link = (o: Record<string, string | number | null>) => `/staff/${slug}/bookings?${new URLSearchParams(Object.entries({ date: from, days, status: status || null, court: sp.court ?? null, ...o }).filter(([, v]) => v !== null && v !== "").map(([k, v]) => [k, String(v)]))}`;
  const counts = { all: desk.length + canc.length, confirmed: desk.filter((b) => b.status === "confirmed").length };
  return (
    <PortalShell club={club} clubs={clubs} active="bookings" title="Bookings" subtitle={days === 1 ? prettyDate(from) : `${prettyDate(from)} – ${prettyDate(to)}`}
      actions={<div className="flex items-center gap-1">
        <Link href={link({ date: shiftDate(from, -days) })} aria-label="Earlier" className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-3">‹</Link>
        <Link href={link({ date: todayIn(club.timezone) })} className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-3 text-sm font-semibold">Today</Link>
        <Link href={link({ date: shiftDate(from, days) })} aria-label="Later" className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-3">›</Link>
        <Link href={`/staff/${slug}?date=${from}`} className="ml-2 inline-flex min-h-11 items-center rounded-xl bg-turf px-4 text-sm font-semibold text-white">Open in calendar</Link>
      </div>}>
      <form action={privateSearch} className="mb-4 flex flex-wrap items-end gap-2" aria-label="Filters">
        <input type="hidden" name="slug" value={slug} /><input type="hidden" name="area" value="bookings" />
        <input type="hidden" name="date" value={from} />
        <label className="text-sm">Show<select name="days" defaultValue={String(days)} className="ml-2 h-10 rounded-lg border border-grid bg-white px-2"><option value="1">1 day</option><option value="7">7 days</option><option value="14">14 days</option></select></label>
        <label className="text-sm">Status<select name="status" defaultValue={status} className="ml-2 h-10 rounded-lg border border-grid bg-white px-2"><option value="">All</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="text-sm">Court<select name="court" defaultValue={sp.court ?? ""} className="ml-2 h-10 max-w-[12rem] rounded-lg border border-grid bg-white px-2"><option value="">All courts</option>{[...courts].map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        <label className="text-sm"><span className="sr-only">Name or phone</span><input name="q" defaultValue={q} placeholder="Name or phone" className="h-10 w-44 rounded-lg border border-grid px-2" /></label>
        <button name="op" value="search" className="h-10 rounded-lg border border-turf px-3 text-sm font-semibold text-turf">Apply</button>
        {q && <button name="op" value="clear" className="inline-flex h-10 items-center px-1 text-sm underline">Clear search</button>}
        {searchable && <button name="op" value="every" className="inline-flex h-10 items-center text-sm font-semibold text-turf underline">Search every date</button>}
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

type Found = { booking_id: string; court_id: string; court_name: string; start_at: string; end_at: string; status: string; source: string;
  name: string | null; phone: string | null; upcoming: boolean; total_matches: number };
const PAGE = 50;

/** R1: every booking at this club matching a name or phone, on any date (the last 93 days and everything ahead). */
type Ctx = Awaited<ReturnType<typeof portalContext>>;
async function FindEveryDate({ slug, q, from, club, clubs, supabase, range, page }: { slug: string; q: string; from: string; range: { from: string; to: string }; page: number }
  & Pick<Ctx, "club" | "clubs" | "supabase">) {
  // never silently partial: every row carries the total; the page says "x–y of total" and pages through all of them
  const { data, error } = await supabase.rpc("club_find_bookings", { p_club: club.club_id, p_search: q, p_limit: PAGE, p_offset: (page - 1) * PAGE,
    p_from: range.from || null, p_to: range.to || null });
  const title = "Bookings";
  if (error) return <PortalShell club={club} clubs={clubs} active="bookings" title={title}><Problem what="the search" /></PortalShell>;
  const rows = (data ?? []) as Found[];
  const total = rows[0]?.total_matches ?? 0, first = (page - 1) * PAGE + 1, last = (page - 1) * PAGE + rows.length;
  const href = (p: number) => `/staff/${slug}/bookings?${new URLSearchParams({ all: "1", ...(range.from ? { from: range.from } : {}), ...(range.to ? { to: range.to } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;
  const where = range.from || range.to ? `${range.from ? prettyDate(range.from) : "93 days ago"} to ${range.to ? prettyDate(range.to) : "everything ahead"}` : "the last 93 days and everything ahead";
  const ahead = rows.filter((r) => r.upcoming), past = rows.filter((r) => !r.upcoming);
  const list = (items: Found[], label: string) => items.length > 0 && (
    <section aria-label={label} className="mb-4">
      <h2 className="mb-2 text-sm font-semibold text-muted">{label}</h2>
      <Card>
        <ul className="divide-y divide-grid">
          {items.map((r) => {
            const day = bookingDate(r.start_at, club.timezone);
            return (
              <li key={r.booking_id} className="grid gap-1 py-2.5 text-sm sm:grid-cols-[12rem_10rem_1fr_auto] sm:items-center sm:gap-3">
                <span className="tabular-nums">{prettyDate(day)} · {hhmm(r.start_at, club.timezone)}–{hhmm(r.end_at, club.timezone)}</span>
                <span className="truncate font-medium" title={r.court_name}>{r.court_name}</span>
                <span className="min-w-0 truncate">{r.name ?? "Player"}{r.phone && <span className="text-muted"> · {r.phone}</span>}<span className="ml-2 text-xs text-muted">{r.source === "staff" ? "walk-in" : "app"}</span></span>
                <span className="flex items-center gap-2 justify-self-start sm:justify-self-end">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${r.status === "cancelled" ? "bg-cedar-soft text-cedar" : r.status === "pending" ? "bg-draft-soft text-draft" : r.status === "no_show" ? "bg-sand-soft text-sand-deep" : "bg-turf-soft text-turf"}`}>{STATUS[r.status] ?? r.status}</span>
                  <Link href={`/staff/${slug}?date=${day}`} className="inline-flex min-h-11 items-center font-semibold text-turf underline">Open day</Link>
                </span>
              </li>
            );
          })}
        </ul>
      </Card>
    </section>
  );
  return (
    <PortalShell club={club} clubs={clubs} active="bookings" title={title} subtitle={`Every date: "${q}"`}
      actions={<Link href={`/staff/${slug}/bookings?${new URLSearchParams({ date: from })}`} className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-3 text-sm font-semibold">Back to one day</Link>}>
      <form action={privateSearch} className="mb-4 flex flex-wrap items-end gap-2" aria-label="Search every date">
        <input type="hidden" name="slug" value={slug} /><input type="hidden" name="area" value="bookings" /><input type="hidden" name="op" value="every" />
        <input type="hidden" name="date" value={from} />
        <label className="text-sm"><span className="sr-only">Name or phone</span><input name="q" defaultValue={q} placeholder="Name or phone" className="h-10 w-56 rounded-lg border border-grid px-2" /></label>
        <label className="text-sm"><span className="block text-xs text-muted">From (optional)</span><input type="date" name="from" defaultValue={range.from} className="h-10 rounded-lg border border-grid px-2" /></label>
        <label className="text-sm"><span className="block text-xs text-muted">To (optional)</span><input type="date" name="to" defaultValue={range.to} className="h-10 rounded-lg border border-grid px-2" /></label>
        <button className="h-10 rounded-lg border border-turf px-3 text-sm font-semibold text-turf">Search</button>
        <span className="ml-auto text-sm text-muted" aria-live="polite" data-testid="find-count">{total === 0 ? "None found" : `${first}–${last} of ${total}`} · {where}</span>
      </form>
      {rows.length === 0
        ? (page > 1 ? <Empty title="No more matches"><Link href={href(1)} className="font-semibold text-turf underline">Back to the first page</Link></Empty>
                    : <Empty title="No booking matches">Nothing for this name or phone in {where}.</Empty>)
        : <>{list(ahead, "Upcoming")}{list(past, "Earlier")}</>}
      {total > PAGE && (
        <nav aria-label="Pages of results" className="flex items-center gap-3 text-sm">
          {page > 1 && <Link href={href(page - 1)} className="inline-flex min-h-11 items-center font-semibold text-turf underline">Previous {PAGE}</Link>}
          <span className="text-muted">Page {page} of {Math.ceil(total / PAGE)}</span>
          {last < total && <Link href={href(page + 1)} className="inline-flex min-h-11 items-center font-semibold text-turf underline">Next {Math.min(PAGE, total - last)}</Link>}
        </nav>
      )}
    </PortalShell>
  );
}
