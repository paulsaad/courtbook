import PortalShell, { Card, Empty, Problem } from "@/components/club/PortalShell";
import { hours, portalContext } from "@/lib/club/portal";
import { bookingDate, prettyDate } from "@/lib/time";

type Customer = { customer_key: string; kind: "player" | "walk_in"; name: string | null; phone: string | null; bookings: number; upcoming: number;
  cancelled: number; no_shows: number; last_visit: string | null; next_visit: string | null; booked_min: number };

export default async function CustomersPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ q?: string }> }) {
  const { slug } = await params; const { q } = await searchParams;
  const { club, clubs, supabase } = await portalContext(slug);
  const search = (q ?? "").slice(0, 60);
  const { data, error } = await supabase.rpc("club_customers", { p_club: club.club_id, p_search: search || null, p_limit: 100 });
  const rows = (data ?? []) as Customer[];
  const day = (t: string | null) => (t ? prettyDate(bookingDate(t, club.timezone)) : "-");
  return (
    <PortalShell club={club} clubs={clubs} active="customers" title="Customers" subtitle="People who booked at this club, in the app or at the desk">
      <form className="mb-4 flex gap-2" role="search">
        <label htmlFor="q" className="sr-only">Search by name or phone</label>
        <input id="q" name="q" defaultValue={search} placeholder="Name or phone" className="h-11 w-full max-w-md rounded-xl border border-grid bg-white px-3" />
        <button className="h-11 rounded-xl bg-turf px-4 text-sm font-semibold text-white">Search</button>
      </form>
      {error ? <Problem what="the customers" /> : rows.length === 0 ? <Empty title={search ? "No customer matches" : "No customers yet"}>{search ? "Try part of the name, or at least 3 digits of the phone." : "Customers appear after their first booking."}</Empty> : (
        <Card>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Customers table">
            <table className="w-full min-w-[720px] text-sm">
              <thead><tr className="border-b border-grid text-left text-muted"><th className="py-2 pr-3 font-medium">Customer</th><th className="pr-3 font-medium">Phone</th><th className="pr-3 text-right font-medium">Played</th><th className="pr-3 text-right font-medium">Upcoming</th><th className="pr-3 text-right font-medium">Cancelled</th><th className="pr-3 text-right font-medium">No-shows</th><th className="pr-3 font-medium">Last visit</th><th className="pr-3 font-medium">Next</th><th className="text-right font-medium">Court time</th></tr></thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.customer_key} className="border-b border-grid/60">
                    <td className="py-2 pr-3"><span className="font-medium">{c.name ?? "Unnamed"}</span> <span className={`ml-1 rounded-full px-1.5 py-0.5 text-xs ${c.kind === "player" ? "bg-turf-soft text-turf" : "bg-sand-soft text-sand-deep"}`}>{c.kind === "player" ? "App" : "Walk-in"}</span></td>
                    <td className="pr-3 tabular-nums">{c.phone ? <a href={`tel:${c.phone.replace(/\s/g, "")}`} className="underline-offset-2 hover:underline">{c.phone}</a> : "-"}</td>
                    <td className="pr-3 text-right tabular-nums">{c.bookings}</td>
                    <td className="pr-3 text-right tabular-nums">{c.upcoming}</td>
                    <td className="pr-3 text-right tabular-nums">{c.cancelled}</td>
                    <td className={`pr-3 text-right tabular-nums ${c.no_shows ? "font-semibold text-sand-deep" : ""}`}>{c.no_shows}</td>
                    <td className="pr-3">{day(c.last_visit)}</td>
                    <td className="pr-3">{day(c.next_visit)}</td>
                    <td className="text-right tabular-nums">{hours(c.booked_min)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">Only this club&apos;s bookings are counted. Walk-ins are grouped by the name and phone the desk entered.</p>
        </Card>
      )}
    </PortalShell>
  );
}
