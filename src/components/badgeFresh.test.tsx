// @vitest-environment jsdom
/**
 * H18 (Session B's round 5, Paul 26 Nov; since 5 Dec the count is on the Bell, not Profile): the badge read the unread count only when the path changed, so
 * notices read or received on another device left it stale after a return. It now re-reads on return to the page
 * and after a game page marked its notices read (H11). Since the review of #285 (finding 3) also while it stays open:
 * Realtime invalidation and a 30 s poll while visible.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("next/navigation", () => ({ usePathname: () => "/matches/A" }));
const db = vi.hoisted(() => ({ unread: 4, reads: 0, fail: false, channels: [] as string[], fire: null as null | (() => void) }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "rana" } } }) },
    // Realtime: the channel the bar subscribes to, and a way to fire a change on it
    channel: (name: string) => { db.channels.push(name); const ch = { on: (_t: string, _f: unknown, cb: () => void) => { db.fire = cb; return ch; }, subscribe: () => ch }; return ch; },
    removeChannel: () => {},
    rpc: async () => { db.reads++; return db.fail ? { data: null, error: { message: "Failed to fetch" } } : { data: { notices: db.unread, messages: 0 }, error: null }; },
  }),
}));
import TabBar from "./TabBar";
import NoticesRead from "@/app/matches/[id]/NoticesRead";
import { NOTICES_READ_EVENT } from "@/lib/noticeRead";

const badge = () => screen.queryByRole("link", { name: /^Notifications, \d+ unread$/ })?.getAttribute("aria-label") ?? "none";
const setVisibility = (v: "visible" | "hidden") => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => v }); document.dispatchEvent(new Event("visibilitychange")); };
beforeEach(() => { db.unread = 4; db.reads = 0; db.fail = false; db.channels = []; db.fire = null; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("unread badge (H18)", () => {
  it("returning to the page re-reads the count (notices read on another device)", async () => {
    render(<TabBar />);
    await waitFor(() => expect(badge()).toBe("Notifications, 4 unread"));
    setVisibility("hidden");
    db.unread = 0;
    await act(async () => { setVisibility("visible"); });
    await waitFor(() => expect(badge()).toBe("none"));
  });
  it("a game page that marked its notices read updates the badge without a path change (H11 with a #91 refresh)", async () => {
    render(<TabBar />);
    await waitFor(() => expect(badge()).toBe("Notifications, 4 unread"));
    db.unread = 1;   // game A's 3 were marked; game B's 1 stays
    await act(async () => { window.dispatchEvent(new Event(NOTICES_READ_EVENT)); });
    await waitFor(() => expect(badge()).toBe("Notifications, 1 unread"));
  });
  it("while the page stays open and visible, the counts are re-read every 30 s (review of #285, finding 3); hidden: never", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "setTimeout"] });
    setVisibility("visible");
    render(<TabBar />);
    await vi.waitFor(() => expect(db.reads).toBe(1));
    db.unread = 7;   // received meanwhile, with no navigation and no Realtime
    await act(async () => { vi.advanceTimersByTime(30_000); });
    await vi.waitFor(() => expect(db.reads).toBe(2));
    vi.useRealTimers();
    await waitFor(() => expect(badge()).toBe("Notifications, 7 unread"));
    vi.useFakeTimers({ toFake: ["setInterval", "setTimeout"] });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    await act(async () => { vi.advanceTimersByTime(10 * 60_000); });
    expect(db.reads).toBe(2);
  });
  it("a Realtime change to the player's own notices re-reads the counts at once", async () => {
    render(<TabBar />);
    await waitFor(() => expect(badge()).toBe("Notifications, 4 unread"));
    await waitFor(() => expect(db.channels).toEqual(["notices:rana"]));
    db.unread = 5;
    await act(async () => { db.fire?.(); });
    await waitFor(() => expect(badge()).toBe("Notifications, 5 unread"));
  });
  it("a count that can't be read on return keeps the badge (it used to drop to 0)", async () => {
    render(<TabBar />);
    await waitFor(() => expect(badge()).toBe("Notifications, 4 unread"));
    db.fail = true;
    await act(async () => { setVisibility("visible"); });
    await waitFor(() => expect(db.reads).toBe(2));
    expect(badge()).toBe("Notifications, 4 unread");
  });
});

describe("NoticesRead (the game page's signal)", () => {
  it("signals only when the page marked something, and again when a refresh marks new ones", () => {
    const seen = vi.fn(); window.addEventListener(NOTICES_READ_EVENT, seen);
    const { rerender } = render(<NoticesRead marked="" />);
    expect(seen).toHaveBeenCalledTimes(0);
    rerender(<NoticesRead marked="a1,a2" />);
    expect(seen).toHaveBeenCalledTimes(1);
    rerender(<NoticesRead marked="a1,a2" />);
    expect(seen).toHaveBeenCalledTimes(1);
    rerender(<NoticesRead marked="a3" />);
    expect(seen).toHaveBeenCalledTimes(2);
    window.removeEventListener(NOTICES_READ_EVENT, seen);
  });
});
