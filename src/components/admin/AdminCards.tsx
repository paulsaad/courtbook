import Link from "next/link";
import { IconBell, IconCamera, IconCard, IconCheck, IconCourt, IconFlag, IconRacket, IconUserOff } from "@/components/Icons";
import type { AdminCounts } from "@/lib/adminCounts";

/** D9 dashboard cards (approved 6 Dec): one large link each (icon, title, one line), with a live count where useful. */
export type AdminCard = { href: string; title: string; text: string; Icon: (p: { size?: number; className?: string }) => React.ReactElement; badge?: string | null; urgent?: boolean };

export function adminCards(c: AdminCounts): AdminCard[] {
  const n = (v: number | null, word: string) => (v ? `${v} ${word}` : null);
  return [
    { href: "/admin/applications", title: "Club Applications", text: "New clubs and ownership claims to review", Icon: IconCheck,
      badge: n(c.applications ?? null, "to review"), urgent: !!c.applications },
    { href: "/admin/clubs", title: "Clubs & Courts", text: "Set up clubs, courts and staff", Icon: IconCourt },
    { href: "/admin/payments", title: "Payments & Refunds", text: "Fees, refunds due, payouts", Icon: IconCard },
    { href: "/admin/reports", title: "Reports", text: "Player and message reports", Icon: IconFlag, badge: n(c.reports, "open") },
    { href: "/admin/photos", title: "Profile Photos", text: c.photos?.late ? "Photos waiting over a day: please review" : "Photo reports and removals", Icon: IconCamera,
      badge: c.photos ? n(c.photos.count, "waiting") : null, urgent: !!c.photos?.late },
    { href: "/admin/sports", title: "Sports", text: "Turn sports on or off, names", Icon: IconRacket },
    { href: "/admin/deletions", title: "Account Deletions", text: "Closing accounts and their progress", Icon: IconUserOff, badge: n(c.deletions, "in progress") },
    { href: "/admin/notices", title: "Notification Health", text: "Notices that could not be delivered", Icon: IconBell, badge: n(c.notices, "escalated"), urgent: !!c.notices },
  ];
}

export default function AdminCards({ counts }: { counts: AdminCounts }) {
  return (
    <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3" data-testid="admin-cards">
      {adminCards(counts).map(({ href, title, text, Icon, badge, urgent }) => (
        <li key={href}>
          <Link href={href} aria-label={badge ? `${title}, ${badge}` : title}
            className="card flex min-h-[88px] items-start gap-3 p-4 transition-colors hover:border-turf focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-turf">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-turf-soft text-turf"><Icon size={22} /></span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-[16px] font-semibold text-ink">{title}</span>
                {badge && <span data-testid={`badge-${href.split("/").pop()}`} className={`rounded-full px-2 py-0.5 text-xs font-bold ${urgent ? "bg-cedar text-white" : "border border-grid bg-paper text-ink"}`}>{badge}</span>}
              </span>
              <span className="mt-0.5 block text-sm text-muted">{text}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
