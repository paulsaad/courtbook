import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { CompactLockup } from "./Brand";
import { can, type MyClub } from "@/lib/club/portal";

type Item = { href: string; label: string; key: string };
type Props =
  | { area: "staff"; slug: string; clubName: string; active: "calendar" | "payments" | "settings" | "overview" | "bookings" | "money" | "reports";
      /** the viewer's membership of this club, when the page has just read it (my_clubs): saves a second read */
      known?: { member: { rank: number } | null } }
  | { area: "admin"; active: "dashboard" | "clubs" | "payments" | "reports" | "photos" | "deletions" | "sports" | "notices" };

/**
 * Admin pages show the open-reports count on Reports, read with the same admin-only call the admin
 * home page already makes (admin_reports, 0074). If it fails or is missing, no count is shown.
 */
export default async function WorkNav(props: Props) {
  let openReports: number | null = null;
  let member: { rank: number } | null = null;
  const supabase = props.area === "staff" && props.known ? null : await createClient();
  if (props.area === "admin" && supabase) {
    const { data: open } = await supabase.rpc("admin_reports", { p_status: "open" });
    openReports = Array.isArray(open) ? open.length : null;
  } else if (props.area === "staff") {
    // 0.9.0 acceptance blocker (Paul, 15 Dec): this bar is shown on the calendar, payments and settings pages to people
    // who are NOT members of the club (the platform admin, D-A1) and offered them the member-only workspace pages, which
    // answer "not found" to them by design (portalContext; route_matrix I3). The bar now offers only what the viewer
    // can open: the person's CURRENT membership, read fresh (my_clubs), decides; if it cannot be read, only the pages
    // every viewer of this bar can open are offered.
    if (props.known) member = props.known.member;
    else if (supabase) {
      const { data, error } = await supabase.rpc("my_clubs");
      const mine = error ? undefined : ((data ?? []) as MyClub[]).find((c) => c.slug === props.slug);
      member = mine ? { rank: mine.rank } : null;
    }
  }
  return <WorkNavBar {...props} openReports={openReports} member={member} />;
}

/** The club pages this bar offers. `member` is the viewer's current membership of THIS club (null: not a member, e.g.
 *  the platform admin, or unknown). A non-member gets the 0.8.0 desk pages only (calendar, payments, settings: the
 *  platform admin's recorded read, D-A1); a member gets the sections their rank opens (the same rule as the workspace
 *  navigation, PortalShell / can(): online payments for the owner). The database refuses the rest anyway. */
export function staffSections(slug: string, member: { rank: number } | null | undefined): Item[] {
  const m = member ?? null;
  const all: (Item & { need?: Parameters<typeof can>[1] })[] = [
    { key: "overview", label: "Overview", href: `/staff/${slug}/overview`, need: "overview" },
    { key: "calendar", label: "Calendar", href: `/staff/${slug}` },
    { key: "bookings", label: "Bookings", href: `/staff/${slug}/bookings`, need: "bookings" },
    { key: "money", label: "Money", href: `/staff/${slug}/money`, need: "money_record" },
    { key: "payments", label: "Payments", href: `/staff/${slug}/payments`, need: "payments" },
    { key: "reports", label: "Reports", href: `/staff/${slug}/reports`, need: "reports" },
    { key: "settings", label: "Settings", href: `/staff/${slug}/settings` },
  ];
  // a non-member (the platform admin) keeps the desk pages it can open: calendar, payments (platform money, OD-3), settings
  const desk = new Set(["calendar", "payments", "settings"]);
  return all.filter((i) => (m === null ? desk.has(i.key) : !i.need || can(m.rank, i.need))).map(({ key, label, href }) => ({ key, label, href }));
}

/**
 * Desktop-only (≥ 1024 px) top bar for the staff and admin areas, which have no player tab bar.
 * Below 1024 px it renders nothing visible, so phones and tablets are unchanged. Every item is a
 * plain link to a page that already exists; the right side always leads back to the player side.
 */
export function WorkNavBar(props: Props & { openReports?: number | null; member?: { rank: number } | null }) {
  const items: Item[] = props.area === "staff"
    ? staffSections(props.slug, props.member)
    : [
        { key: "dashboard", label: "Dashboard", href: "/admin" },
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
        <nav aria-label="Admin" className="mx-auto flex h-14 max-w-[1600px] items-center gap-2 px-4">
          <Link href="/" aria-label="MatchSlot home" className="mr-auto rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-turf"><CompactLockup narrowEmblemOnly /></Link>
          <Link href="/admin" aria-current={props.active === "dashboard" ? "page" : undefined}
            className="inline-flex min-h-11 items-center rounded-xl border border-grid px-3 text-sm font-semibold text-ink focus-visible:outline-2 focus-visible:outline-turf">Dashboard</Link>
          <Link href="/profile" className="inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-medium text-[#5f6663] focus-visible:outline-2 focus-visible:outline-turf">Profile</Link>
        </nav>
      </header>
    )}
    <header className="fixed inset-x-0 top-0 z-20 hidden h-16 border-b border-grid bg-white/95 backdrop-blur lg:block">
      <nav aria-label={props.area === "staff" ? "Club staff" : "Admin"} className="mx-auto flex h-16 max-w-[1600px] items-center gap-1 px-6">
        <Link href="/" aria-label="MatchSlot home" className="mr-4 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-turf"><CompactLockup /></Link>
        {title && <span className="mr-4 max-w-[320px] truncate border-l border-grid pl-4 text-[15px] font-semibold text-ink" title={title}>{title}</span>}
        {items.map((i) => {
          const on = i.key === props.active;
          return (
            <Link key={i.key} href={i.href} aria-current={on ? "page" : undefined}
              className={`relative flex h-16 items-center px-3 text-[15px] focus-visible:outline-2 focus-visible:-outline-offset-8 focus-visible:outline-turf ${on ? "font-semibold text-turf" : "font-medium text-[#5f6663] hover:text-ink"}`}>
              {i.label}
            </Link>
          );
        })}
        <div className="ml-auto flex items-center gap-4 text-[15px]">
          {/* D9: admin keeps only Profile here (eight items must fit at 1024 px); the player side is the wordmark */}
          {props.area === "staff" && <Link href="/me" className="font-medium text-[#5f6663] hover:text-ink">My bookings</Link>}
          <Link href="/profile" className="font-medium text-[#5f6663] hover:text-ink">Profile</Link>
        </div>
      </nav>
    </header>
    </>
  );
}
