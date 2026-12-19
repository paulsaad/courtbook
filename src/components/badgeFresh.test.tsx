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
const db = vi.hoisted(() => ({ unread: 4, reads: 0, fail: false, channels: [] as string[], fire: null as null | (() => void), status: null as null | ((s: string) => void) }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "rana" } } }) },
    // Realtime: the channel the bar subscribes to, and a way to fire a change on it
    channel: (name: string) => { db.channels.push(name); const ch = { on: (_t: string, _f: unknown, cb: () => void) => { db.fire = cb; return ch; }, subscribe: (st?: (s: string) => void) => { db.status = st ?? null; return ch; } }; return ch; },
    removeChannel: () => {},
    // 19 Dec: the account picture's own read (my_photo) is not a count read
    rpc: async (fn?: string) => { if (fn === "my_photo") return { data: [], error: null }; db.reads++; return db.fail ? { data: null, error: { message: "Failed to fetch" } } : { data: { notices: db.unread, messages: 0 }, error: null }; },
  }),
}));
import TabBar from "./TabBar";
import { NOTICES_READ_EVENT } from "@/lib/noticeRead";

const badge = () => screen.queryByRole("link", { name: /^Notifications, \d+ unread$/ })?.getAttribute("aria-label") ?? "none";
const setVisibility = (v: "visible" | "hidden") => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => v }); document.dispatchEvent(new Event("visibilitychange")); };
beforeEach(() => { db.unread = 4; db.reads = 0; db.fail = false; db.channels = []; db.fire = null; db.status = null; });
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

describe("0.8.0 counters (plan §2.4 item 4)", () => {
  it("the browser coming back online re-reads both counts at once", async () => {
    render(<TabBar />);
    await waitFor(() => expect(badge()).toBe("Notifications, 4 unread"));
    db.unread = 6;
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(badge()).toBe("Notifications, 6 unread"));
  });
  it("Realtime (re)joining (SUBSCRIBED) re-reads the counts: what changed while it was down shows at once", async () => {
    render(<TabBar />);
    await waitFor(() => expect(badge()).toBe("Notifications, 4 unread"));
    await waitFor(() => expect(db.status).not.toBeNull());
    db.unread = 2;
    await act(async () => { db.status?.("CHANNEL_ERROR"); });
    expect(badge()).toBe("Notifications, 4 unread");
    await act(async () => { db.status?.("SUBSCRIBED"); });
    await waitFor(() => expect(badge()).toBe("Notifications, 2 unread"));
  });
  it("a burst of triggers gives at most 2 reads", async () => {
    render(<TabBar />);
    await waitFor(() => expect(db.reads).toBe(1));
    db.reads = 0;
    await act(async () => {
      for (let i = 0; i < 5; i++) { window.dispatchEvent(new Event("online")); window.dispatchEvent(new Event(NOTICES_READ_EVENT)); }
    });
    await waitFor(() => expect(db.reads).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 200));
    expect(db.reads).toBeLessThanOrEqual(2);
  });
  it("a failed read keeps the counts and is retried once after 5 s", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "setInterval"] });
    setVisibility("visible");
    render(<TabBar />);
    await vi.waitFor(() => expect(db.reads).toBe(1));
    db.fail = true;
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await vi.waitFor(() => expect(db.reads).toBe(2));
    db.fail = false; db.unread = 9;
    await act(async () => { vi.advanceTimersByTime(4900); });
    expect(db.reads).toBe(2);
    await act(async () => { vi.advanceTimersByTime(200); });
    await vi.waitFor(() => expect(db.reads).toBe(3));
    vi.useRealTimers();
    await waitFor(() => expect(badge()).toBe("Notifications, 9 unread"));
  });
});
