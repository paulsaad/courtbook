// @vitest-environment jsdom
/**
 * Review of #235 (4 Dec): the account menu and badge belong to the account signed in NOW. Switching from an established
 * account to a new, incomplete one (no name) resets the name, email and count at once; a failed profile read shows the
 * email alone, never the previous person's name; a read that answers late, for the earlier account, is ignored.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => <a href={href} {...rest}>{children}</a> }));
const nav = vi.hoisted(() => ({ path: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path }));
type U = { id: string; email: string };
const db = vi.hoisted(() => ({
  user: null as null | U,
  names: {} as Record<string, string | null>,
  unread: {} as Record<string, number>,
  failName: new Set<string>(),
  hold: null as null | { id: string; release: () => void },   // delays one account's profile read
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: db.user } }) },
    rpc: async () => ({ data: { notices: db.unread[db.user?.id ?? ""] ?? 0, messages: 0 }, error: null }),   // the caller's own counts
    from: (table: string) => ({
      select: () => ({
        eq: (_c: string, id: string) => table === "notifications"
          ? { is: async () => ({ count: db.unread[id] ?? 0 }) }
          : {
              maybeSingle: async () => {
                if (db.hold?.id === id) await new Promise<void>((r) => { db.hold!.release = r; });
                return db.failName.has(id) ? { data: null, error: { message: "Failed to fetch" } } : { data: { name: db.names[id] ?? null }, error: null };
              },
            },
      }),
    }),
  }),
}));
import TabBar from "./TabBar";

const RANA = { id: "rana", email: "rana@example.com" }, NEW = { id: "new", email: "new@example.com" };
const openMenu = () => fireEvent.click(document.querySelector('header button[aria-haspopup="menu"]')!);
const menuText = () => document.querySelector('[role="menu"]')?.textContent ?? "";
const badge = () => { const l = document.querySelector('header a[href="/notifications"]')?.getAttribute("aria-label"); return l && l !== "Notifications" ? l : null; };

beforeEach(() => {
  db.user = RANA; db.names = { rana: "Rana Haddad", new: null }; db.unread = { rana: 3, new: 0 }; db.failName = new Set(); db.hold = null; nav.path = "/";
});
afterEach(cleanup);

async function switchTo(u: U | null, rerender: (ui: React.ReactElement) => void) {
  db.user = u; nav.path = nav.path === "/" ? "/courts" : "/";   // the bar reloads on navigation, as after a sign-in
  await act(async () => { rerender(<TabBar />); });
}

describe("account menu and badge follow the signed-in identity", () => {
  it("established account → new account without a name: name, email and count are reset, initials from the email", async () => {
    const { rerender } = render(<TabBar />);
    await waitFor(() => expect(badge()).toBe("Notifications, 3 unread"));
    openMenu(); expect(menuText()).toContain("Rana Haddad");
    await switchTo(NEW, rerender);
    await waitFor(() => expect(badge()).toBeNull());
    openMenu();
    await waitFor(() => expect(menuText()).toContain("new@example.com"));
    expect(menuText()).not.toContain("Rana");
    expect(menuText()).not.toContain("rana@example.com");
    expect(document.querySelector("header button[aria-haspopup=\"menu\"]")!.textContent).toContain("N");   // initials from the email
  });

  it("a failed profile read for the new account shows its email alone, never the previous name", async () => {
    const { rerender } = render(<TabBar />);
    await waitFor(() => expect(badge()).toBe("Notifications, 3 unread"));
    db.failName.add("new");
    await switchTo(NEW, rerender);
    openMenu();
    await waitFor(() => expect(menuText()).toContain("new@example.com"));
    expect(menuText()).not.toContain("Rana");
  });

  it("a late answer for the earlier account cannot overwrite the current one", async () => {
    db.hold = { id: "rana", release: () => {} };
    const { rerender } = render(<TabBar />);
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    await switchTo(NEW, rerender);
    await waitFor(() => expect(document.querySelector('header button[aria-haspopup="menu"]')).toBeTruthy());
    await act(async () => { db.hold!.release(); await new Promise((r) => setTimeout(r, 0)); });
    openMenu();
    await waitFor(() => expect(menuText()).toContain("new@example.com"));
    expect(menuText()).not.toContain("Rana");
    expect(badge()).toBeNull();
  });

  it("signing out clears the account; signing in again as the same person shows their own details", async () => {
    const { rerender } = render(<TabBar />);
    await waitFor(() => expect(badge()).toBe("Notifications, 3 unread"));
    await switchTo(null, rerender);
    await waitFor(() => expect(document.querySelector('header a[href="/login"]')).toBeTruthy());
    await switchTo(RANA, rerender);
    await waitFor(() => expect(badge()).toBe("Notifications, 3 unread"));
  });
});
