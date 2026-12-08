// @vitest-environment jsdom
// 0.8.0 plan §2.4: the website's read rules through the real components (SeenProvider, SeenZone, ActivityList), with a
// controllable IntersectionObserver, page visibility, focus and browser account.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { SeenProvider, SeenZone, halfSeen } from "./Seen";
import { NOTICES_READ_EVENT } from "@/lib/noticeRead";
import { gameNoticeZones, GAME_KIND_ZONE } from "@/lib/seen/readRules";

vi.mock("next/link", () => ({ default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => { throw new Error("tests pass their own client"); } }));

// ---- a controllable IntersectionObserver: show(zone, ratio) ----------------------------------------------------------
const observers = new Map<Element, (e: IntersectionObserverEntry[]) => void>();
class FakeIO {
  constructor(private cb: (e: IntersectionObserverEntry[]) => void) {}
  observe(el: Element) { observers.set(el, this.cb); }
  disconnect() { for (const [el, cb] of observers) if (cb === this.cb) observers.delete(el); }
  unobserve() {}
  takeRecords() { return []; }
}
function show(zone: string, ratio: number) {
  const el = document.querySelector(`[data-seen-zone="${zone}"]`);
  if (!el) throw new Error(`no zone ${zone}`);
  const cb = observers.get(el);
  if (!cb) throw new Error(`zone ${zone} not observed`);
  act(() => cb([{ isIntersecting: ratio > 0, intersectionRatio: ratio, intersectionRect: { height: ratio * 100 }, rootBounds: { height: 800 } } as unknown as IntersectionObserverEntry]));
}
let focused = true;
function setVisibility(v: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => v });
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
}

function client(opts: { user?: string | null } = {}) {
  const calls: { p_items: { id: string; rev: number }[]; p_read_via: string }[] = [];
  let authCb: ((e: string, s: { user?: { id: string } } | null) => void) | null = null;
  const c = {
    user: opts.user === undefined ? "u1" : opts.user,
    rpc: async (_fn: string, args: { p_items: { id: string; rev: number }[]; p_read_via: string }) => { calls.push(args); return { data: { marked: args.p_items.length, stale: [], unknown: [] }, error: null }; },
    auth: {
      getUser: async () => ({ data: { user: c.user ? { id: c.user } : null } }),
      onAuthStateChange: (cb: typeof authCb) => { authCb = cb; return { data: { subscription: { unsubscribe: () => { authCb = null; } } } }; },
    },
  };
  return { c, calls, switchTo: (id: string | null) => { c.user = id; act(() => authCb?.(id ? "SIGNED_IN" : "SIGNED_OUT", id ? { user: { id } } : null)); } };
}
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  observers.clear();
  focused = true;
  vi.stubGlobal("IntersectionObserver", FakeIO);
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const J = { id: "j1", rev: 1 }, S = { id: "s1", rev: 3 };
function GamePage({ c, byZone }: { c: ReturnType<typeof client>["c"]; byZone: Record<string, { id: string; rev: number }[]> }) {
  return (
    <SeenProvider userId="u1" readVia="web-game" byZone={byZone} client={c as never}>
      <SeenZone zones={["status", "court"]}><div>header</div></SeenZone>
      <ul><SeenZone as="li" zones={["request:p9"]}>Pat wants to join</SeenZone></ul>
    </SeenProvider>
  );
}

describe("game page (W2 removed)", () => {
  it("open with the request row off screen: nothing is marked, however long; the header's own notice is", async () => {
    const { c, calls } = client();
    render(<GamePage c={c} byZone={{ "request:p9": [J], status: [S] }} />);
    show("status|court", 1);
    show("request:p9", 0);
    await tick(10_000);
    expect(calls).toEqual([{ p_items: [S], p_read_via: "web-game" }]);
  });

  it("the request row scrolled half into view for 1 s: exactly that (id, rev) is marked, and the counts are told", async () => {
    const { c, calls } = client();
    const told = vi.fn(); window.addEventListener(NOTICES_READ_EVENT, told);
    render(<GamePage c={c} byZone={{ "request:p9": [J] }} />);
    show("request:p9", 0.4);
    await tick(5000);
    expect(calls).toEqual([]);   // 40 % is not "seen"
    show("request:p9", 0.6);
    await tick(1000);
    expect(calls).toEqual([{ p_items: [J], p_read_via: "web-game" }]);
    expect(told).toHaveBeenCalledTimes(1);
    window.removeEventListener(NOTICES_READ_EVENT, told);
  });

  it("a hidden tab, or a blurred window, cancels the timer; nothing is marked until it is active and seen again", async () => {
    const { c, calls } = client();
    render(<GamePage c={c} byZone={{ "request:p9": [J] }} />);
    show("request:p9", 1);
    await tick(600);
    setVisibility("hidden");
    await tick(5000);
    expect(calls).toEqual([]);
    setVisibility("visible");
    await tick(600);
    focused = false;
    act(() => { window.dispatchEvent(new Event("blur")); });
    await tick(5000);
    expect(calls).toEqual([]);
    focused = true;
    act(() => { window.dispatchEvent(new Event("focus")); });
    await tick(1000);
    expect(calls).toHaveLength(1);
  });

  it("another account signs in in this browser: nothing is marked for either account", async () => {
    const { c, calls, switchTo } = client();
    render(<GamePage c={c} byZone={{ "request:p9": [J] }} />);
    show("request:p9", 1);
    await tick(500);
    switchTo("u2");
    await tick(10_000);
    expect(calls).toEqual([]);
  });

  it("the account in the browser differs at send time (signed in elsewhere in another tab): nothing is sent", async () => {
    const { c, calls } = client({ user: "u2" });
    render(<GamePage c={c} byZone={{ "request:p9": [J] }} />);
    show("request:p9", 1);
    await tick(10_000);
    expect(calls).toEqual([]);
  });

  it("the 'New' mark is shown for unread content and stays for the visit after the mark", async () => {
    const { c } = client();
    render(<GamePage c={c} byZone={{ "request:p9": [J] }} />);
    const row = () => document.querySelector('[data-seen-zone="request:p9"]')!;
    expect(row().getAttribute("data-seen-new")).toBe("true");
    expect(row().textContent).toContain("New");
    show("request:p9", 1);
    await tick(1000);
    expect(row().getAttribute("data-seen-new")).toBe("true");
    expect(document.querySelector('[data-seen-zone="status|court"]')!.getAttribute("data-seen-new")).toBeNull();
  });
});

describe("the per-kind map", () => {
  it("a join request is matched by its requester; one without a requester, or an unknown kind, is never marked by the game page", () => {
    expect(gameNoticeZones([
      { id: "1", rev: 1, kind: "join_request", actor_id: "p9" },
      { id: "2", rev: 1, kind: "join_request", actor_id: null },
      { id: "3", rev: 2, kind: "some_new_kind", actor_id: null },
      { id: "4", rev: 1, kind: "match_cancelled", actor_id: null },
      { id: "5", kind: "player_joined" },
    ])).toEqual({ "request:p9": [{ id: "1", rev: 1 }], cancelled: [{ id: "4", rev: 1 }] });
  });
  it("the map is exactly the plan's §2.2 table", () => {
    expect(Object.keys(GAME_KIND_ZONE).sort()).toEqual(["booking_moved", "booking_unlinked", "court_lost", "court_resolved", "join_accepted",
      "join_declined", "join_request", "match_cancelled", "match_full_waiting", "player_joined", "player_left", "player_removed"]);
  });
  it("half seen: 50 % of the zone, or half the window for a zone taller than the window", () => {
    const e = (ratio: number, h: number) => ({ isIntersecting: ratio > 0, intersectionRatio: ratio, intersectionRect: { height: h }, rootBounds: { height: 800 } }) as never;
    expect(halfSeen(e(0.5, 10))).toBe(true);
    expect(halfSeen(e(0.49, 10))).toBe(false);
    expect(halfSeen(e(0.3, 400))).toBe(true);   // a long players list filling half the window
    expect(halfSeen(e(0, 0))).toBe(false);
  });
});

describe("server renders mark nothing (W1, W2)", () => {
  it("neither page calls mark_notices_read_v or the legacy mark, on the server", () => {
    for (const f of ["src/app/notifications/page.tsx", "src/app/matches/[id]/page.tsx"]) {
      const src = readFileSync(f, "utf8").replace(/^\s*\/\/.*$/gm, "");
      expect(src, f).not.toMatch(/mark_notices_read|mark_notifications_read|markGameNoticesRead/);
    }
  });
  it("no other server page marks notices read", async () => {
    const { execSync } = await import("node:child_process");
    const hits = execSync(`grep -rlE "mark_notices_read|mark_notifications_read" src/app --include=page.tsx --include=route.ts || true`, { encoding: "utf8" }).trim();
    expect(hits).toBe("");
  });
});
