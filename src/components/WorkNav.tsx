import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { CompactLockup } from "./Brand";
import { IconUser } from "./Icons";
import { can, type MyClub } from "@/lib/club/portal";

type Item = { href: string; label: string; key: string };
/** Who is looking at a club's staff bar, as far as the website could establish it (reviewer, 16 Dec):
 *  member  — my_clubs was read and lists this club: the sections the member's rank opens;
 *  admin   — not (known to be) a member, and is_admin() was read and is true: the 0.8.0 desk pages (D-A1);
 *  unknown — anything else (a read failed, or neither applies): the calendar only. Never more than can be confirmed. */
export type Viewer = { kind: "member"; rank: number } | { kind: "admin" } | { kind: "unknown" };
type Props =
  | { area: "staff"; slug: string; clubName: string; active: "calendar" | "payments" | "settings" | "overview" | "bookings" | "money" | "reports" }
  | { area: "admin"; active: "dashboard" | "applications" | "coaches" | "clubs" | "payments" | "reports" | "photos" | "deletions" | "sports" | "notices" };

/**
 * Admin pages show the open-reports count on Reports, read with the same admin-only call the admin
 * home page already makes (admin_reports, 0074). If it fails or is missing, no count is shown.
 */
export default async function WorkNav(props: Props) {
  let openReports: number | null = null;
  let pendingApplications: number | null = null;
  let viewer: Viewer = { kind: "unknown" };
  const supabase = await createClient();
  if (props.area === "admin") {
    // 0154 (Paul's acceptance, 17 Dec): the Applications item also shows the applications waiting for a decision
    const [open, apps] = await Promise.all([supabase.rpc("admin_reports", { p_status: "open" }), supabase.rpc("admin_club_applications", { p_status: "submitted" })]);
    openReports = Array.isArray(open.data) ? open.data.length : null;
    pendingApplications = Array.isArray(apps.data) ? apps.data.length : null;
  } else {
    // 0.9.0 acceptance blocker (Paul, 15 Dec): this bar is shown on the calendar, payments and settings pages to people
    // who are NOT members of the club (the platform admin, D-A1) and offered them the member-only workspace pages, which
    // answer "not found" to them by design (portalContext; route_matrix I3). The bar now offers only what the viewer
    // can open, from two fresh reads made side by side: the person's current memberships (my_clubs) and whether they
    // are a platform administrator (is_admin, 0001). Reviewer, 16 Dec: a failed read never widens what is offered —
    // with neither fact established, only the calendar is offered (every viewer of this bar may open it).
    // A read that fails — an error answer, or no answer at all — is treated alike: that fact is unknown. The bar never
    // fails the page it sits on (the calendar is never hidden, B4).
    const [clubs, admin] = await Promise.allSettled([supabase.rpc("my_clubs"), supabase.rpc("is_admin")]);
    viewer = viewerFrom(
      clubs.status === "fulfilled" && !clubs.value.error ? ((clubs.value.data ?? []) as MyClub[]) : undefined,
      admin.status === "fulfilled" && !admin.value.error ? admin.value.data === true : undefined,
      props.slug,
    );
  }
  return <WorkNavBar {...props} openReports={openReports} pendingApplications={pendingApplications} viewer={viewer} />;
}

/** The viewer, from the two reads: `clubs` undefined = my_clubs failed; `admin` undefined = is_admin failed.
 *  A listed membership of THIS club decides first (its rank); otherwise a confirmed administrator; otherwise unknown. */
export function viewerFrom(clubs: MyClub[] | undefined, admin: boolean | undefined, slug: string): Viewer {
  const mine = clubs?.find((c) => c.slug === slug);
  if (mine) return { kind: "member", rank: mine.rank };
  if (admin === true) return { kind: "admin" };
  return { kind: "unknown" };
}

/** The club pages this bar offers, each one the viewer's page will open:
 *  - member: the sections their rank opens, by the same rule as the workspace navigation (PortalShell / can()):
 *    calendar, overview, bookings and money from rank 1; reports and settings from rank 2; online payments for the owner;
 *  - admin (not a member): calendar, payments, settings — the platform admin's recorded read (D-A1), payments being
 *    platform money (OD-3: no cash drawers here); no member-only workspace page;
 *  - unknown: the calendar only.
 *  The database refuses the rest anyway; this only decides what is offered. */
export function staffSections(slug: string, viewer: Viewer): Item[] {
  const all: (Item & { need: Parameters<typeof can>[1] })[] = [
    { key: "overview", label: "Overview", href: `/staff/${slug}/overview`, need: "overview" },
    { key: "calendar", label: "Calendar", href: `/staff/${slug}`, need: "calendar" },
    { key: "bookings", label: "Bookings", href: `/staff/${slug}/bookings`, need: "bookings" },
    { key: "money", label: "Money", href: `/staff/${slug}/money`, need: "money_record" },
    { key: "payments", label: "Payments", href: `/staff/${slug}/payments`, need: "payments" },
    { key: "reports", label: "Reports", href: `/staff/${slug}/reports`, need: "reports" },
    { key: "settings", label: "Settings", href: `/staff/${slug}/settings`, need: "setup" },
  ];
  const admin = new Set(["calendar", "payments", "settings"]);
  const keep = (i: (typeof all)[number]) =>
    viewer.kind === "member" ? can(viewer.rank, i.need) : viewer.kind === "admin" ? admin.has(i.key) : i.key === "calendar";
  return all.filter(keep).map(({ key, label, href }) => ({ key, label, href }));
}

/**
 * Desktop-only (≥ 1024 px) top bar for the staff and admin areas, which have no player tab bar.
 * Below 1024 px it renders nothing visible, so phones and tablets are unchanged. Every item is a
 * plain link to a page that already exists; the right side always leads back to the player side.
 */
export function WorkNavBar(props: Props & { openReports?: number | null; pendingApplications?: number | null; viewer?: Viewer }) {
  const items: Item[] = props.area === "staff"
    ? staffSections(props.slug, props.viewer ?? { kind: "unknown" })
    : [
        { key: "dashboard", label: "Dashboard", href: "/admin" },
        { key: "applications", label: props.pendingApplications ? `Applications (${props.pendingApplications})` : "Applications", href: "/admin/applications" },
        { key: "coaches", label: "Coaches", href: "/admin/coach-applications" },
        { key: "clubs", label: "Clubs", href: "/admin/clubs" },
        { key: "payments", label: "Payments", href: "/admin/payments" },
        { key: "reports", label: props.openReports ? `Reports (${props.openReports} open)` : "Reports", href: "/admin/reports" },
        { key: "photos", label: "Photos", href: "/admin/photos" },
        { key: "sports", label: "Sports", href: "/admin/sports" },
        { key: "deletions", label: "Deletions", href: "/admin/deletions" },
        { key: "notices", label: "Notices", href: "/admin/notices" },
      ];
  const title = props.area === "staff" ? props.clubName : null;   // D9: admin's "Dashboard" item names the area
  return (
    <>
    {props.area === "admin" && (
      // D9 (approved 6 Dec): below 1024 px the admin pages get a compact bar (wordmark, Dashboard, Profile); the
      // dashboard's cards are the navigation there. Static, so it never covers the page.
      <header className="border-b border-grid bg-white lg:hidden">
        <nav aria-label="Admin" className="mx-auto flex h-14 max-w-[1600px] items-center gap-1 px-2 min-[400px]:gap-1.5 min-[400px]:px-3">
          <Link href="/" aria-label="MatchSlot home" className="me-auto rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-turf"><CompactLockup narrowEmblemOnly /></Link>
          <Link href="/admin" aria-current={props.active === "dashboard" ? "page" : undefined}
            className="inline-flex min-h-11 items-center rounded-xl border border-grid px-2.5 text-sm font-semibold text-ink focus-visible:outline-2 focus-visible:outline-turf min-[400px]:px-3">Dashboard</Link>
          {/* 0154 (Paul's acceptance, 17 Dec): applications one tap away on phones too, with what is waiting */}
          <Link href="/admin/applications" aria-current={props.active === "applications" ? "page" : undefined} data-testid="admin-bar-applications"
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-2.5 text-sm font-semibold min-[400px]:px-3 focus-visible:outline-2 focus-visible:outline-turf ${props.pendingApplications ? "border-cedar text-cedar" : "border-grid text-ink"}`}>
            Applications{props.pendingApplications ? <span className="rounded-full bg-cedar px-1.5 text-xs text-white">{props.pendingApplications}</span> : null}
          </Link>
          {/* 0154: an icon here, so Dashboard, Applications (with its count) and Profile fit on a 320 px phone */}
          <Link href="/profile" aria-label="Profile" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-[#5f6663] focus-visible:outline-2 focus-visible:outline-turf"><IconUser size={22} /></Link>
        </nav>
      </header>
    )}
    <header className="fixed inset-x-0 top-0 z-20 hidden h-16 border-b border-grid bg-white/95 backdrop-blur lg:block">
      <nav aria-label={props.area === "staff" ? "Club staff" : "Admin"} className="mx-auto flex h-16 max-w-[1600px] items-center gap-1 px-6">
        <Link href="/" aria-label="MatchSlot home" className="me-4 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-turf"><CompactLockup /></Link>
        {title && <span className="me-4 max-w-[320px] truncate border-s border-grid ps-4 text-[15px] font-semibold text-ink" title={title}>{title}</span>}
        {items.map((i) => {
          const on = i.key === props.active;
          return (
            <Link key={i.key} href={i.href} aria-current={on ? "page" : undefined}
              className={`relative flex h-16 items-center px-3 text-[15px] focus-visible:outline-2 focus-visible:-outline-offset-8 focus-visible:outline-turf ${on ? "font-semibold text-turf" : "font-medium text-[#5f6663] hover:text-ink"}`}>
              {i.label}
            </Link>
          );
        })}
        <div className="ms-auto flex items-center gap-4 text-[15px]">
          {/* D9: admin keeps only Profile here (eight items must fit at 1024 px); the player side is the wordmark */}
          {props.area === "staff" && <Link href="/me" className="font-medium text-[#5f6663] hover:text-ink">My bookings</Link>}
          <Link href="/profile" className="font-medium text-[#5f6663] hover:text-ink">Profile</Link>
        </div>
      </nav>
    </header>
    </>
  );
}
