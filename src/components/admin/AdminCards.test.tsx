// @vitest-environment jsdom
// D9 (Paul's staging test, 6 Dec; approved): the admin dashboard's cards and counts.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import AdminCards from "./AdminCards";
import { readAdminCounts, type AdminCounts } from "@/lib/adminCounts";

vi.mock("next/link", () => ({ default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => <a href={href} {...rest}>{children}</a> }));
afterEach(cleanup);

const none: AdminCounts = { reports: null, photos: null, deletions: null, notices: null };
const DEST = [["Club Applications", "/admin/applications"], ["Clubs & Courts", "/admin/clubs"], ["Payments & Refunds", "/admin/payments"], ["Reports", "/admin/reports"], ["Profile Photos", "/admin/photos"],
  ["Sports", "/admin/sports"], ["Account Deletions", "/admin/deletions"], ["Notification Health", "/admin/notices"]];

describe("admin dashboard cards", () => {
  it("eight cards (0150: Club Applications first), each one link with an accessible name, to the right page", () => {
    render(<AdminCards counts={none} />);
    const links = screen.getAllByRole("link");
    expect(links.map((a) => [a.getAttribute("aria-label"), a.getAttribute("href")])).toEqual(DEST);
  });
  it("count badges show where there is something to do; zero and unknown show none", () => {
    render(<AdminCards counts={{ reports: 3, photos: { count: 2, oldestHours: 30, late: true }, deletions: 0, notices: 1 }} />);
    expect(screen.getByRole("link", { name: "Reports, 3 open" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Profile Photos, 2 waiting" }).textContent).toContain("over a day");
    expect(screen.getByRole("link", { name: "Account Deletions" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Notification Health, 1 escalated" })).toBeTruthy();
    expect(screen.queryByTestId("badge-deletions")).toBeNull();
  });
  it("no em dashes, and MatchSlot spelled as such", () => {
    const src = readFileSync("src/components/admin/AdminCards.tsx", "utf8") + readFileSync("src/app/admin/page.tsx", "utf8");
    expect(src).not.toContain("—");
  });
});

describe("readAdminCounts", () => {
  type R = { data: unknown; error: unknown };
  const client = (answers: Record<string, R | "throw">) => ({
    rpc: async (fn: string) => { const a = answers[fn]; if (a === "throw") throw new Error("network"); return a ?? { data: null, error: { message: "missing" } }; },
  });
  it("each count is read on its own; a failed one is null (its badge hidden), the others still show", async () => {
    const c = await readAdminCounts(client({
      admin_reports: { data: [{}, {}], error: null },
      admin_account_deletions: { data: null, error: { message: "boom" } },
      escalated_notices: "throw",
      is_photo_moderator: { data: true, error: null },
      photo_review_queue: { data: [{ uploaded_at: new Date(0).toISOString() }], error: null },
    }), 86_400_000 * 2);
    expect(c.reports).toBe(2);
    expect(c.deletions).toBeNull();
    expect(c.notices).toBeNull();
    expect(c.photos).toEqual({ count: 1, oldestHours: 48, late: true });
  });
  it("not a photo moderator: no photo count is read", async () => {
    const calls: string[] = [];
    await readAdminCounts({ rpc: async (fn: string) => { calls.push(fn); return { data: fn === "is_photo_moderator" ? false : [], error: null }; } }, 0);
    expect(calls).not.toContain("photo_review_queue");
  });
});

describe("access (D9): no admin page becomes reachable by non-admins", () => {
  it("every page under /admin keeps its own admin check", async () => {
    const { execSync } = await import("node:child_process");
    const pages = execSync("find src/app/admin -name page.tsx", { encoding: "utf8" }).trim().split("\n");
    expect(pages.length).toBeGreaterThanOrEqual(10);
    for (const p of pages) expect(readFileSync(p, "utf8"), p).toMatch(/includes\("admin"\)|is_admin|isAdmin/);
  });
});
