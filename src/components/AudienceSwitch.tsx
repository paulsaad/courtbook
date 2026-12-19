import Link from "next/link";
import { IconCoach, IconCourt, IconUsers } from "./Icons";

/** The three audiences of the website (Paul, 16 Dec WS2; Coach added 19 Dec): Player (everything else), Coach
 *  (/for-coaches, independent of any club) and Club Owner (/for-clubs). Plain links; the current side is marked for
 *  screen readers. Choosing a side grants nothing: it only opens a page. Each side's own pages keep their checks
 *  (coach workspace: an approved coach only; club pages: the club's staff only). */
export const ROLES = [
  { key: "player", href: "/", title: "Player", sub: "Book courts", Icon: IconUsers },
  { key: "coach", href: "/for-coaches", title: "Coach", sub: "Manage lessons", Icon: IconCoach },
  { key: "owner", href: "/for-clubs", title: "Club Owner", sub: "Manage your club", Icon: IconCourt },
] as const;
export type Role = (typeof ROLES)[number]["key"];

/** The compact pill version, on the emerald heroes of the Coach and Club Owner pages. */
export default function AudienceSwitch({ current, onDark = false }: { current: Role; onDark?: boolean }) {
  const base = "inline-flex min-h-9 items-center rounded-full px-4 text-[14px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2";
  const on = onDark ? "bg-white text-turf focus-visible:outline-white" : "bg-turf text-white focus-visible:outline-turf";
  const off = onDark ? "text-white/85 hover:text-white focus-visible:outline-white" : "text-muted hover:text-ink focus-visible:outline-turf";
  return (
    <nav aria-label="Who MatchSlot is for" data-testid="audience-switch"
      className={`inline-flex w-fit flex-wrap items-center gap-1 rounded-full p-1 ${onDark ? "border border-white/30 bg-white/10" : "border border-grid bg-white"}`}>
      {ROLES.map((r) => (
        <Link key={r.key} href={r.href} aria-current={current === r.key ? "page" : undefined} className={`${base} ${current === r.key ? on : off}`}>{r.title}</Link>
      ))}
    </nav>
  );
}

/** The Home page's role selector (Paul, 19 Dec): three cards of the same size and weight, side by side on every
 *  screen, so the three ways in are visible at once on a phone and on a desktop. The current side is filled. */
export function RoleSelector({ current }: { current: Role }) {
  return (
    <nav aria-label="Who MatchSlot is for" data-testid="role-selector" className="grid grid-cols-3 gap-2.5 lg:gap-4">
      {ROLES.map(({ key, href, title, sub, Icon }) => {
        const on = current === key;
        return (
          <Link key={key} href={href} aria-current={on ? "page" : undefined} data-testid={`role-${key}`}
            className={`flex min-h-[104px] flex-col items-center justify-start gap-1.5 rounded-[18px] border px-1.5 pb-3 pt-4 text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-turf lg:min-h-[128px] lg:justify-center lg:gap-2 lg:px-4 lg:pt-3 ${on ? "border-turf bg-turf text-white shadow-[var(--shadow-card)]" : "border-grid bg-white text-ink hover:border-turf/40"}`}>
            <Icon size={26} className={on ? "text-white" : "text-turf"} />
            <span className="text-[15px] font-semibold leading-tight lg:text-[18px]">{title}</span>
            <span className={`text-[12px] leading-snug lg:text-[14px] ${on ? "text-white/85" : "text-muted"}`}>{sub}</span>
          </Link>
        );
      })}
    </nav>
  );
}
