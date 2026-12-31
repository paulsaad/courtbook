// @vitest-environment jsdom
/**
 * Phase I-1: desktop shell. Phones keep the bottom tab bar exactly as before (now marked lg:hidden);
 * desktop gets a top bar; sheets close with Esc and, on desktop, keep focus inside.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => <a href={href} {...rest}>{children}</a>,
}));
const nav = vi.hoisted(() => ({ path: "/", user: null as null | { id: string }, unread: 0, messages: 0 }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path }));
const save = vi.hoisted(() => ({ pending: null as null | Promise<unknown> }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: nav.user } }) },
    from: () => ({ select: () => ({ eq: () => ({ is: async () => ({ count: nav.unread }) }) }) }),
    rpc: (fn: string) => fn === "unread_notice_counts" ? Promise.resolve({ data: { notices: nav.unread, messages: nav.messages }, error: null }) : save.pending ?? Promise.resolve({ error: null }),
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));

import TabBar from "./TabBar";
import { WorkNavBar as WorkNav } from "./WorkNav";
import LevelSheet from "./LevelSheet";
import { useDialog } from "./useDialog";

afterEach(cleanup);
const desktop = (on: boolean) => {
  window.matchMedia = ((q: string) => ({ matches: on && q.includes("1024"), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
};

describe("player navigation", () => {
  beforeEach(() => { nav.user = { id: "u1" }; nav.unread = 0; nav.messages = 0; nav.path = "/"; });

  it("signed in: the phone tab bar is unchanged except that it hides from 1024 px; the top bar shows from 1024 px", async () => {
    const { container } = render(<TabBar />);
    await waitFor(() => expect(container.querySelector("nav.fixed.bottom-0")).toBeTruthy());
    const bottom = container.querySelector("nav.fixed.bottom-0")!;
    expect(bottom.className).toContain("lg:hidden");
    expect([...bottom.querySelectorAll("a")].map((a) => a.textContent)).toEqual(["Home", "Courts", "Games", "Bookings", "Profile"]);   // decision A (4 Dec)
    const top = container.querySelector("header")!;
    expect(top.className).toMatch(/(^| )hidden( |$)/);
    expect(top.className).toContain("lg:block");
    const labels = [...top.querySelectorAll("nav a")].map((a) => a.getAttribute("aria-label") ?? a.textContent);
    expect(labels).toEqual(["MatchSlot home", "Home", "Courts", "Find a game", "Bookings", "For coaches", "For clubs", "Notifications", "Messages"]);
    // Profile, Account settings and Sign out are in the account menu (decision B)
    expect(top.querySelector('button[aria-haspopup="menu"]')?.getAttribute("aria-label")).toMatch(/^Account/);   // a11y (WS11): the visible initials are part of the name
  });

  it("Bell and Messages carry their own counts (desktop bar, and the top of Home on a phone); Profile carries none (Paul, 5 Dec)", async () => {
    nav.unread = 3; nav.messages = 2;
    const { container } = render(<TabBar />);
    await waitFor(() => expect(container.querySelector('header a[aria-label="Notifications, 3 unread"]')).toBeTruthy());
    expect(container.querySelector('header a[aria-label="Messages, 2 unread"]')!.getAttribute("href")).toBe("/messages");
    const home = container.querySelector('[data-testid="home-indicators"]')!;
    expect(home.className).toContain("lg:hidden");
    expect([...home.querySelectorAll("a")].map((a) => a.getAttribute("aria-label"))).toEqual(["Notifications, 3 unread", "Messages, 2 unread"]);
    // Profile always opens Profile (decision A) and has no count, no badge
    const profile = container.querySelector('nav.fixed.bottom-0 a[href="/profile"]')!;
    expect(profile.getAttribute("aria-label")).toBeNull();
    expect(profile.textContent).toBe("Profile");
    expect(container.querySelector('nav.fixed.bottom-0 a[href="/notifications"]')).toBeNull();
  });
  it("the Home indicators show on Home only, and the counts cap at 99+", async () => {
    nav.unread = 120; nav.path = "/play";
    const { container } = render(<TabBar />);
    await waitFor(() => expect(container.querySelector('header a[aria-label="Notifications, 120 unread"]')?.textContent).toBe("99+"));
    expect(container.querySelector('[data-testid="home-indicators"]')).toBeNull();
  });

  it("signed out: four phone tabs, the last is Sign in (decision A); the desktop bar offers only visitor pages and Sign in", async () => {
    nav.user = null;
    const { container } = render(<TabBar />);
    await waitFor(() => expect(container.querySelector("header")).toBeTruthy());
    expect([...container.querySelectorAll("nav.fixed.bottom-0 a")].map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["Home", "/"], ["Courts", "/courts"], ["Games", "/play"], ["Sign in", "/login"]]);
    const hrefs = [...container.querySelectorAll("header a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["#main", "/", "/", "/courts", "/play", "/for-coaches", "/for-clubs", "/login"]);
  });

  it.each([
    ["/staff/batroun", false, false], ["/admin/reports", false, false], ["/login", false, false], ["/pay/x", false, false],
    ["/coach", false, true], ["/play", true, true], ["/matches/1", true, true], ["/club/batroun", true, true],
  ])("%s: phone tab bar %s, desktop top bar %s", async (path, phone, top) => {
    nav.path = path;
    const { container } = render(<TabBar />);
    await waitFor(() => expect(nav.user).toBeTruthy());
    await new Promise((r) => setTimeout(r, 0));
    expect(!!container.querySelector("nav.fixed.bottom-0")).toBe(phone);
    expect(!!container.querySelector("header")).toBe(top);
  });

  it("marks the current page for screen readers", async () => {
    nav.path = "/matches/abc";
    render(<TabBar />);
    await waitFor(() => expect(screen.getByText("Find a game").getAttribute("aria-current")).toBe("page"));
  });
});

describe("staff and admin desktop bar", () => {
  it("staff, a member (owner): overview, calendar, bookings, money, payments, reports, settings of that club, and a way back to the player side", () => {
    const { container } = render(<WorkNav area="staff" slug="batroun" clubName="Batroun Padel & Tennis Club" active="payments" viewer={{ kind: "member", rank: 3 }} />);
    expect(container.querySelector("header")!.className).toContain("lg:block");
    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/", "/staff/batroun/overview", "/staff/batroun", "/staff/batroun/bookings", "/staff/batroun/money",
      "/staff/batroun/payments", "/staff/batroun/reports", "/staff/batroun/settings", "/me", "/profile"]);
    expect(screen.getByText("Payments").getAttribute("aria-current")).toBe("page");
  });
  it("staff bar, the platform admin (not a member, D-A1): only the desk pages it can open (0.9.0 acceptance blocker, 15 Dec)", () => {
    const { container } = render(<WorkNav area="staff" slug="batroun" clubName="Batroun" active="calendar" viewer={{ kind: "admin" }} />);
    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/", "/staff/batroun", "/staff/batroun/payments", "/staff/batroun/settings", "/me", "/profile"]);
  });
  it("staff bar, viewer unknown (a read failed) or not given: the calendar only (reviewer, 16 Dec)", () => {
    for (const viewer of [{ kind: "unknown" } as const, undefined]) {
      const { container, unmount } = render(<WorkNav area="staff" slug="batroun" clubName="Batroun" active="calendar" viewer={viewer} />);
      const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
      expect(hrefs).toEqual(["/", "/staff/batroun", "/me", "/profile"]);
      unmount();
    }
  });
  it("admin (D9; 0154): phones get Dashboard, Applications and Profile; desktop: Dashboard, the nine areas once each (0150: Applications; 0159: Coaches), and Profile", () => {
    const { container } = render(<WorkNav area="admin" active="reports" />);
    const [phone, desktop] = [...container.querySelectorAll("header")];
    expect(phone.className).toContain("lg:hidden");
    expect(desktop.className).toContain("lg:block");
    const hrefs = (h: Element) => [...h.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs(phone)).toEqual(["/", "/admin", "/admin/applications", "/profile"]);
    expect(hrefs(desktop)).toEqual(["/", "/admin", "/admin/applications", "/admin/coach-applications", "/admin/clubs", "/admin/payments", "/admin/reports", "/admin/photos", "/admin/sports", "/admin/deletions", "/admin/notices", "/profile"]);
    expect(new Set(hrefs(desktop)).size).toBe(hrefs(desktop).length);   // no destination twice
    expect(screen.getAllByText("Dashboard").every((a) => a.getAttribute("aria-current") === null)).toBe(true);
    cleanup();
    render(<WorkNav area="admin" active="dashboard" />);
    expect(screen.getAllByText("Dashboard").every((a) => a.getAttribute("aria-current") === "page")).toBe(true);
  });
  it("0154: Applications shows the applications waiting, on the desktop bar and the phone bar", () => {
    render(<WorkNav area="admin" active="clubs" pendingApplications={3} />);
    expect(screen.getByText("Applications (3)")).toBeTruthy();
    expect(screen.getByTestId("admin-bar-applications").textContent).toBe("Applications3");
    cleanup();
    render(<WorkNav area="admin" active="clubs" pendingApplications={null} />);
    expect(screen.queryByText(/Applications \(/)).toBeNull();
  });
  it("admin: Reports shows the open count when there is one, and no count when unknown or zero", () => {
    render(<WorkNav area="admin" active="clubs" openReports={4} />);
    expect(screen.getByText("Reports (4 open)")).toBeTruthy();
    cleanup();
    render(<WorkNav area="admin" active="clubs" openReports={null} />);
    expect(screen.getByText("Reports")).toBeTruthy();
    cleanup();
    render(<WorkNav area="admin" active="clubs" openReports={0} />);
    expect(screen.getByText("Reports")).toBeTruthy();
  });
});

function Sheet({ busy = false, modal = true }: { busy?: boolean; modal?: boolean }) {
  const [open, setOpen] = useState(true);
  const ref = useDialog<HTMLDivElement>(open, () => setOpen(false), { canClose: !busy, modal });
  return (
    <>
      <button>outside</button>
      {open && <div ref={ref} data-testid="panel"><button>first</button><button>last</button></div>}
    </>
  );
}

describe("sheets: Esc and focus", () => {
  it("Esc closes", () => {
    desktop(false);
    render(<Sheet />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("panel")).toBeNull();
  });
  it("Esc does nothing while saving", () => {
    desktop(true);
    render(<Sheet busy />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByTestId("panel")).toBeTruthy();
  });
  it.each([[false, "phone"], [true, "desktop"]])("modal (%s / %s): focus moves into the panel and Tab wraps inside it", (wide) => {
    desktop(wide as boolean);
    render(<Sheet />);
    expect(document.activeElement).toBe(screen.getByTestId("panel"));
    screen.getByText("last").focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByText("first"));
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(screen.getByText("last"));
  });
  it("focus that lands behind a modal panel is brought back, and Tab from outside enters the panel", () => {
    desktop(true);
    render(<Sheet />);
    screen.getByText("outside").focus();
    expect(document.activeElement).toBe(screen.getByTestId("panel"));
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByText("first"));
  });
  it("focus returns to where it was when the sheet closes", () => {
    desktop(true);
    function Opener() {
      const [open, setOpen] = useState(false);
      const ref = useDialog<HTMLDivElement>(open, () => setOpen(false));
      return <><button onClick={() => setOpen(true)}>open</button>{open && <div ref={ref} data-testid="p"><button>x</button></div>}</>;
    }
    render(<Opener />);
    const opener = screen.getByText("open");
    opener.focus(); fireEvent.click(opener);
    expect(document.activeElement).toBe(screen.getByTestId("p"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.activeElement).toBe(opener);
  });
  it("desktop, non-modal panel (club booking card): focus stays where it was", () => {
    desktop(true);
    render(<Sheet modal={false} />);
    expect(document.activeElement).toBe(document.body);
  });
});

describe("page containers: phones keep max-w-md; tablet and desktop widen", () => {
  const files: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith(".tsx") && !p.endsWith(".test.tsx")) files.push(p); } };
  walk("src");
  it("every <main> that is max-w-md on phones also has a tablet width (md:) and a desktop width (lg:)", () => {
    const narrow = files.flatMap((p) => [...readFileSync(p, "utf8").matchAll(/<main className="([^"]*)"/g)].map((m) => ({ p, c: m[1] })))
      .filter(({ c }) => /(^| )max-w-md( |$)/.test(c));
    expect(narrow.length).toBeGreaterThan(15);
    for (const { p, c } of narrow) {
      expect(c, p).toMatch(/ md:max-w-2xl/);
      expect(c, p).toMatch(/ lg:max-w-(\[720px\]|\[880px\]|3xl)/);
    }
  });
});

describe("a sheet cannot be dismissed while saving (level sheet)", () => {
  it("backdrop, Close, Cancel and Esc do nothing until the save finishes; it is a labelled modal dialog", async () => {
    desktop(false);
    let finish!: (v: unknown) => void;
    save.pending = new Promise((r) => { finish = r; });
    const onClose = vi.fn();
    const { container } = render(<LevelSheet sport="padel" sportName="Padel" current={4} onClose={onClose} onSaved={() => {}} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-label")).toBe("Padel level");
    fireEvent.click(screen.getByText("Clear level"));
    await waitFor(() => expect((screen.getByText("Close") as HTMLButtonElement).disabled).toBe(true));
    fireEvent.click(container.firstChild as HTMLElement);
    fireEvent.click(screen.getByText("Close"));
    fireEvent.click(screen.getByText("Cancel"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    finish({ error: { message: "x" } });
    await waitFor(() => expect((screen.getByText("Close") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(container.firstChild as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(1);
    save.pending = null;
  });
});

describe("Home header: one identity, one Sign in and one bell per screen size (visual design v1, 4 Dec)", () => {
  const src = readFileSync("src/app/page.tsx", "utf8") + readFileSync("src/components/HomeClient.tsx", "utf8");
  const top = readFileSync("src/components/TabBar.tsx", "utf8");
  it("the phone Home header has the lockup (emblem, MatchSlot, slogan) only below 1024 px; the desktop bar has its own", () => {
    expect(src).toMatch(/<div className="[^"]*\blg:hidden"><HomeLockup \/><\/div>/);
    expect(top).toMatch(/hidden h-24 [^"]*lg:block/);                                        // the top bar exists only from 1024 px
    expect(top).toMatch(/<BarLockup \/>/);
  });
  it("Sign in is the phone tab bar's last tab when signed out and the desktop bar's button; not repeated on Home", () => {
    expect(src).not.toMatch(/href="\/login"/);
    expect(top).toMatch(/<Link href="\/login"[^>]*>Sign in<\/Link>/);
  });
});

