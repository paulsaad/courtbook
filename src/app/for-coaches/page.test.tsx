// @vitest-environment jsdom
/** 19 Dec (Paul): the Coach side, independent of clubs. Choosing it grants nothing: the button leads to the
 *  application (sign-in, 18+ and verified email checked by the server) unless the account already has a coach profile. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => <a href={href} {...rest}>{children}</a> }));
const s = vi.hoisted(() => ({ user: null as null | { id: string }, mine: {} as unknown, calls: [] as string[] }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: s.user } }) },
    rpc: async (fn: string) => { s.calls.push(fn); return { data: s.mine, error: null }; },
  }),
}));
import ForCoachesPage from "./page";
import { RoleSelector } from "@/components/AudienceSwitch";

afterEach(() => { cleanup(); s.calls = []; });
const page = async () => render(await ForCoachesPage());

describe("For coaches", () => {
  it("signed out: Apply as a coach, nothing read, the Coach side marked current", async () => {
    s.user = null;
    const { container } = await page();
    expect(container.querySelector('[data-testid="coach-apply"]')?.getAttribute("href")).toBe("/coach/apply");
    expect(container.querySelector('[data-testid="coach-apply"]')?.textContent).toBe("Apply as a coach");
    expect(s.calls).toEqual([]);
    expect(container.querySelector('[data-testid="audience-switch"] [aria-current="page"]')?.textContent).toBe("Coach");
  });
  it("an application without a coach profile: back to the application", async () => {
    s.user = { id: "u" }; s.mine = { application: { status: "submitted" }, coach: null };
    const { container } = await page();
    expect(container.querySelector('[data-testid="coach-apply"]')?.textContent).toBe("Your coach application");
    expect(container.querySelector('[data-testid="coach-workspace"]')).toBeNull();
  });
  it("a coach: the workspace", async () => {
    s.user = { id: "u" }; s.mine = { application: { status: "approved" }, coach: { id: "c" } };
    const { container } = await page();
    expect(container.querySelector('[data-testid="coach-workspace"]')?.getAttribute("href")).toBe("/coach/workspace");
  });
  it("promises no fee and no club dependency, and nothing the code lacks", async () => {
    s.user = null;
    const { container } = await page();
    expect(container.textContent).toMatch(/You do not need a club to coach on MatchSlot/);
    expect(container.textContent).not.toMatch(/commission|subscription|online payment/i);
  });
});

describe("Home role selector", () => {
  it("three entry points, same size and weight, the current one filled and marked", () => {
    const { container } = render(<RoleSelector current="player" />);
    const links = [...container.querySelectorAll('[data-testid="role-selector"] a')];
    expect(links.map((a) => [a.textContent?.replace(/\s+/g, " "), a.getAttribute("href")])).toEqual([
      ["PlayerBook courts", "/"], ["CoachManage lessons", "/for-coaches"], ["Club OwnerManage your club", "/for-clubs"]]);
    expect(links.map((a) => a.getAttribute("aria-current"))).toEqual(["page", null, null]);
    const size = (c: string) => c.split(" ").filter((x) => /^(min-h|lg:min-h|px|py|rounded)/.test(x)).join(" ");
    expect(new Set(links.map((a) => size(a.className))).size).toBe(1);   // equal size, padding and shape
  });
});
