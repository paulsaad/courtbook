import { STATE_LABEL } from "@/lib/club/onboarding";
import Link from "next/link";
import { isMissingFunction } from "@/lib/missingFunction";
import PortalShell, { Card, Empty, Problem } from "@/components/club/PortalShell";
import { can, portalContext } from "@/lib/club/portal";
import OwnerPublish from "./OwnerPublish";

type Readiness = { item: string; ok: boolean; detail: string | null };
type Preview = { day: string | null; court_id: string | null; court: string | null; free_starts: number; first_start: string | null; first_price: number | null; problem: string | null };
type Step = { n: number; title: string; ok: boolean | null; detail: string | null; href: string | null; action: string };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** B9: getting an approved club ready to take bookings, step by step (club_readiness for the rules the database
 *  enforces at publication; club_setup_preview for what players would actually be offered). Publication stays with
 *  MatchSlot approves the club once (an application, 0150, or its own review); then the OWNER publishes it here. */
export default async function SetupPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { club, clubs, supabase } = await portalContext(slug);
  if (!can(club.rank, "setup")) return <PortalShell club={club} clubs={clubs} active="setup" title="Courts, hours & prices"><Empty title="Set-up is for managers and owners" /></PortalShell>;
  const [clubRes, courtsRes, pricesRes, readyRes, sportsRes, previewRes] = await Promise.all([
    supabase.from("clubs").select("open_time, close_time, slot_minutes, min_booking_minutes, max_booking_minutes, booking_window_days, cancel_cutoff_hours, payment_mode, active, timezone, approved_at").eq("id", club.club_id).single(),
    supabase.from("courts").select("id, name, sport, surface, sort, active").eq("club_id", club.club_id).order("sort"),
    supabase.from("price_rules").select("court_id, weekday_mask, start_time, end_time, price_usd, label").eq("club_id", club.club_id).order("start_time"),
    supabase.rpc("club_readiness", { p_club: club.club_id }),
    supabase.from("sports").select("code, name_en"),
    supabase.rpc("club_setup_preview", { p_club: club.club_id, p_days: 3 }),
  ]);
  // WS5 (0153): MatchSlot's onboarding state and the first-owner item; absent before 0153 (the page works without them)
  const onbRes = await supabase.rpc("club_onboarding_status", { p_club: club.club_id });
  // only "not there yet" (before 0153) is shown as nothing; any other failure is a failed page (W1), as for the reads above
  if (onbRes.error && !isMissingFunction(onbRes.error)) return <PortalShell club={club} clubs={clubs} active="setup" title="Courts, hours & prices"><Problem what="the set-up" /></PortalShell>;
  const onb = (onbRes.error ? [] : onbRes.data ?? []) as { state: string; item: string; required: boolean; ok: boolean; detail: string | null }[];
  const onbState = onb[0]?.state ?? null;
  const owner = onb.find((x) => x.item === "owner" && x.required);
  if (clubRes.error || courtsRes.error) return <PortalShell club={club} clubs={clubs} active="setup" title="Courts, hours & prices"><Problem what="the set-up" /></PortalShell>;
  const c = clubRes.data as { open_time: string; close_time: string; slot_minutes: number; min_booking_minutes: number; max_booking_minutes: number; booking_window_days: number; cancel_cutoff_hours: number; payment_mode: string; active: boolean; timezone: string; approved_at?: string | null };
  const approved = !!c.approved_at;   // 0150: MatchSlot approved the club once; its owner publishes it
  const courts = (courtsRes.data ?? []) as { id: string; name: string; sport: string; surface: string | null; active: boolean }[];
  const prices = (pricesRes.data ?? []) as { court_id: string | null; weekday_mask: number; start_time: string; end_time: string; price_usd: number; label: string | null }[];
  const ready = (readyRes.data ?? []) as Readiness[];
  const sportName = new Map(((sportsRes.data ?? []) as { code: string; name_en: string }[]).map((s) => [s.code, s.name_en]));
  const missing = ready.filter((r) => !r.ok);
  const r = (k: string) => ready.find((x) => x.item === k);
  const both = (...k: string[]) => { const rows = k.map(r).filter(Boolean) as Readiness[]; return rows.length ? { ok: rows.every((x) => x.ok), detail: rows.find((x) => !x.ok)?.detail ?? rows[rows.length - 1].detail } : { ok: null, detail: null }; };
  const preview = (previewRes.data ?? []) as Preview[];
  const pvProblem = previewRes.error ? "couldn't be checked" : preview.find((p) => p.problem)?.problem ?? null;
  const bookable = preview.filter((p) => p.free_starts > 0 && p.first_price != null);
  const settings = (a: string) => `/staff/${slug}/settings#${a}`;
  const steps: Step[] = [
    { n: 1, title: "Club information and location", ...both("name", "location"), href: settings("location"), action: "Edit location" },
    { n: 2, title: "Contact phone", ...both("contact"), href: settings("contact"), action: "Edit contact" },
    { n: 3, title: "Opening hours and booking lengths", ...both("hours"), href: settings("hours"), action: "Edit hours" },
    { n: 4, title: "Courts and sports", ...both("courts"), href: settings("courts"), action: "Edit courts" },
    { n: 5, title: "Prices for every opening hour", ...both("prices", "prices_unambiguous"), href: settings("prices"), action: "Edit prices" },
    { n: 6, title: "Desk team", ...both("staff"), href: `/staff/${slug}/team`, action: "Open team" },
    { n: 7, title: "Payment at the club", ...both("payment"), href: null, action: "" },
    ...(owner ? [{ n: 8, title: "First owner (assigned by MatchSlot)", ok: owner.ok, detail: owner.detail ?? "assigned", href: null, action: "" }] : []),
    { n: owner ? 9 : 8, title: "What players will be offered", ok: pvProblem ? false : bookable.length > 0,
      detail: pvProblem ? `not bookable yet: ${pvProblem === "no_price_rule" ? "a start time has no price" : pvProblem}` : bookable.length ? `${bookable.reduce((a, p) => a + p.free_starts, 0)} free start times in the next 3 days` : "no free start time in the next 3 days", href: null, action: "" },
  ];
  const done = steps.filter((x) => x.ok).length;
  const allDone = done === steps.length;
  const courtName = new Map(courts.map((k) => [k.id, k.name]));
  const days = (m: number) => m === 127 ? "Every day" : DAYS.filter((_, i) => m & (1 << i)).join(", ");
  return (
    <PortalShell club={club} clubs={clubs} active="setup" title="Courts, hours & prices"
      actions={<Link href={`/staff/${slug}/settings`} className="inline-flex min-h-11 items-center rounded-xl bg-turf px-4 text-sm font-semibold text-white">Edit settings</Link>}>
      <div className="space-y-5">
        <Card title={`Getting ready to take bookings: ${done} of ${steps.length} done`}
          aside={<span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${c.active ? "bg-turf text-white" : allDone ? "bg-turf-soft text-turf" : "bg-sand/20 text-sand-deep"}`}>{onbState ? (STATE_LABEL[onbState] ?? onbState) : c.active ? "Published" : allDone ? "Ready for MatchSlot's review" : "Not published"}</span>}>
          <div className="mb-3 h-2 overflow-hidden rounded-full bg-grid" aria-hidden><div className="h-full bg-turf" style={{ width: `${Math.round((done / steps.length) * 100)}%` }} /></div>
          {ready.length === 0 && <p className="mb-2 text-sm text-muted">The checklist could not be read; the steps below may be incomplete.</p>}
          <ol className="divide-y divide-grid" aria-label="Set-up steps">
            {steps.map((x) => (
              <li key={x.n} className="flex flex-wrap items-center gap-3 py-3 text-sm" data-step={x.n} data-ok={x.ok ? "true" : "false"}>
                <span aria-hidden className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold ${x.ok ? "bg-turf text-white" : "border-2 border-sand text-sand-deep"}`}>{x.ok ? "✓" : x.n}</span>
                <span className="min-w-0 flex-1"><span className="font-medium">{x.title}</span><span className="sr-only">{x.ok ? " (done)" : " (to do)"}</span>{x.detail && <span className="block text-muted">{x.detail}</span>}</span>
                {x.href && <Link href={x.href} className={`inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-semibold ${x.ok ? "border border-grid bg-white" : "bg-turf text-white"}`}>{x.action}</Link>}
              </li>
            ))}
          </ol>
          <p className="mt-3 text-sm text-muted">{c.active ? "Players can find and book this club." : approved
            ? (allDone ? "Everything is in place. Publish the club when you are ready; players can then find and book it." : "When every step is done, you publish the club. Until then players cannot see it.")
            : (allDone ? "Everything is in place. MatchSlot checks the club before it can be published." : "When every step is done, MatchSlot checks the club. Until then players cannot see it.")}</p>
          {club.rank >= 3 && <OwnerPublish clubId={club.club_id} published={c.active} approved={approved} ready={missing.length === 0 && (!owner || owner.ok)} />}
          {/* review 16 Dec: a manager (for example an authorised manager whose application MatchSlot approved) prepares the
              club; only its owner publishes it */}
          {club.rank === 2 && approved && !c.active && <p className="mt-4 border-t border-grid pt-4 text-sm text-muted" data-testid="manager-publish-note">When every step is done, the club&apos;s owner publishes it. Managers prepare the club but cannot publish it.</p>}
        </Card>
        {bookable.length > 0 && (
          <Card title="What players would be offered (next 3 days)">
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {bookable.slice(0, 9).map((p) => (
                <li key={`${p.day}${p.court_id}`} className="rounded-xl border border-grid p-3 text-sm">
                  <p className="font-semibold">{p.court}</p>
                  <p className="text-muted">{p.day && new Date(p.day + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} · {p.free_starts} free start{p.free_starts === 1 ? "" : "s"}</p>
                  <p>First: {p.first_start && new Date(p.first_start).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: c.timezone })} for {c.min_booking_minutes} min · <b>${Number(p.first_price).toFixed(2)}</b></p>
                </li>
              ))}
            </ul>
          </Card>
        )}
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
