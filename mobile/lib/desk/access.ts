import type { Membership, Rank } from "./types";
import { scopedAccount } from "../backendIdentity";

/**
 * What the club workspace OFFERS to each responsibility — the website's table (src/lib/club/portal.ts `can`, Main's
 * draft 0140 roles): receptionist 1, manager 2, owner 3. The database decides every action again on every call, with
 * the club named in the call; this table only keeps the screen from offering what the database would refuse. It is
 * never a permission. Money totals and reports are manager and up; how far back a manager sees money is the
 * server's setting (D-M1), never decided here. Closing one court and reopening it are receptionist and up (Paul, 14 Dec,
 * F1): the same as staff_block (0076, 0140 rank 1) and the "blocks: staff delete" policy (0077). Weekly closures stay
 * manager and up (staff_block_series, rank 2), under settings_edit.
 */
export type Area =
  | "today" | "calendar" | "find" | "walk_in" | "booking_actions" | "close_court"
  | "money_record" | "money_totals" | "reports" | "money_reports" | "settings_view" | "settings_edit" | "team";

const NEED: Record<Area, number> = {
  today: 1, calendar: 1, find: 1, walk_in: 1, booking_actions: 1, money_record: 1, settings_view: 1, close_court: 1,
  money_totals: 2, reports: 2, money_reports: 2, settings_edit: 2, team: 2,
};
const LEVEL: Record<Rank, number> = { receptionist: 1, manager: 2, owner: 3 };

export function offers(rank: Rank | null | undefined, area: Area): boolean {
  return !!rank && LEVEL[rank] >= NEED[area];
}

/** Refusals that mean "you are not (or no longer) staff of this club": leave the club, re-read memberships. */
const NOT_STAFF = ["not_staff", "forbidden", "not_authenticated"];   // the 0.9.0 functions answer forbidden for "not yours" too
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
export function deskScope(account: string, club: string, ref?: string): string {
  return `${scopedAccount(account, ref)}.${club}`;   // database-qualified (lib/backendIdentity.ts)
}

export const RANK_LABEL: Record<Rank, string> = { owner: "Owner", manager: "Manager", receptionist: "Receptionist" };
