import PortalShell, { Card, Empty, Problem } from "@/components/club/PortalShell";
import Link from "next/link";
import { redirect } from "next/navigation";
import { privateSearch } from "../privateSearch";
import { readPrivate } from "../privateState";
import { hours, money, portalContext } from "@/lib/club/portal";
import { bookingDate, prettyDate } from "@/lib/time";
import { RemoveGuest } from "./RemoveGuest";

type Customer = { customer_key: string; kind: "player" | "walk_in"; name: string | null; phone: string | null; bookings: number; upcoming: number;
  cancelled: number; no_shows: number; last_visit: string | null; next_visit: string | null; booked_min: number; total_matches?: number };
type Visit = { booking_id: string; court: string; start_at: string; end_at: string; status: string; source: string; attendance: string;
  price_cents: number | null; paid_cents: number | null; outstanding_cents: number | null; refund_due_cents: number | null; upcoming: boolean; total_matches: number; money_hidden?: boolean };
const PAGE = 50, VISITS = 30;
const ATTENDANCE: Record<string, string> = { upcoming: "Upcoming", arrived: "Arrived", no_show: "No-show", cancelled: "Cancelled", not_recorded: "Not recorded" };

export default async function CustomersPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ q?: string; page?: string; c?: string; vp?: string }> }) {
  const { slug } = await params; const { q: legacyQ, page: pageRaw, c: legacyC, vp: vpRaw } = await searchParams;
  // Paul's P2: a name, phone or customer never stays in the address; an old link carrying one opens the clean page
  if (legacyQ !== undefined || legacyC !== undefined) redirect(`/staff/${slug}/customers`);
  const { club, clubs, supabase, userId } = await portalContext(slug);
  const { q: search, c } = await readPrivate("customers", { supabase, userId, club });
  const page = Math.min(Math.max(Number.parseInt(pageRaw ?? "1", 10) || 1, 1), 1000);
  const vp = Math.min(Math.max(Number.parseInt(vpRaw ?? "1", 10) || 1, 1), 1000);
  const { data, error } = await supabase.rpc("club_customers", { p_club: club.club_id, p_search: search || null, p_limit: PAGE, p_offset: (page - 1) * PAGE });
  const rows = (data ?? []) as Customer[];
  const total = Number(rows[0]?.total_matches ?? rows.length);
  const key = c;
  const picked = key ? await supabase.rpc("club_customer_bookings", { p_club: club.club_id, p_customer: key, p_limit: VISITS, p_offset: (vp - 1) * VISITS }) : null;
  const visits = (picked?.data ?? []) as Visit[];
  const visitTotal = Number(visits[0]?.total_matches ?? 0);
  // only page numbers go in the address; the search and the chosen customer are in the private cookie
  const href = (o: Record<string, string | number | null>) => `/staff/${slug}/customers?${new URLSearchParams(Object.entries({ page: page > 1 ? page : null, ...o })
    .filter(([, v]) => v !== null).map(([k, v]) => [k, String(v)])).toString()}`;
  const hidden = (op: string | null) => <><input type="hidden" name="slug" value={slug} /><input type="hidden" name="area" value="customers" />{op && <input type="hidden" name="op" value={op} />}<input type="hidden" name="page" value={page} /></>;
  const who = key ? rows.find((r) => r.customer_key === key) : undefined;
  const day = (t: string | null) => (t ? prettyDate(bookingDate(t, club.timezone)) : "-");
  return (
    <PortalShell club={club} clubs={clubs} active="customers" title="Customers" subtitle="People who booked at this club, in the app or at the desk">
      <form action={privateSearch} className="mb-4 flex flex-wrap gap-2" role="search">
        {hidden(null)}
        <label htmlFor="q" className="sr-only">Search by name or phone</label>
        <input id="q" name="q" defaultValue={search} placeholder="Name or phone" className="h-11 w-full max-w-md rounded-xl border border-grid bg-white px-3" />
        <button name="op" value="search" className="h-11 rounded-xl bg-turf px-4 text-sm font-semibold text-white">Search</button>
        {search && <button name="op" value="clear" className="h-11 px-2 text-sm underline">Clear</button>}
      </form>
      {key && (
        <Card>
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <h2 className="font-semibold">{who?.name ?? "Customer"}{who?.phone ? <span className="ml-2 font-normal text-muted">{who.phone}</span> : null}</h2>
            <form action={privateSearch}>{hidden("close")}<button className="min-h-11 text-sm underline-offset-2 hover:underline">Close</button></form>
          </div>
          {picked?.error ? <Problem what="this customer's bookings" /> : visits.length === 0 ? <p className="text-sm text-muted">No bookings at this club.</p> : (
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="This customer's bookings">
              <table className="w-full min-w-[640px] text-sm">
                <thead><tr className="border-b border-grid text-left text-muted"><th className="py-2 pr-3 font-medium">When</th><th className="pr-3 font-medium">Court</th><th className="pr-3 font-medium">Attendance</th><th className="pr-3 text-right font-medium">Price</th><th className="pr-3 text-right font-medium">Paid</th><th className="text-right font-medium">Still owed</th></tr></thead>
                <tbody>
                  {visits.map((v) => (
                    <tr key={v.booking_id} className="border-b border-grid/60">
                      <td className="py-2 pr-3">{day(v.start_at)}</td>
                      <td className="pr-3">{v.court}</td>
                      <td className="pr-3">{ATTENDANCE[v.attendance] ?? v.attendance}</td>
                      <td className="pr-3 text-right tabular-nums">{money(v.price_cents)}</td>
                      <td className="pr-3 text-right tabular-nums">{v.money_hidden ? <span className="text-xs text-muted">Owner only</span> : money(v.paid_cents)}</td>
                      <td className={`text-right tabular-nums ${v.outstanding_cents ? "font-semibold text-sand-deep" : ""}`}>{v.money_hidden ? <span className="text-xs text-muted">Owner only</span> : money(v.outstanding_cents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {visits.some((v) => v.money_hidden) && <p className="mt-2 text-xs text-muted">Paid and still owed are shown for the last 93 club days. For older ones, contact the club&apos;s owner.</p>}
            </div>
          )}
          {key.startsWith("guest:") && club.rank >= 2 && !picked?.error && (
            <RemoveGuest slug={slug} club={club.club_id}
              visits={visits.filter((v) => !v.upcoming && v.status !== "pending").map((v) => ({ booking_id: v.booking_id, label: `${day(v.start_at)} · ${v.court} · ${ATTENDANCE[v.attendance] ?? v.attendance}` }))} />
          )}
          {visitTotal > VISITS && (
            <nav className="mt-2 flex items-center gap-3 text-sm" aria-label="This customer's bookings pages">
              {vp > 1 && <Link href={href({ vp: vp - 1 })} className="underline-offset-2 hover:underline">Newer</Link>}
              <span className="text-muted">{(vp - 1) * VISITS + 1}–{Math.min(vp * VISITS, visitTotal)} of {visitTotal}</span>
              {vp * VISITS < visitTotal && <Link href={href({ vp: vp + 1 })} className="underline-offset-2 hover:underline">Older</Link>}
            </nav>
          )}
        </Card>
      )}
      {error ? <Problem what="the customers" /> : rows.length === 0 ? <Empty title={search ? "No customer matches" : "No customers yet"}>{search ? "Try part of the name, or at least 3 digits of the phone." : "Customers appear after their first booking."}</Empty> : (
        <Card>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Customers table">
            <table className="w-full min-w-[720px] text-sm">
              <thead><tr className="border-b border-grid text-left text-muted"><th className="py-2 pr-3 font-medium">Customer</th><th className="pr-3 font-medium">Phone</th><th className="pr-3 text-right font-medium">Played</th><th className="pr-3 text-right font-medium">Upcoming</th><th className="pr-3 text-right font-medium">Cancelled</th><th className="pr-3 text-right font-medium">No-shows</th><th className="pr-3 font-medium">Last visit</th><th className="pr-3 font-medium">Next</th><th className="text-right font-medium">Court time</th></tr></thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.customer_key} className="border-b border-grid/60">
                    <td className="py-2 pr-3"><form action={privateSearch} className="inline">{hidden("pick")}<input type="hidden" name="key" value={c.customer_key} /><button className="text-left font-medium underline-offset-2 hover:underline">{c.name ?? "Unnamed"}</button></form> <span className={`ml-1 rounded-full px-1.5 py-0.5 text-xs ${c.kind === "player" ? "bg-turf-soft text-turf" : "bg-sand-soft text-sand-deep"}`}>{c.kind === "player" ? "App" : "Walk-in"}</span></td>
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
          {total > PAGE && (
            <nav className="mt-2 flex items-center gap-3 text-sm" aria-label="Customer pages">
              {page > 1 && <Link href={href({ page: page - 1 })} className="underline-offset-2 hover:underline">Previous</Link>}
              <span className="text-muted">{(page - 1) * PAGE + 1}–{Math.min(page * PAGE, total)} of {total}</span>
              {page * PAGE < total && <Link href={href({ page: page + 1 })} className="underline-offset-2 hover:underline">Next</Link>}
            </nav>
          )}
          <p className="mt-2 text-xs text-muted">Only this club&apos;s bookings are counted. Walk-ins are grouped by the name and phone the desk entered; the same person typed two ways stays two entries.</p>
        </Card>
      )}
    </PortalShell>
  );
}
