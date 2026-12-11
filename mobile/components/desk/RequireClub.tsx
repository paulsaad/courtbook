import type { ComponentType } from "react";
import { Redirect } from "expo-router";
import { useDesk } from "../../lib/desk/context";

/**
 * Every club route outside the tab group renders only with a club the server has just confirmed. Opened by a link
 * (a deep link, a restored screen, a stale notification) without one, it goes to the club workspace's entry, which
 * re-reads the memberships: nothing of any club is read or drawn first. (Found 9 Dec: /desk/money opened by URL
 * crashed on the missing club instead.)
 */
export function requireClub<P extends object>(Screen: ComponentType<P>) {
  return function Guarded(props: P) {
    const d = useDesk();
    if (!d.club) return <Redirect href="/desk" />;
    return <Screen {...props} />;
  };
}
