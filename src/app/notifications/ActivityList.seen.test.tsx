// @vitest-environment jsdom
// 0.8.0 plan §2.2 rule 3 / §2.4 (W1 removed): the Bell's list marks only the rows that were on screen.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import ActivityList, { type Note } from "./ActivityList";

vi.mock("next/link", () => ({ default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => <a href={href} {...rest}>{children}</a> }));
const db = vi.hoisted(() => ({ calls: [] as { p_items: { id: string; rev: number }[]; p_read_via: string }[] }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    rpc: async (_f: string, args: { p_items: { id: string; rev: number }[]; p_read_via: string }) => { db.calls.push(args); return { data: { marked: args.p_items.length, stale: [] }, error: null }; },
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
  }),
}));
const observers = new Map<Element, (e: IntersectionObserverEntry[]) => void>();
class FakeIO {
  constructor(private cb: (e: IntersectionObserverEntry[]) => void) {}
  observe(el: Element) { observers.set(el, this.cb); }
  disconnect() { for (const [el, cb] of observers) if (cb === this.cb) observers.delete(el); }
  unobserve() {} takeRecords() { return []; }
}
const show = (id: string, on: boolean) => {
  const el = document.querySelector(`[data-seen-zone="row:${id}"]`)!;
  act(() => observers.get(el)!([{ isIntersecting: on, intersectionRatio: on ? 1 : 0, intersectionRect: { height: on ? 60 : 0 }, rootBounds: { height: 800 } } as unknown as IntersectionObserverEntry]));
};
beforeEach(() => {
  vi.useFakeTimers(); observers.clear(); db.calls = [];
  vi.stubGlobal("IntersectionObserver", FakeIO);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const rows: Note[] = Array.from({ length: 30 }, (_, i) => ({ id: `n${i}`, kind: "join_request", match_id: "m", body: `Request ${i}`, created_at: "2026-12-06T10:00:00Z", read_at: i === 2 ? "2026-12-06T11:00:00Z" : null, rev: i === 5 ? 4 : 1 }));
const marked = () => db.calls.flatMap((c) => c.p_items.map((i) => `${i.id}@${i.rev}`)).sort();

describe("Bell list", () => {
  it("30 notices, 8 on screen: only those (unread, exact versions) are marked; scrolling marks the next ones", async () => {
    render(<ActivityList initial={rows} userId="u1" />);
    for (let i = 0; i < 8; i++) show(`n${i}`, true);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(marked()).toEqual(["n0@1", "n1@1", "n3@1", "n4@1", "n5@4", "n6@1", "n7@1"]);   // n2 was already read
    expect(db.calls.every((c) => c.p_read_via === "web-bell")).toBe(true);
    for (let i = 0; i < 8; i++) show(`n${i}`, false);
    for (let i = 8; i < 12; i++) show(`n${i}`, true);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(marked()).toHaveLength(11);
    expect(marked()).not.toContain("n20@1");
  });
  it("opening the page alone marks nothing", async () => {
    render(<ActivityList initial={rows} userId="u1" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(db.calls).toEqual([]);
  });
  it("without the account (another list), nothing is ever marked", async () => {
    render(<ActivityList initial={rows} />);
    expect(document.querySelector("[data-seen-zone]")).not.toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(db.calls).toEqual([]);
  });
});
