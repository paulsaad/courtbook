"use client";
/** Paul's P2 (12 Dec; review of #441, final): the name-or-phone filter of the day's list runs in the browser on the
 *  rows already on screen (the text never leaves the page); "Find on every date" asks the server by POST
 *  (findEveryDate). Both live only in this component's memory: nothing in the address, a cookie or browser storage.
 *  Review of #441 at 84c9c0d6 (useAccessGuard): another account, a lost membership or a changed rank wipes what is
 *  shown (the day's list too), also with no click; a late or overlapping answer is dropped. */
import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { GuardNotice, useAccessGuard } from "../useAccessGuard";
import { Card, Empty } from "@/components/club/Bits";
import { money } from "@/lib/club/format";
import { findSearchable } from "@/lib/club/findQuery";
import { phoneMatches } from "@/lib/club/phone";
import { bookingDate, hhmm, prettyDate } from "@/lib/time";
import { takeHandOff } from "../everyDateHandoff";
import { findEveryDate, type FindAnswer, type Found } from "./actions";

export type Row = { id: string; court: string; start: string; end: string; status: string; source: string; who: string; phone: string | null; price: number | null; when?: string };
const STATUS: Record<string, string> = { confirmed: "Confirmed", pending: "Being paid", no_show: "No-show", cancelled: "Cancelled" };
const PAGE = 50;
const badge = (s: string) => `rounded-full px-2 py-0.5 text-xs font-semibold ${s === "cancelled" ? "bg-cedar-soft text-[#A51C20]" : s === "pending" ? "bg-draft-soft text-draft" : s === "no_show" ? "bg-sand-soft text-sand-deep" : "bg-turf-soft text-turf"}`;
type Every = { term: string; from: string; to: string; page: number; rows: Found[]; total: number };

export function BookingsView({ slug, timezone, rank, viewer, rows, days, counts }: { slug: string; timezone: string; rank: number; viewer: string; rows: Row[]; days: number; counts: { all: number; confirmed: number } }) {
  const [filter, setFilter] = useState("");
  const [every, setEvery] = useState<Every | null>(null);
  const [problem, setProblem] = useState<"" | "failed">("");
  const [hidden, setHidden] = useState(false);
  const [busy, start] = useTransition();
  const guard = useAccessGuard(slug, viewer, rank, (why) => { setEvery(null); setFilter(""); setProblem(""); if (why === "role") setHidden(true); });
  const f = filter.trim().toLowerCase();
  const shown = useMemo(() => (f ? rows.filter((r) => r.who.toLowerCase().includes(f) || phoneMatches(r.phone, f)) : rows), [rows, f]);
  const find = (term: string, from = "", to = "", page = 1) => {
    const n = guard.next();
    start(async () => {
      let a: FindAnswer | undefined;
      try { a = await findEveryDate(slug, term, from, to, page); } catch { a = undefined; }
      if (!guard.isLatest(n)) return;                               // a newer search, "Back to one day" or a wipe came first
      if (a?.ok && guard.judge(a)) { setProblem(""); setEvery({ term, from, to, page, rows: a.rows, total: a.total }); return; }
      if (a && !a.ok && a.error === "not_member") { guard.judge(a); return; }
      if (!guard.isLatest(n)) return;
      setEvery(null); setProblem("failed");                         // never leave older results on screen after a failure
    });
  };
  // the calendar's "Search every date" (a client-side navigation): taken once, from memory
  useEffect(() => { const q = takeHandOff(slug); if (q) find(q); }, [slug]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (guard.state) return <GuardNotice state={guard.state} what="bookings" />;
  if (hidden) return <p role="status" className="text-sm text-muted">Your role at this club changed. Updating the page…</p>;
  if (!guard.verified) return <p role="status" className="text-sm text-muted">Checking your access…</p>;
  if (every) {
    const { term, rows: found, total, page } = every; const first = (page - 1) * PAGE + 1, last = (page - 1) * PAGE + found.length;
    const where = every.from || every.to ? `${every.from ? prettyDate(every.from) : "93 days ago"} to ${every.to ? prettyDate(every.to) : "everything ahead"}` : "the last 93 days and everything ahead";
    const list = (items: Found[], label: string) => items.length > 0 && (
      <section aria-label={label} className="mb-4">
        <h2 className="mb-2 text-sm font-semibold text-muted">{label}</h2>
        <Card>
          <ul className="divide-y divide-grid">
            {items.map((r) => { const d = bookingDate(r.start_at, timezone); return (
              <li key={r.booking_id} className="grid gap-1 py-2.5 text-sm sm:grid-cols-[12rem_10rem_1fr_auto] sm:items-center sm:gap-3">
                <span className="tabular-nums">{prettyDate(d)} · {hhmm(r.start_at, timezone)}–{hhmm(r.end_at, timezone)}</span>
                <span className="truncate font-medium" title={r.court_name}>{r.court_name}</span>
                <span className="min-w-0 truncate">{r.name ?? "Player"}{r.phone && <span className="text-muted"> · {r.phone}</span>}<span className="ml-2 text-xs text-muted">{r.source === "staff" ? "walk-in" : "app"}</span></span>
                <span className="flex items-center gap-2 justify-self-start sm:justify-self-end">
                  <span className={badge(r.status)}>{STATUS[r.status] ?? r.status}</span>
                  <Link href={`/staff/${slug}?date=${d}`} className="inline-flex min-h-11 items-center font-semibold text-turf underline">Open day</Link>
                </span>
              </li>); })}
          </ul>
        </Card>
      </section>
    );
    return (
      <>
        <form className="mb-4 flex flex-wrap items-end gap-2" aria-label="Search every date"
          onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); find(String(fd.get("q") ?? "").trim().slice(0, 60), String(fd.get("from") ?? ""), String(fd.get("to") ?? "")); }}>
          <label className="text-sm"><span className="sr-only">Name or phone</span><input name="q" defaultValue={term} placeholder="Name or phone" autoComplete="off" className="h-10 w-56 rounded-lg border border-grid px-2" /></label>
          <label className="text-sm"><span className="block text-xs text-muted">From (optional)</span><input type="date" name="from" defaultValue={every.from} className="h-10 rounded-lg border border-grid px-2" /></label>
          <label className="text-sm"><span className="block text-xs text-muted">To (optional)</span><input type="date" name="to" defaultValue={every.to} className="h-10 rounded-lg border border-grid px-2" /></label>
          <button disabled={busy} className="h-10 rounded-lg border border-turf px-3 text-sm font-semibold text-turf">{busy ? "Searching…" : "Search"}</button>
          <button type="button" onClick={() => { guard.invalidate(); setEvery(null); }} className="inline-flex h-10 items-center px-1 text-sm underline">Back to one day</button>
          <span className="ml-auto text-sm text-muted" aria-live="polite" data-testid="find-count">{total === 0 ? "None found" : `${first}–${last} of ${total}`} · {where}</span>
        </form>
        {found.length === 0 ? <Empty title="No booking matches">Nothing for this name or phone in {where}.</Empty>
          : <>{list(found.filter((r) => r.upcoming), "Upcoming")}{list(found.filter((r) => !r.upcoming), "Earlier")}</>}
        {total > PAGE && (
          <nav aria-label="Pages of results" className="flex items-center gap-3 text-sm">
            {page > 1 && <button type="button" onClick={() => find(term, every.from, every.to, page - 1)} className="inline-flex min-h-11 items-center font-semibold text-turf underline">Previous {PAGE}</button>}
            <span className="text-muted">Page {page} of {Math.ceil(total / PAGE)}</span>
            {last < total && <button type="button" onClick={() => find(term, every.from, every.to, page + 1)} className="inline-flex min-h-11 items-center font-semibold text-turf underline">Next {Math.min(PAGE, total - last)}</button>}
          </nav>
        )}
      </>
    );
  }
  return (
    <>
      <div className="mb-4 flex flex-wrap items-end gap-2" role="search" aria-label="Find in this list">
        <label className="text-sm"><span className="sr-only">Name or phone</span>
          <input value={filter} onChange={(e) => setFilter(e.target.value.slice(0, 60))} placeholder="Name or phone" autoComplete="off" aria-label="Name or phone" className="h-10 w-44 rounded-lg border border-grid px-2" /></label>
        {filter && <button type="button" onClick={() => setFilter("")} className="inline-flex h-10 items-center px-1 text-sm underline">Clear search</button>}
        {findSearchable(f) && <button type="button" disabled={busy} onClick={() => find(f)} className="inline-flex h-10 items-center text-sm font-semibold text-turf underline">Search every date</button>}
        <span className="ml-auto text-sm text-muted">{shown.length} shown · {counts.confirmed} confirmed of {counts.all}</span>
      </div>
      {problem === "failed" && <div role="alert" className="mb-4 rounded-2xl border border-danger/30 bg-cedar-soft p-4 text-sm text-danger">Couldn&apos;t search. Check the connection and try again.</div>}
      {shown.length === 0 ? <Empty title="No bookings match">Change the days or filters, or add a walk-in from the calendar.</Empty> : (
        <Card>
          <ul className="divide-y divide-grid">
            {shown.map((r) => (
              <li key={r.id + r.status} className="grid gap-1 py-2.5 text-sm sm:grid-cols-[9rem_10rem_1fr_auto] sm:items-center sm:gap-3">
                <span className="tabular-nums">{days > 1 && <span className="text-muted">{prettyDate(bookingDate(r.start, timezone))} </span>}{hhmm(r.start, timezone)}–{hhmm(r.end, timezone)}</span>
                <span className="truncate font-medium" title={r.court}>{r.court}</span>
                <span className="min-w-0 truncate">{r.who}{r.phone && <span className="text-muted"> · {r.phone}</span>}{r.source && <span className="ml-2 text-xs text-muted">{r.source === "staff" ? "walk-in" : "app"}</span>}</span>
                <span className="flex items-center gap-2 justify-self-start sm:justify-self-end">
                  {r.price != null && <span className="tabular-nums text-muted">{money(Math.round(r.price * 100))}</span>}
                  <span className={badge(r.status)}>{STATUS[r.status] ?? r.status}</span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
