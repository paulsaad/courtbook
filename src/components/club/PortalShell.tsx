import Link from "next/link";
import { Wordmark } from "@/components/Brand";
import { can, ROLE_LABEL, type MyClub } from "@/lib/club/portal";

export type Section = "overview" | "calendar" | "bookings" | "customers" | "money" | "payments" | "reports" | "setup" | "hours" | "team";

type Item = { key: Section; label: string; href: (s: string) => string; need: Parameters<typeof can>[1] };
const GROUPS: { title: string; items: Item[] }[] = [
  { title: "Today", items: [
    { key: "overview", label: "Overview", href: (s) => `/staff/${s}/overview`, need: "overview" },
    { key: "calendar", label: "Calendar", href: (s) => `/staff/${s}`, need: "calendar" },
    { key: "bookings", label: "Bookings", href: (s) => `/staff/${s}/bookings`, need: "bookings" },
  ] },
  { title: "People", items: [
    { key: "customers", label: "Customers", href: (s) => `/staff/${s}/customers`, need: "customers" },
    { key: "team", label: "Team", href: (s) => `/staff/${s}/team`, need: "team" },
  ] },
  { title: "Business", items: [
    { key: "money", label: "Money", href: (s) => `/staff/${s}/money`, need: "money_record" },
    { key: "payments", label: "Online payments", href: (s) => `/staff/${s}/payments`, need: "payments" },
    { key: "reports", label: "Reports", href: (s) => `/staff/${s}/reports`, need: "reports" },
  ] },
  { title: "Club", items: [
    { key: "setup", label: "Courts, hours & prices", href: (s) => `/staff/${s}/setup`, need: "setup" },
    { key: "hours", label: "Hours & closures", href: (s) => `/staff/${s}/hours`, need: "setup" },
  ] },
];

/**
 * The private club workspace (0.9.0 proposal): one navigation for every club page. Desktop (≥ 1024 px): a left rail
 * with the club switcher and grouped sections. Below: a top bar and one scrolling row of sections. Items a
 * responsibility cannot open are not shown (the database refuses them anyway). The public club page is a separate
 * link: players never see this workspace.
 */
export default function PortalShell({ club, clubs, active, title, subtitle, actions, children, fill = false }: {
  club: MyClub; clubs: MyClub[]; active: Section; title: string; subtitle?: string; actions?: React.ReactNode; children: React.ReactNode;
  /** B4: the page draws its own full-height layout (the reception calendar): no title block, no width limit */
  fill?: boolean;
}) {
  const items = GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => can(club.rank, i.need)) })).filter((g) => g.items.length);
  return (
    // the root layout leaves room for the player tab bar (phones) and a fixed top bar (desktop); the workspace has neither
    <div className="-mb-[calc(3.5rem+env(safe-area-inset-bottom))] min-h-dvh bg-paper text-ink lg:-mt-16 lg:mb-0 lg:grid lg:grid-cols-[264px_1fr]">
      <aside className="hidden border-r border-grid bg-white lg:flex lg:min-h-dvh lg:flex-col" aria-label="Club workspace">
        <div className="flex h-16 items-center border-b border-grid px-5">
          <Link href="/" aria-label="MatchSlot home" className="rounded-lg focus-visible:outline-2 focus-visible:outline-turf"><Wordmark size={20} /></Link>
        </div>
        <ClubSwitcher club={club} clubs={clubs} />
        <nav aria-label="Club sections" className="flex-1 overflow-y-auto px-3 pb-6">
          {items.map((g) => (
            <div key={g.title} className="mt-5">
              <p className="px-3 text-xs font-semibold uppercase tracking-wide text-muted">{g.title}</p>
              <ul className="mt-1 space-y-0.5">
                {g.items.map((i) => {
                  const on = i.key === active;
                  return (
                    <li key={i.key}>
                      <Link href={i.href(club.slug)} aria-current={on ? "page" : undefined}
                        className={`flex min-h-10 items-center rounded-lg px-3 text-[15px] focus-visible:outline-2 focus-visible:outline-turf ${on ? "bg-turf-soft font-semibold text-turf" : "font-medium text-ink hover:bg-paper"}`}>
                        {on && <span aria-hidden className="mr-2 h-4 w-1 rounded-full bg-cedar" />}{i.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
        <div className="border-t border-grid p-4 text-sm">
          <Link href={`/club/${club.slug}`} className="block rounded-lg px-2 py-1.5 font-medium text-turf underline-offset-2 hover:underline">Public club page ↗</Link>
          <Link href="/me" className="block rounded-lg px-2 py-1.5 text-muted hover:text-ink">My bookings (player)</Link>
          <Link href="/profile" className="block rounded-lg px-2 py-1.5 text-muted hover:text-ink">Profile</Link>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="relative border-b border-grid bg-white lg:hidden">
          <div className="flex h-14 items-center gap-3 px-4">
            <Link href="/" aria-label="MatchSlot home"><Wordmark size={18} /></Link>
            <span className="truncate border-l border-grid pl-3 text-sm font-semibold" title={club.name}>{club.name}</span>
            <span className="ml-auto shrink-0 rounded-full bg-turf-soft px-2 py-0.5 text-xs font-semibold text-turf">{ROLE_LABEL[club.role]}</span>
          </div>
          {/* Review 10 Dec: on phones every section the person may open is one tap away. Today's sections stay as tabs;
              the rest (people, money, reports, set-up, the public page) are in "More", grouped as on desktop, so nothing
              hides off the edge of a sideways-scrolling row. */}
          <nav aria-label="Club sections" className="flex items-center gap-1 px-3 pb-2">
            {(items.find((g) => g.title === "Today")?.items ?? []).map((i) => {
              const on = i.key === active;
              return (
                <Link key={i.key} href={i.href(club.slug)} aria-current={on ? "page" : undefined}
                  className={`inline-flex min-h-10 shrink-0 items-center rounded-full border px-3 text-sm ${on ? "border-turf bg-turf font-semibold text-white" : "border-grid bg-white font-medium text-ink"}`}>
                  {i.label}
                </Link>
              );
            })}
            {(() => {
              const more = items.filter((g) => g.title !== "Today");
              const moreActive = more.flatMap((g) => g.items).find((i) => i.key === active);
              return (
                <details className="group ml-auto">
                  <summary aria-label={`More sections${moreActive ? `, now ${moreActive.label}` : ""}`}
                    className={`inline-flex min-h-10 cursor-pointer list-none items-center gap-1 rounded-full border px-3 text-sm [&::-webkit-details-marker]:hidden ${moreActive ? "border-turf bg-turf font-semibold text-white" : "border-grid bg-white font-medium text-ink"}`}>
                    {/* WS10 (10 Dec night): always "More", even when a section inside it is open. The open section's own
                        name ("Hours & closures") made the row wider than a 390 px phone (page scrolled sideways); the
                        pill stays highlighted, the page title says where you are, and the label above names it. */}
                    More<span aria-hidden className="transition group-open:rotate-180">▾</span>
                  </summary>
                  <div className="absolute inset-x-0 z-30 mt-2 border-y border-grid bg-white px-4 pb-4 shadow-lg">
                    {more.map((g) => (
                      <div key={g.title} className="mt-3">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted">{g.title}</p>
                        <ul className="mt-1 grid grid-cols-2 gap-1">
                          {g.items.map((i) => (
                            <li key={i.key}><Link href={i.href(club.slug)} aria-current={i.key === active ? "page" : undefined}
                              className={`flex min-h-11 items-center rounded-lg px-3 text-[15px] ${i.key === active ? "bg-turf-soft font-semibold text-turf" : "font-medium hover:bg-paper"}`}>{i.label}</Link></li>
                          ))}
                        </ul>
                      </div>
                    ))}
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-grid pt-3 text-sm">
                      <Link href={`/club/${club.slug}`} className="min-h-10 py-2 font-medium text-turf">Public club page ↗</Link>
                      <Link href="/me" className="min-h-10 py-2 text-muted">My bookings (player)</Link>
                      <Link href="/profile" className="min-h-10 py-2 text-muted">Profile</Link>
                      {clubs.length > 1 && <Link href="/staff" className="min-h-10 py-2 text-muted">Switch club ({clubs.length})</Link>}
                    </div>
                  </div>
                </details>
              );
            })()}
          </nav>
        </header>
        {fill ? <><h1 className="sr-only">{title}</h1>{children}</> : <main className="mx-auto w-full max-w-[1280px] px-4 py-5 sm:px-6 lg:px-10 lg:py-8">
          <div className="mb-5 flex flex-wrap items-end gap-3">
            <div className="min-w-0">
              <h1 className="text-2xl font-bold tracking-tight sm:text-[28px]">{title}</h1>
              {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
            </div>
            {actions && <div className="ml-auto flex flex-wrap gap-2">{actions}</div>}
          </div>
          {children}
        </main>}
      </div>
    </div>
  );
}

function ClubSwitcher({ club, clubs }: { club: MyClub; clubs: MyClub[] }) {
  return (
    <div className="border-b border-grid px-5 py-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">Club</p>
      <p className="mt-1 truncate text-[15px] font-bold" title={club.name}>{club.name}</p>
      <p className="text-sm text-muted">{ROLE_LABEL[club.role]}{club.published ? "" : " · not published"}</p>
      {clubs.length > 1 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-medium text-turf">Switch club ({clubs.length})</summary>
          <ul className="mt-1 space-y-0.5">
            {clubs.filter((c) => c.slug !== club.slug).map((c) => (
              <li key={c.slug}><Link href={`/staff/${c.slug}/overview`} className="block truncate rounded px-2 py-1 text-sm hover:bg-paper">{c.name} · {ROLE_LABEL[c.role]}</Link></li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function Card({ title, children, className = "", aside }: { title?: string; children: React.ReactNode; className?: string; aside?: React.ReactNode }) {
  return (
    <section className={`rounded-2xl border border-grid bg-white p-4 sm:p-5 ${className}`}>
      {(title || aside) && <div className="mb-3 flex items-center gap-2">{title && <h2 className="text-base font-semibold">{title}</h2>}{aside && <div className="ml-auto text-sm">{aside}</div>}</div>}
      {children}
    </section>
  );
}

export function Stat({ label, value, note, tone = "plain" }: { label: string; value: React.ReactNode; note?: React.ReactNode; tone?: "plain" | "good" | "warn" }) {
  const toneCls = tone === "good" ? "text-turf" : tone === "warn" ? "text-sand-deep" : "text-ink";
  return (
    <div className="rounded-2xl border border-grid bg-white p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className={`mt-1 text-[28px] font-bold leading-tight tabular-nums ${toneCls}`}>{value}</p>
      {note && <p className="mt-1 text-xs text-muted">{note}</p>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-grid bg-white p-6 text-center">
      <p className="font-semibold">{title}</p>
      {children && <div className="mt-1 text-sm text-muted">{children}</div>}
    </div>
  );
}

export function Problem({ what }: { what: string }) {
  return <div role="alert" className="rounded-2xl border border-danger/30 bg-cedar-soft p-4 text-sm text-danger">Couldn&apos;t load {what}. Reload the page to try again.</div>;
}
