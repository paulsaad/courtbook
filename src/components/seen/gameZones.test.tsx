// @vitest-environment jsdom
// 0.8.0 read rules, review of 7 Dec (§7): each game notice is read only where its content is shown. Status changes,
// court changes and cancellation are tested separately; a zone exists only while it shows that content.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { GameHero } from "@/components/GameHero";
import { SeenProvider } from "./Seen";
import { gameNoticeZones, GAME_KIND_ZONE } from "@/lib/seen/readRules";
import type { MatchRow } from "@/components/MatchBoard";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/" }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: async () => ({ data: null, error: null }) }) }));
const MatchActions = (await import("@/app/matches/[id]/MatchActions")).default;

const observers = new Map<Element, (e: IntersectionObserverEntry[]) => void>();
class FakeIO {
  constructor(private cb: (e: IntersectionObserverEntry[]) => void) {}
  observe(el: Element) { observers.set(el, this.cb); }
  disconnect() { for (const [el, cb] of observers) if (cb === this.cb) observers.delete(el); }
  unobserve() {} takeRecords() { return []; }
}
const showAll = () => act(() => { for (const [, cb] of observers) cb([{ isIntersecting: true, intersectionRatio: 1, intersectionRect: { height: 100 }, rootBounds: { height: 800 } } as unknown as IntersectionObserverEntry]); });
beforeEach(() => {
  vi.useFakeTimers(); observers.clear();
  vi.stubGlobal("IntersectionObserver", FakeIO);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const base: MatchRow = {
  match_id: "g1", club_id: "c1", club_name: "Batroun", club_slug: "batroun", sport: "padel", start_at: "2026-12-10T08:00:00Z", end_at: "2026-12-10T09:30:00Z",
  level_min: null, level_max: null, level_legacy: false, my_level: 4, players_needed: 3, joined: 1, pending: 0, status: "open", closed_reason: null,
  note: null, join_mode: "approval", organizer_id: "o1", organizer_name: "Omar", my_status: null, i_organize: false, booking_id: "b1", court_name: "Padel 1",
};
// one unread notice of every kind, as the server would load them for this game
const KINDS = Object.keys(GAME_KIND_ZONE).filter((k) => k !== "join_request");
const notices = KINDS.map((kind, i) => ({ id: `n-${kind}`, rev: 1, kind, actor_id: null, i }));
const zonesShown = () => [...document.querySelectorAll("[data-seen-zone]")].map((e) => e.getAttribute("data-seen-zone")).sort();

function Page({ m, calls }: { m: MatchRow; calls: string[] }) {
  const client = {
    rpc: async (_f: string, a: { p_items: { id: string }[] }) => { calls.push(...a.p_items.map((x) => x.id)); return { data: { stale: [] }, error: null }; },
    auth: { getUser: async () => ({ data: { user: { id: "me" } } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) },
  };
  return (
    <SeenProvider userId="me" readVia="web-game" byZone={gameNoticeZones(notices)} client={client as never}>
      <GameHero m={m} tz="Asia/Beirut" seen />
      <MatchActions m={m} participants={[]} hasName />
    </SeenProvider>
  );
}
async function marked(m: MatchRow) {
  const calls: string[] = [];
  render(<Page m={m} calls={calls} />);
  showAll();
  await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
  return calls.map((id) => id.replace(/^n-/, "")).sort();
}

describe("status changes", () => {
  it("accepted: only join_accepted is read (the 'you're in' line), plus the court block", async () => {
    expect(await marked({ ...base, my_status: "accepted" })).toEqual(["booking_moved", "booking_unlinked", "court_lost", "court_resolved", "join_accepted"]);
    expect(zonesShown()).toEqual(["court", "status:accepted"]);
  });
  it("declined or removed: join_declined and player_removed are read ('You're not in this game.'), never join_accepted", async () => {
    expect(await marked({ ...base, my_status: "declined" })).toEqual(["booking_moved", "booking_unlinked", "court_lost", "court_resolved", "join_declined", "player_removed"]);
    expect(document.body.textContent).toContain("You're not in this game.");
  });
  it("waiting in a full game: match_full_waiting is read where the page now says the game is full and they are waiting", async () => {
    expect(await marked({ ...base, my_status: "pending", joined: 3, players_needed: 3 })).toContain("match_full_waiting");
    expect(document.body.textContent).toContain("This game is full. You're on the waiting list");
  });
  it("waiting, game not full: the waiting zone shows 'Request sent'", async () => {
    await marked({ ...base, my_status: "pending" });
    expect(document.body.textContent).toContain("Request sent. Waiting for the organiser.");
  });
  it("the organiser's header line is never a status zone", async () => {
    expect(await marked({ ...base, i_organize: true })).not.toContain("join_accepted");
    expect(zonesShown()).not.toContain("status:accepted");
  });
  it("a player no longer in the game (left after being accepted) does not read an old join_accepted", async () => {
    expect(await marked({ ...base, my_status: null })).not.toContain("join_accepted");
  });
});

describe("court changes", () => {
  it("the time and court block is the court zone: moved, unlinked, resolved are read where time and court are shown", async () => {
    const got = await marked({ ...base, my_status: "accepted" });
    for (const k of ["booking_moved", "booking_unlinked", "court_resolved"]) expect(got).toContain(k);
    const court = document.querySelector('[data-seen-zone="court"]')!;
    expect(court.textContent).toContain("Padel 1");
    expect(court.querySelector('[data-testid="game-hero-start"]')).not.toBeNull();
  });
  it("no court: the same block says 'No court booked through MatchSlot'", async () => {
    await marked({ ...base, my_status: "accepted", court_name: null, booking_id: null });
    expect(document.querySelector('[data-seen-zone="court"]')!.textContent).toContain("No court booked through MatchSlot");
  });
});

describe("cancellation", () => {
  it("cancelled: match_cancelled is read on the 'Cancelled' pill", async () => {
    expect(await marked({ ...base, my_status: "accepted", status: "cancelled" })).toContain("match_cancelled");
    expect(document.querySelector('[data-seen-zone="cancelled"]')!.textContent).toBe("Cancelled");
  });
  it("not cancelled: an unread match_cancelled is never read here (the game was reopened, or the notice is stale)", async () => {
    expect(await marked({ ...base, my_status: "accepted" })).not.toContain("match_cancelled");
  });
});

describe("players", () => {
  it("player_joined and player_left are read on the players section (organiser), not on the header", async () => {
    expect(await marked({ ...base, i_organize: true })).not.toContain("player_joined");   // no players section in this test page
  });
});

describe("outside the game page", () => {
  it("GameHero without `seen` renders no zone and the same structure (other pages unchanged)", () => {
    const { container } = render(<GameHero m={{ ...base, my_status: "accepted", status: "cancelled" }} tz="Asia/Beirut" />);
    expect(container.querySelector("[data-seen-zone]")).toBeNull();
    expect(container.querySelector('[data-testid="game-status"]')!.textContent).toBe("Cancelled");
    expect(container.querySelector('[data-testid="game-court"]')).not.toBeNull();
  });
});
