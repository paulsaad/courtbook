import Link from "next/link";
import PortalShell, { Card, Empty, Problem } from "@/components/club/PortalShell";
import { can, portalContext } from "@/lib/club/portal";

type Readiness = { item: string; ok: boolean; detail: string | null };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Courts, hours and prices at a glance, with what is missing before the club can take bookings (club_readiness). */
export default async function SetupPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { club, clubs, supabase } = await portalContext(slug);
  if (!can(club.rank, "setup")) return <PortalShell club={club} clubs={clubs} active="setup" title="Courts, hours & prices"><Empty title="Set-up is for managers and owners" /></PortalShell>;
  const [clubRes, courtsRes, pricesRes, readyRes, sportsRes] = await Promise.all([
    supabase.from("clubs").select("open_time, close_time, slot_minutes, min_booking_minutes, max_booking_minutes, booking_window_days, cancel_cutoff_hours, payment_mode").eq("id", club.club_id).single(),
    supabase.from("courts").select("id, name, sport, surface, sort, active").eq("club_id", club.club_id).order("sort"),
    supabase.from("price_rules").select("court_id, weekday_mask, start_time, end_time, price_usd, label").eq("club_id", club.club_id).order("start_time"),
    supabase.rpc("club_readiness", { p_club: club.club_id }),
    supabase.from("sports").select("code, name_en"),
  ]);
  if (clubRes.error || courtsRes.error) return <PortalShell club={club} clubs={clubs} active="setup" title="Courts, hours & prices"><Problem what="the set-up" /></PortalShell>;
  const c = clubRes.data as { open_time: string; close_time: string; slot_minutes: number; min_booking_minutes: number; max_booking_minutes: number; booking_window_days: number; cancel_cutoff_hours: number; payment_mode: string };
  const courts = (courtsRes.data ?? []) as { id: string; name: string; sport: string; surface: string | null; active: boolean }[];
  const prices = (pricesRes.data ?? []) as { court_id: string | null; weekday_mask: number; start_time: string; end_time: string; price_usd: number; label: string | null }[];
  const ready = (readyRes.data ?? []) as Readiness[];
  const sportName = new Map(((sportsRes.data ?? []) as { code: string; name_en: string }[]).map((s) => [s.code, s.name_en]));
  const missing = ready.filter((r) => !r.ok);
  const courtName = new Map(courts.map((k) => [k.id, k.name]));
  const days = (m: number) => m === 127 ? "Every day" : DAYS.filter((_, i) => m & (1 << i)).join(", ");
  return (
    <PortalShell club={club} clubs={clubs} active="setup" title="Courts, hours & prices"
      actions={<Link href={`/staff/${slug}/settings`} className="inline-flex min-h-11 items-center rounded-xl bg-turf px-4 text-sm font-semibold text-white">Edit settings</Link>}>
      <div className="space-y-5">
        <Card title={missing.length ? `Before this club can take bookings (${missing.length} to do)` : "Ready to take bookings"}>
          {ready.length === 0 ? <p className="text-sm text-muted">Readiness could not be checked.</p> : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {ready.map((r) => (
                <li key={r.item} className="flex items-start gap-2 text-sm">
                  <span aria-hidden className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs font-bold ${r.ok ? "bg-turf text-white" : "border-2 border-sand text-sand-deep"}`}>{r.ok ? "✓" : "!"}</span>
                  <span><span className="font-medium">{r.item}</span>{r.detail && <span className="block text-muted">{r.detail}</span>}<span className="sr-only">{r.ok ? " (done)" : " (to do)"}</span></span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div className="grid gap-5 lg:grid-cols-2">
          <Card title="Hours and booking rules">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-muted">Open</dt><dd className="font-semibold">{c.open_time.slice(0, 5)}–{c.close_time.slice(0, 5)}</dd></div>
              <div><dt className="text-muted">Time grid</dt><dd className="font-semibold">every {c.slot_minutes} min</dd></div>
              <div><dt className="text-muted">Booking length</dt><dd className="font-semibold">{c.min_booking_minutes}–{c.max_booking_minutes} min</dd></div>
              <div><dt className="text-muted">Players book up to</dt><dd className="font-semibold">{c.booking_window_days} days ahead</dd></div>
              <div><dt className="text-muted">Free cancellation until</dt><dd className="font-semibold">{c.cancel_cutoff_hours} h before</dd></div>
              <div><dt className="text-muted">Payment</dt><dd className="font-semibold">{c.payment_mode === "at_desk" ? "At the club" : c.payment_mode === "fee_online" ? "Fee online, court at the club" : "Simulated (demo)"}</dd></div>
            </dl>
          </Card>
          <Card title={`Prices (${prices.length})`}>
            {prices.length === 0 ? <Empty title="No prices yet">A club needs a price for every opening hour before it can take bookings.</Empty> : (
              <table className="w-full text-sm"><thead><tr className="text-left text-muted"><th className="py-1 font-medium">When</th><th className="font-medium">Days</th><th className="font-medium">Courts</th><th className="text-right font-medium">Per hour</th></tr></thead>
                <tbody>{prices.map((p, i) => (
                  <tr key={i} className="border-t border-grid/60"><td className="py-1.5 tabular-nums">{p.start_time.slice(0, 5)}–{p.end_time.slice(0, 5)}{p.label && <span className="ml-1 text-muted">({p.label})</span>}</td><td>{days(p.weekday_mask)}</td><td>{p.court_id ? courtName.get(p.court_id) ?? "-" : "All"}</td><td className="text-right tabular-nums">${Number(p.price_usd).toFixed(2)}</td></tr>
                ))}</tbody></table>
            )}
          </Card>
        </div>
        <Card title={`Courts (${courts.filter((k) => k.active).length} active)`}>
          {courts.length === 0 ? <Empty title="No courts yet" /> : (
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {courts.map((k) => (
                <li key={k.id} className={`rounded-xl border p-3 text-sm ${k.active ? "border-grid" : "border-dashed border-grid text-muted"}`}>
                  <p className="truncate font-semibold" title={k.name}>{k.name}</p>
                  <p className="text-muted">{sportName.get(k.sport) ?? k.sport}{k.surface ? ` · ${k.surface}` : ""}{k.active ? "" : " · not in use"}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </PortalShell>
  );
}
