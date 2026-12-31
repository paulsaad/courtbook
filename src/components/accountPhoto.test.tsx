// @vitest-environment jsdom
/**
 * 19 Dec (Paul): the account picture in the top bar is the approved profile photo when there is one, initials
 * otherwise, and follows an added, replaced or removed photo at once, for the signed-in account only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => <a href={href} {...rest}>{children}</a> }));
const nav = vi.hoisted(() => ({ path: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path }));
type U = { id: string; email: string };
const db = vi.hoisted(() => ({ user: null as null | U, photo: {} as Record<string, number | null>, failPhoto: false }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: db.user } }) },
    rpc: async (fn: string) => {
      if (fn === "my_photo") {
        if (db.failPhoto) return { data: null, error: { code: "XX000", message: "boom" } };
        const v = db.photo[db.user?.id ?? ""] ?? null;
        return { data: [{ state: v ? "approved" : "none", approved_version: v, pending_version: null, declined_version: null }], error: null };
      }
      return { data: { notices: 0, messages: 0 }, error: null };
    },
    from: (table: string) => ({
      select: () => ({
        eq: () => table === "notifications" ? { is: async () => ({ count: 0 }) } : { maybeSingle: async () => ({ data: { name: db.user?.id === "rana" ? "Rana Haddad" : "Karim Saleh" }, error: null }) },
      }),
    }),
  }),
}));
import TabBar from "./TabBar";
import { announceMyPhoto } from "@/lib/playerPhoto/myPhotoEvent";

const RANA = { id: "rana", email: "rana@example.com" }, KARIM = { id: "karim", email: "karim@example.com" };
const picture = () => document.querySelector('header [data-testid="account-photo"]') as HTMLImageElement | null;
const initials = () => document.querySelector('header [data-testid="account-initials"]')?.textContent ?? null;

beforeEach(() => { db.user = RANA; db.photo = { rana: 3, karim: null }; db.failPhoto = false; nav.path = "/"; });
afterEach(cleanup);

describe("top bar account picture", () => {
  it("shows the approved photo when there is one, with no initials", async () => {
    render(<TabBar />);
    await waitFor(() => expect(picture()?.getAttribute("src")).toBe("/api/player-photo/rana?v=3"));
    expect(initials()).toBeNull();
  });

  it("no photo: the initials", async () => {
    db.user = KARIM;
    render(<TabBar />);
    await waitFor(() => expect(initials()).toBe("KS"));
    expect(picture()).toBeNull();
  });

  it("added, replaced, removed on the profile page: the picture follows at once", async () => {
    db.photo.rana = null;
    render(<TabBar />);
    await waitFor(() => expect(initials()).toBe("RH"));
    act(() => announceMyPhoto({ userId: "rana", version: 4 }));
    expect(picture()?.getAttribute("src")).toBe("/api/player-photo/rana?v=4");
    act(() => announceMyPhoto({ userId: "rana", version: 5 }));
    expect(picture()?.getAttribute("src")).toBe("/api/player-photo/rana?v=5");
    act(() => announceMyPhoto({ userId: "rana", version: null }));
    expect(picture()).toBeNull();
    expect(initials()).toBe("RH");
  });

  it("an announcement for another account changes nothing", async () => {
    render(<TabBar />);
    await waitFor(() => expect(picture()?.getAttribute("src")).toBe("/api/player-photo/rana?v=3"));
    act(() => announceMyPhoto({ userId: "karim", version: 9 }));
    expect(picture()?.getAttribute("src")).toBe("/api/player-photo/rana?v=3");
  });

  it("a picture that cannot be loaded falls back to the initials", async () => {
    render(<TabBar />);
    await waitFor(() => expect(picture()).not.toBeNull());
    fireEvent.error(picture()!);
    expect(initials()).toBe("RH");
  });

  it("a failed photo read keeps what is shown; an account switch never shows the previous photo", async () => {
    const { rerender } = render(<TabBar />);
    await waitFor(() => expect(picture()?.getAttribute("src")).toBe("/api/player-photo/rana?v=3"));
    db.failPhoto = true; nav.path = "/courts";
    await act(async () => { rerender(<TabBar />); });
    expect(picture()?.getAttribute("src")).toBe("/api/player-photo/rana?v=3");
    db.user = KARIM; nav.path = "/";
    await act(async () => { rerender(<TabBar />); });
    await waitFor(() => expect(initials()).toBe("KS"));
    expect(picture()).toBeNull();
  });
});
