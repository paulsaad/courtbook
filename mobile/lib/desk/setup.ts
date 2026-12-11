import type { ReadinessItem } from "./source";
import type { StaffMember } from "./types";

/**
 * WS10/WS11 (pilot campaign): the club's setup as words. club_readiness is the server's checklist (the website's
 * publish gate); the owner line comes from the team list (any member whose role is owner). Publishing, courts, prices,
 * photos and location stay on the website: the phone never publishes and never changes them.
 */
export const ITEM_WORDS: Record<string, string> = {
  name: "Club name", location: "Location (town, address or map link, map point)", contact: "Phone number for players",
  hours: "Opening hours", courts: "Courts", prices: "A price for every start time", prices_unambiguous: "No overlapping prices",
  staff: "Staff", payment: "How players pay",
};
export type SetupLine = { key: string; label: string; ok: boolean | null; detail: string | null; where: "website" | "phone" };
export function setupLines(items: ReadinessItem[] | null, team: StaffMember[] | null, published: boolean): SetupLine[] {
  const lines: SetupLine[] = (items ?? []).map((i) => ({ key: i.item, label: ITEM_WORDS[i.item] ?? i.item, ok: i.ok, detail: i.detail, where: i.item === "hours" ? "phone" : "website" }));
  const owners = team === null ? null : team.filter((m) => m.role === "owner").length;
  lines.push({ key: "owner", label: "Owner", ok: owners === null ? null : owners > 0,
    detail: owners === null ? "couldn't read the team" : owners > 0 ? null : "no owner yet — MatchSlot assigns the first owner; nobody is promoted automatically", where: "website" });
  lines.push({ key: "photos", label: "Photos", ok: null, detail: "checked on the website", where: "website" });
  lines.push({ key: "published", label: "Visible to players", ok: published, detail: published ? null : "not published — publishing is done on the website once the checklist is complete", where: "website" });
  return lines;
}
/** What an owner-only action says when the club has no owner yet (instead of a bare "forbidden"). */
export const NO_OWNER_TEXT = "This club has no owner in MatchSlot yet, so owner-only actions (money corrections, money for any period, inviting managers) aren't available. MatchSlot assigns the first owner; ask your club's owner to contact MatchSlot.";
