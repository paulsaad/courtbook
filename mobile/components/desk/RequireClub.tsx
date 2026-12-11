import type { ComponentType } from "react";
import { Redirect } from "expo-router";
import { useDesk } from "../../lib/desk/context";
import { offers, type Area } from "../../lib/desk/access";

/**
 * Every club route outside the tab group renders only with a club the server has just confirmed. Opened by a link
 * (a deep link, a restored screen, a stale notification) without one, it goes to the club workspace's entry, which
 * re-reads the memberships: nothing of any club is read or drawn first. (Found 9 Dec: /desk/money opened by URL
 * crashed on the missing club instead.)
 */
/**
 * Final review (11 Dec, item 3): a screen that needs a rank (reports, team, closing a court) also requires the CURRENT
 * rank to offer it. A manager demoted while the screen is open is sent back to the workspace's entry at the next
 * membership read; the screen's cached reads were already dropped (lib/desk/context.tsx, rank-scoped keys).
 */
export function requireClub<P extends object>(Screen: ComponentType<P>, area?: Area) {
  return function Guarded(props: P) {
    const d = useDesk();
    if (!d.club) return <Redirect href="/desk" />;
    if (area && !offers(d.club.rank, area)) return <Redirect href="/desk" />;
    return <Screen {...props} />;
  };
}
