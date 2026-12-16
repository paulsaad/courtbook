import { describe, expect, it } from "vitest";
import { staffSections, viewerFrom, type Viewer } from "./WorkNav";
import { can, type MyClub } from "@/lib/club/portal";

// 0.9.0 acceptance blocker (Paul, 15 Dec): the staff top bar offered member-only workspace pages to a platform admin,
// who is not a member and gets "not found" there by design (D-A1; portalContext). Reviewer (16 Dec): a failed read of
// the membership must never widen what is offered. Every section offered must be one the viewer's page will open; the
// database still refuses the rest.
const keys = (v: Viewer) => staffSections("batroun", v).map((i) => i.key);
const member = (rank: number): Viewer => ({ kind: "member", rank });

describe("staffSections: the staff top bar offers only what the viewer can open", () => {
  it("platform admin, not a member (D-A1): calendar, payments, settings; no member-only page, no cash drawer (OD-3)", () => {
    expect(keys({ kind: "admin" })).toEqual(["calendar", "payments", "settings"]);
  });
  it("unknown viewer (a read failed, or neither member nor confirmed admin): the calendar only", () => {
    expect(keys({ kind: "unknown" })).toEqual(["calendar"]);
  });
  it("receptionist (rank 1): overview, calendar, bookings, money; no reports, no settings, no online payments", () => {
    expect(keys(member(1))).toEqual(["overview", "calendar", "bookings", "money"]);
  });
  it("manager (rank 2): all but online payments; owner (rank 3): all seven", () => {
    expect(keys(member(2))).toEqual(["overview", "calendar", "bookings", "money", "reports", "settings"]);
    expect(keys(member(3))).toEqual(["overview", "calendar", "bookings", "money", "payments", "reports", "settings"]);
  });
  it("members follow the same rule as the workspace navigation (can), section by section", () => {
    const need = { overview: "overview", calendar: "calendar", bookings: "bookings", money: "money_record", payments: "payments", reports: "reports", settings: "setup" } as const;
    for (const rank of [0, 1, 2, 3]) {
      const k = keys(member(rank));
      for (const [key, what] of Object.entries(need)) expect(k.includes(key), `rank ${rank} ${key}`).toBe(can(rank, what));
    }
  });
  it("every href is under this club", () => {
    for (const v of [{ kind: "admin" }, { kind: "unknown" }, member(1), member(3)] as Viewer[])
      for (const i of staffSections("cedars", v)) expect(i.href.startsWith("/staff/cedars")).toBe(true);
  });
});

describe("viewerFrom: two reads, never more than they establish", () => {
  const clubs = (slug: string, rank: number) => [{ slug, rank } as MyClub];
  it("a listed membership of this club decides, whatever the admin read says", () => {
    for (const admin of [true, false, undefined]) expect(viewerFrom(clubs("batroun", 1), admin, "batroun")).toEqual(member(1));
  });
  it("a membership of ANOTHER club is not a membership of this one", () => {
    expect(viewerFrom(clubs("cedars", 3), false, "batroun")).toEqual({ kind: "unknown" });
    expect(viewerFrom(clubs("cedars", 3), true, "batroun")).toEqual({ kind: "admin" });
  });
  it("membership not listed or not readable: admin only if is_admin was read and is true", () => {
    for (const list of [[], undefined]) {
      expect(viewerFrom(list, true, "batroun")).toEqual({ kind: "admin" });
      expect(viewerFrom(list, false, "batroun")).toEqual({ kind: "unknown" });
      expect(viewerFrom(list, undefined, "batroun")).toEqual({ kind: "unknown" });
    }
  });
});
