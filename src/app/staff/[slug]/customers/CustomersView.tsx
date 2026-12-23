"use client";
/** Paul's P2 (12 Dec; review of #441, final): the customer search and the chosen customer live only in this page's
 *  memory. Nothing is written to the address, a cookie or the browser's storage; a reload, a sign-out, another account
 *  or another club starts empty, and every request re-checks the caller's current membership (actions.ts).
 *  Review of #441 at 84c9c0d6 (useAccessGuard): the controls follow the rank of the LATEST answer; another account,
 *  a lost membership or a changed rank wipes what is shown, also with no click (on return to the tab, a back/forward
 *  restore, every minute); a late or overlapping answer is dropped. */
import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { Card, Empty, Problem } from "@/components/club/Bits";
import { hours, money } from "@/lib/club/format";
import { bookingDate, prettyDate } from "@/lib/time";
import { customerVisits, searchCustomers, type Answer, type Customer, type Visit } from "./actions";
import { RemoveGuest } from "./RemoveGuest";
import { GuardNotice, useAccessGuard } from "../useAccessGuard";

const PAGE = 50, VISITS = 30;
const ATTENDANCE: Record<string, string> = { upcoming: "Upcoming", arrived: "Arrived", no_show: "No-show", cancelled: "Cancelled", not_recorded: "Not recorded" };
type Found = { term: string; page: number; rows: Customer[]; total: number };
type Picked = { key: string; who: Customer | undefined; page: number; rows: Visit[]; total: number };

export function CustomersView({ slug, clubId, timezone, rank, viewer, initial, initialPage, initialFailed }: {
  slug: string; clubId: string; timezone: string; rank: number; viewer: string; initial: Customer[]; initialPage: number; initialFailed: boolean;
}) {
  const [found, setFound] = useState<Found | null>(null);          // null = no search: the page's own list
  const [picked, setPicked] = useState<Picked | null>(null);
  const [problem, setProblem] = useState<"" | "search" | "visits">("");
  const [hidden, setHidden] = useState(false);                     // the page's own list, after a wipe
  const [busy, start] = useTransition();
  const pickGen = useRef(0);                                        // a newer pick (or search) supersedes an older pick
  const guard = useAccessGuard(slug, viewer, rank, (why) => { setFound(null); setPicked(null); setProblem(""); if (why === "role") setHidden(true); pickGen.current += 1; });
  const day = (t: string | null) => (t ? prettyDate(bookingDate(t, timezone)) : "-");
  const search = (term: string, page = 1) => {
    const n = guard.next(); pickGen.current += 1;
    start(async () => {
      let a: Answer<Customer> | undefined;
      try { a = await searchCustomers(slug, term, page); } catch { a = undefined; }
      if (!guard.isLatest(n)) return;                               // a newer request, a clear or a wipe came first
      if (a?.ok && guard.judge(a)) { setProblem(""); setFound(term ? { term, page, rows: a.rows, total: a.total } : null); setPicked(null); return; }
      if (a && !a.ok && a.error === "not_member") { guard.judge(a); return; }
      if (!guard.isLatest(n)) return;                               // judged: the account or rank changed (wiped)
      setFound(null); setPicked(null); setProblem("search");        // never leave older results on screen after a failure
    });
  };
  const pick = (c: Customer | undefined, key: string, page = 1) => {
    const n = ++pickGen.current, g = guard.current();   // a newer search, a clear or a wipe drops this answer
    start(async () => {
      let a: Answer<Visit> | undefined;
      try { a = await customerVisits(slug, key, page); } catch { a = undefined; }
      if (n !== pickGen.current || !guard.isLatest(g)) return;
      if (a?.ok && guard.judge(a)) { setProblem(""); setPicked({ key, who: c, page, rows: a.rows, total: a.total }); return; }
      if (a && !a.ok && a.error === "not_member") { guard.judge(a); return; }
      if (!guard.isLatest(g)) return;
      setPicked(null); setProblem("visits");
    });
  };
  const clear = () => { guard.invalidate(); pickGen.current += 1; setFound(null); setPicked(null); setProblem(""); };

  if (guard.state) return <GuardNotice state={guard.state} what="customers" />;
  if (hidden) return <p role="status" className="text-sm text-muted">Your role at this club changed. Updating the page…</p>;
  if (!guard.verified) return <p role="status" className="text-sm text-muted">Checking your access…</p>;
  const rows = found ? found.rows : initial;
  const total = found ? found.total : Number(initial[0]?.total_matches ?? initial.length);
  const page = found ? found.page : initialPage;
  return (
    <>
      <form role="search" className="mb-4 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); search(String(new FormData(e.currentTarget).get("q") ?? "").trim().slice(0, 60)); }}>
        <label htmlFor="q" className="sr-only">Search by name or phone</label>
        <input id="q" name="q" key={found ? "searched" : "empty"} defaultValue={found?.term ?? ""} placeholder="Name or phone" autoComplete="off"
          className="h-11 w-full max-w-md rounded-xl border border-grid bg-white px-3" />
        <button disabled={busy} className="h-11 rounded-xl bg-turf px-4 text-sm font-semibold text-white disabled:opacity-60">{busy ? "Searching…" : "Search"}</button>
        {found && <button type="button" onClick={clear} className="h-11 px-2 text-sm underline">Clear</button>}
      </form>
      {problem === "search" && <div role="alert" className="mb-4 rounded-2xl border border-danger/30 bg-cedar-soft p-4 text-sm text-danger">Couldn&apos;t search. Check the connection and try again.</div>}
      {problem === "visits" && <div role="alert" className="mb-4 rounded-2xl border border-danger/30 bg-cedar-soft p-4 text-sm text-danger">Couldn&apos;t load this customer&apos;s bookings. Try again.</div>}
      {picked && (
        <Card>
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <h2 className="font-semibold">{picked.who?.name ?? "Customer"}{picked.who?.phone ? <span className="ml-2 font-normal text-muted">{picked.who.phone}</span> : null}</h2>
            <button type="button" onClick={() => { pickGen.current += 1; setPicked(null); }} className="min-h-11 text-sm underline-offset-2 hover:underline">Close</button>
          </div>
          {picked.rows.length === 0 ? <p className="text-sm text-muted">No bookings at this club.</p> : (
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="This customer's bookings">
              <table className="w-full min-w-[640px] text-sm">
                <thead><tr className="border-b border-grid text-left text-muted"><th className="py-2 pr-3 font-medium">When</th><th className="pr-3 font-medium">Court</th><th className="pr-3 font-medium">Attendance</th><th className="pr-3 text-right font-medium">Price</th><th className="pr-3 text-right font-medium">Paid</th><th className="text-right font-medium">Left to pay</th></tr></thead>
                <tbody>
                  {picked.rows.map((v) => (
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
              {picked.rows.some((v) => v.money_hidden) && <p className="mt-2 text-xs text-muted">Paid and still owed are shown for the last 93 club days. For older ones, contact the club&apos;s owner.</p>}
            </div>
          )}
          {picked.key.startsWith("guest:") && guard.rankNow >= 2 && (
            <RemoveGuest key={picked.key} slug={slug} club={clubId} onDone={() => pick(picked.who, picked.key, 1)}
              visits={picked.rows.filter((v) => !v.upcoming && v.status !== "pending").map((v) => ({ booking_id: v.booking_id, label: `${day(v.start_at)} · ${v.court} · ${ATTENDANCE[v.attendance] ?? v.attendance}` }))} />
          )}
          {picked.total > VISITS && (
            <nav className="mt-2 flex items-center gap-3 text-sm" aria-label="This customer's bookings pages">
              {picked.page > 1 && <button type="button" onClick={() => pick(picked.who, picked.key, picked.page - 1)} className="underline-offset-2 hover:underline">Newer</button>}
              <span className="text-muted">{(picked.page - 1) * VISITS + 1}–{Math.min(picked.page * VISITS, picked.total)} of {picked.total}</span>
              {picked.page * VISITS < picked.total && <button type="button" onClick={() => pick(picked.who, picked.key, picked.page + 1)} className="underline-offset-2 hover:underline">Older</button>}
            </nav>
          )}
        </Card>
      )}
      {!found && initialFailed ? <Problem what="the customers" /> : rows.length === 0 ? <Empty title={found ? "No customer matches" : "No customers yet"}>{found ? "Try part of the name, or at least 3 digits of the phone." : "Customers appear after their first booking."}</Empty> : (
        <Card>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Customers table">
            <table className="w-full min-w-[720px] text-sm">
              <thead><tr className="border-b border-grid text-left text-muted"><th className="py-2 pr-3 font-medium">Customer</th><th className="pr-3 font-medium">Phone</th><th className="pr-3 text-right font-medium">Played</th><th className="pr-3 text-right font-medium">Upcoming</th><th className="pr-3 text-right font-medium">Cancelled</th><th className="pr-3 text-right font-medium">No-shows</th><th className="pr-3 font-medium">Last visit</th><th className="pr-3 font-medium">Next</th><th className="text-right font-medium">Court time</th></tr></thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.customer_key} className="border-b border-grid/60">
                    <td className="py-2 pr-3"><button type="button" onClick={() => pick(c, c.customer_key)} className="text-left font-medium underline-offset-2 hover:underline">{c.name ?? "Unnamed"}</button> <span className={`ml-1 rounded-full px-1.5 py-0.5 text-xs ${c.kind === "player" ? "bg-turf-soft text-turf" : "bg-sand-soft text-sand-deep"}`}>{c.kind === "player" ? "App" : "Walk-in"}</span></td>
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
              {page > 1 && (found ? <button type="button" onClick={() => search(found.term, page - 1)} className="underline-offset-2 hover:underline">Previous</button>
                                  : <Link href={`/staff/${slug}/customers?page=${page - 1}`} className="underline-offset-2 hover:underline">Previous</Link>)}
              <span className="text-muted">{(page - 1) * PAGE + 1}–{Math.min(page * PAGE, total)} of {total}</span>
              {page * PAGE < total && (found ? <button type="button" onClick={() => search(found.term, page + 1)} className="underline-offset-2 hover:underline">Next</button>
                                             : <Link href={`/staff/${slug}/customers?page=${page + 1}`} className="underline-offset-2 hover:underline">Next</Link>)}
            </nav>
          )}
          <p className="mt-2 text-xs text-muted">Only this club&apos;s bookings are counted. Walk-ins are grouped by the name and phone the desk entered; the same person typed two ways stays two entries.</p>
        </Card>
      )}
    </>
  );
}
