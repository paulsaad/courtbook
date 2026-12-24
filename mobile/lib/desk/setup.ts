import { tr } from "../i18n";
import * as Application from "expo-application";
import { API_ORIGIN } from "../apiOrigins";
import { variantFromAppId } from "../variant";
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
export type SetupLine = { key: string; label: string; ok: boolean | null; detail: string | null; where: "website" | "phone"; route?: string | null };
export function setupLines(items: ReadinessItem[] | null, team: StaffMember[] | null, published: boolean): SetupLine[] {
  const lines: SetupLine[] = (items ?? []).map((i) => ({ key: i.item, label: ITEM_WORDS[i.item] ?? i.item, ok: i.ok, detail: i.detail, where: i.item === "hours" ? "phone" : "website" }));
  const owners = team === null ? null : team.filter((m) => m.role === "owner").length;
  lines.push({ key: "owner", label: "Owner", ok: owners === null ? null : owners > 0,
    detail: owners === null ? "couldn't read the team" : owners > 0 ? null : "no owner yet. MatchSlot assigns the first owner; nobody is promoted automatically", where: "website" });
  lines.push({ key: "photos", label: "Photos", ok: null, detail: "checked on the website", where: "website" });
  lines.push({ key: "published", label: "Visible to players", ok: published, detail: published ? null : "not published. Publishing is done on the website once the checklist is complete", where: "website" });
  return lines;
}
/** What an owner-only action says when the club has no owner yet (instead of a bare "forbidden"). */
export const NO_OWNER_TEXT = "This club has no owner in MatchSlot yet, so owner-only actions (money corrections, money for any period, inviting managers) aren't available. MatchSlot assigns the first owner; ask your club's owner to contact MatchSlot.";

/**
 * 16 Dec night (Main's 0151, Paul's moderation policy): the owner row fails in two ways, told apart by the server's own
 * detail. No owner at all (MatchSlot assigns the first one), or owners who all are suspended or closing their account:
 * the club is then hidden at once, its bookings stay, and only an owner who can run it publishes it again.
 */
export const NO_ELIGIBLE_OWNER_TEXT = "Every owner of this club is suspended or closing their account, so the club is hidden from players. Bookings already made stay valid, and the team can still see and cancel them. Only an owner who can run the club can publish it again. Contact MatchSlot support.";
export function ownerNotice(rows: readonly { item: string; required: boolean; ok: boolean; detail: string | null }[]): { title: string; body: string } | null {
  const r = rows.find((x) => x.item === "owner" && x.required && !x.ok);
  if (!r) return null;
  return /suspended or closing/.test(r.detail ?? "") ? { title: "No owner who can run the club", body: NO_ELIGIBLE_OWNER_TEXT } : { title: "No owner yet", body: NO_OWNER_TEXT };
}

/** WS11 (pilot campaign, draft 0153): the club's onboarding as the server derives it. */
export const STATE_WORDS: Record<string, string> = {
  draft: "Just created: most of the setup is still to do",
  incomplete: "Setup incomplete: some required items are missing",
  ready_for_review: "Ready for MatchSlot's review: every required item is in place",
  approved: "Approved by MatchSlot, not visible to players yet",
  published: "Visible to players",
  unpublished: "Hidden from players for now (bookings already made stay valid)",
};
const MORE_WORDS: Record<string, string> = { owner: "Owner", cancellation: "Cancellation rule", grid: "Booking grid and lengths", description: "Description",
  photos: "Photos", facilities: "Facilities", sports: "Sports", weekly_schedule: "Weekly schedule", special_dates: "Special dates" };
/**
 * 16 Dec (Paul's decision 3): where each setup item is changed on the phone. The club's name (verified by MatchSlot),
 * the owner (assigned by MatchSlot) and photos (off for the pilot) are the only ones left off the phone.
 */
export const PHONE_ROUTE: Record<string, string> = {
  hours: "/desk/hours", weekly_schedule: "/desk/hours", special_dates: "/desk/hours",
  courts: "/desk/courts", sports: "/desk/courts",
  prices: "/desk/prices", prices_unambiguous: "/desk/prices",
  location: "/desk/club-info", contact: "/desk/club-info", description: "/desk/club-info", facilities: "/desk/club-info",
  grid: "/desk/club-info", cancellation: "/desk/club-info",
  staff: "/desk/team",
};
export function onboardingLines(rows: { item: string; required: boolean; ok: boolean; detail: string | null }[]): (SetupLine & { required: boolean; route?: string | null })[] {
  return rows.map((r) => ({ key: r.item, label: ITEM_WORDS[r.item] ?? MORE_WORDS[r.item] ?? r.item, ok: r.ok, detail: r.detail, required: r.required,
    where: PHONE_ROUTE[r.item] ? "phone" as const : "website" as const, route: PHONE_ROUTE[r.item] ?? null }))
    .sort((a, b) => Number(b.required) - Number(a.required) || Number(a.ok) - Number(b.ok));
}

/**
 * Pilot review item 7: where a manager or owner changes what the phone only shows — the website's staff pages of this
 * club, on the website that matches this build (staging build → staging website). Null when the build's identity is
 * unknown (a local or test build): then no link is offered rather than a guessed one. Receptionists are never offered it.
 */
export type WebPage = "setup" | "settings" | "team" | "money";
export function websiteFor(slug: string, page: WebPage, appId: string | null | undefined = Application.applicationId): string | null {
  const v = variantFromAppId(appId);
  if (!v || !/^[a-z0-9-]+$/.test(slug)) return null;
  return `${API_ORIGIN[v]}/staff/${slug}/${page}`;
}
/** Items needing attention first; what is in place is summarised, not listed (it is shown on request). */
export function setupSummary(lines: (SetupLine & { required: boolean })[]): { missing: (SetupLine & { required: boolean })[]; recommended: (SetupLine & { required: boolean })[]; done: number } {
  return { missing: lines.filter((l) => l.required && !l.ok), recommended: lines.filter((l) => !l.required && !l.ok), done: lines.filter((l) => l.ok).length };
}

/**
 * Review round 2 (11 Dec, item 6): publication, MatchSlot's approval and setup completeness are three different facts and
 * are said separately. The server's state names only one of them (a published club stays "published" even when a
 * required item has gone missing since). The phone never says "bookable": whether a booking is accepted is decided by
 * the database at the moment of booking (published club, courts, prices, hours), not by this screen.
 */
export type SetupStatus = { visible: string; approval: string; setup: string; warning: string | null };
export function setupStatus(state: string, missing: number, done: number): SetupStatus {
  const visible = state === "published" ? "Visible to players: yes"
    : state === "unpublished" ? "Visible to players: no, hidden for now (bookings already made stay valid)"
    : "Visible to players: no";
  const approved = state === "approved" || state === "published" || state === "unpublished";
  const approval = approved ? "Approved by MatchSlot: yes" : state === "ready_for_review" ? "Approved by MatchSlot: not yet (ready for review)" : "Approved by MatchSlot: not yet";
  const setup = missing ? `Setup: ${missing} required item${missing > 1 ? "s" : ""} missing · ${done} in place` : `Setup: complete (${done} in place)`;
  const warning = state === "published" && missing > 0
    ? `Players can see this club, but ${missing === 1 ? "a required item is" : `${missing} required items are`} missing. Fix ${missing === 1 ? "it" : "them"} below: until then the club cannot be published again if it is hidden.`
    : null;
  return { visible, approval, setup, warning };
}

/**
 * WS11 (24 Dec): "What players will be offered", as the website's setup page (club_setup_preview, 0138): the server's
 * own reading of the next 3 days, so the staff see exactly what a player would be offered once the club is visible.
 * Unpublished data never reaches players: the function is manager and owner only, and nothing here is public.
 */
export const PREVIEW_PROBLEM: Record<string, string> = {
  no_price_rule: "a start time has no price",
  too_long: "the booking length is longer than the opening hours allow",
  bad_range: "the opening hours are not valid",
  court_not_found: "a court is missing",
  club_not_found: "the club is missing",
};
export type PreviewSummary =
  | { kind: "problem"; text: string }
  | { kind: "none" }
  | { kind: "ok"; total: number; rows: { day: string; court: string; free: number; first: string | null; price: number | null }[] };
export function previewSummary(rows: import("./types").PreviewRow[]): PreviewSummary {
  const p = rows.find((r) => r.problem);
  // the reason is translated on its own first: as a gap, a six-word English phrase is (rightly) never filled
  if (p) return { kind: "problem", text: `Not bookable yet: ${tr(PREVIEW_PROBLEM[p.problem!] ?? "a setting needs attention")}.` };
  const ok = rows.filter((r) => r.free_starts > 0 && r.first_price != null && r.day && r.court);
  if (!ok.length) return { kind: "none" };
  return { kind: "ok", total: ok.reduce((a, r) => a + r.free_starts, 0), rows: ok.slice(0, 9).map((r) => ({ day: r.day!, court: r.court!, free: r.free_starts, first: r.first_start, price: r.first_price })) };
}
