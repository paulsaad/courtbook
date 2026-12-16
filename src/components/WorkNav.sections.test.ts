import { describe, expect, it } from "vitest";
import { staffSections } from "./WorkNav";
import { can } from "@/lib/club/portal";

// 0.9.0 acceptance blocker (Paul, 15 Dec): the staff top bar offered member-only workspace pages to a platform admin,
// who is not a member and gets "not found" there by design (D-A1; portalContext). Every section offered must be one the
// viewer's page will open; the database still refuses the rest.
const keys = (m: { rank: number } | null) => staffSections("batroun", m).map((i) => i.key);

describe("staffSections: the staff top bar offers only what the viewer can open", () => {
  it("not a member (platform admin) or unknown: calendar, payments, settings only", () => {
    expect(keys(null)).toEqual(["calendar", "payments", "settings"]);
    expect(staffSections("batroun", undefined).map((i) => i.key)).toEqual(["calendar", "payments", "settings"]);
  });
  it("receptionist (rank 1): overview, calendar, bookings, money, settings; no reports, no online payments", () => {
    expect(keys({ rank: 1 })).toEqual(["overview", "calendar", "bookings", "money", "settings"]);
  });
  it("manager (rank 2): all but online payments; owner (rank 3): all seven", () => {
    expect(keys({ rank: 2 })).toEqual(["overview", "calendar", "bookings", "money", "reports", "settings"]);
    expect(keys({ rank: 3 })).toEqual(["overview", "calendar", "bookings", "money", "payments", "reports", "settings"]);
  });
  it("a rank-0 member (barred) gets only the calendar and settings frames", () => {
    expect(keys({ rank: 0 })).toEqual(["calendar", "settings"]);
  });
  it("the workspace sections follow the same rule as the workspace navigation (can)", () => {
    for (const rank of [0, 1, 2, 3]) {
      const k = keys({ rank });
      expect(k.includes("overview")).toBe(can(rank, "overview"));
      expect(k.includes("bookings")).toBe(can(rank, "bookings"));
      expect(k.includes("money")).toBe(can(rank, "money_record"));
      expect(k.includes("reports")).toBe(can(rank, "reports"));
      expect(k.includes("payments")).toBe(can(rank, "payments"));
    }
  });
  it("every href is under this club", () => {
    for (const m of [null, { rank: 1 }, { rank: 3 }]) for (const i of staffSections("cedars", m)) expect(i.href.startsWith("/staff/cedars")).toBe(true);
  });
});
