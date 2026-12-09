import type { Membership, Rank } from "./types";

/**
 * What the club workspace OFFERS to each rank. The server decides every action again on every call, with the club
 * named in the call (Main's 06-ROLES.md matrix); this table only keeps the screen from offering what the database
 * would refuse, and keeps money out of sight of ranks that may not see it. It is never a permission.
 */
export type Area =
  | "today" | "calendar" | "find" | "walk_in" | "booking_actions" | "close_court"
  | "money_record" | "money_day" | "dashboard" | "reports" | "settings_view" | "settings_edit" | "team";

const OFFERED: Record<Rank, readonly Area[]> = {
  receptionist: ["today", "calendar", "find", "walk_in", "booking_actions", "money_record", "money_day", "settings_view"],
  // O-R2 [OPEN]: may a manager see the money dashboard? Offered "today's close" only (money_day) until Paul decides.
  manager: ["today", "calendar", "find", "walk_in", "booking_actions", "close_court", "money_record", "money_day", "settings_view", "settings_edit", "team"],
  owner: ["today", "calendar", "find", "walk_in", "booking_actions", "close_court", "money_record", "money_day", "dashboard", "reports", "settings_view", "settings_edit", "team"],
};

export function offers(rank: Rank | null | undefined, area: Area): boolean {
  return !!rank && OFFERED[rank].includes(area);
}

/** Refusals that mean "you are not (or no longer) staff of this club": leave the club, re-read memberships. */
const NOT_STAFF = ["not_staff", "forbidden", "not_authenticated"];
export function isAccessRefusal(error: unknown): boolean {
  const m = typeof error === "string" ? error : ((error as { message?: string })?.message ?? "");
  return NOT_STAFF.some((k) => m.includes(k));
}

/**
 * The club the workspace may show, from a FRESH membership list: the selected club if the account is still staff
 * there, else the only membership, else none (the person picks). A rank from an older list is never reused.
 */
export function resolveClub(memberships: readonly Membership[] | null, selected: string | null): Membership | null {
  if (!memberships || memberships.length === 0) return null;
  const keep = selected ? memberships.find((m) => m.club_id === selected) : undefined;
  if (keep) return keep;
  return memberships.length === 1 ? memberships[0] : null;
}

/**
 * The cache scope of everything the workspace stores (react-query keys, unconfirmed walk-ins): one account at one
 * club. Data of another account or another club is never read under this key, so switching account or club shows
 * nothing of the previous one, even before the new data arrives.
 */
export function deskScope(account: string, club: string): string {
  return `${account}.${club}`;
}

export const RANK_LABEL: Record<Rank, string> = { owner: "Owner", manager: "Manager", receptionist: "Reception" };
