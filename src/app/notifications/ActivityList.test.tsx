// @vitest-environment jsdom
/**
 * Activity, local pilot build at 360 px (26 Nov): after deleting one item, deleting another with no connection
 * brought back the first one (the list was reset to what the page first loaded) and said nothing; "Clear all"
 * with no connection also said nothing. Unread items were marked by a green dot only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => <a href={href} className={className}>{children}</a> }));
let answers: { data: unknown; error: unknown }[] = [];
const calls: { fn: string; args: unknown }[] = [];
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ rpc: async (fn: string, args: unknown) => { calls.push({ fn, args }); return answers.shift() ?? { data: null, error: null }; } }),
}));
import ActivityList, { noticeHref, type Note } from "./ActivityList";

const note = (id: string, body: string, read = false): Note => ({ id, kind: "match_message", match_id: "m1", body, created_at: "2026-11-26T10:00:00Z", read_at: read ? "2026-11-26T10:01:00Z" : null });
const initial = [note("a", "First"), note("b", "Second"), note("c", "Third", true)];
const shown = () => screen.queryAllByRole("listitem").map((li) => li.querySelector("a [data-body]")?.textContent).filter(Boolean);
const del = (body: string) => fireEvent.click(within(screen.getByText(body).closest("li")!).getByRole("button", { name: "Delete this item" }));
const OFFLINE = "Couldn't reach MatchSlot. Check your connection and try again.";

beforeEach(() => { answers = []; calls.length = 0; });
afterEach(cleanup);

describe("Activity", () => {
  it("a failed delete puts back only that item, where it was, and says why", async () => {
    render(<ActivityList initial={initial} />);
    del("First");
    await waitFor(() => expect(calls).toHaveLength(1));
    answers = [{ data: null, error: { message: "TypeError: Failed to fetch" } }];
    del("Third");
    expect((await screen.findByRole("alert")).textContent).toBe(OFFLINE);
    expect(shown()).toEqual(["Second", "Third"]);   // "First" stays deleted
  });

  it("a refused delete says so in plain words", async () => {
    answers = [{ data: null, error: { message: "permission denied" } }];
    render(<ActivityList initial={initial} />);
    del("Second");
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't delete it. Try again.");
    expect(shown()).toEqual(["First", "Second", "Third"]);
  });

  it("Clear all with no connection keeps the list and says why", async () => {
    answers = [{ data: null, error: { message: "Load failed" } }];
    render(<ActivityList initial={initial} />);
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Clear all" })[0]);
    expect((await screen.findByRole("alert")).textContent).toBe(OFFLINE);
    expect(shown()).toEqual(["First", "Second", "Third"]);
  });

  it("Clear all works", async () => {
    render(<ActivityList initial={initial} />);
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Clear all" })[0]);
    await waitFor(() => expect(shown()).toEqual([]));
    expect(screen.getByText(/No notifications yet/)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("unread items say so to screen readers", () => {
    render(<ActivityList initial={initial} />);
    const links = screen.getAllByRole("link").filter((a) => a.getAttribute("href") === "/matches/m1");
    expect(links.map((a) => a.textContent?.startsWith("New: "))).toEqual([true, true, false]);
  });
});

describe("where a notice opens (0115 booking notices, 5 Dec contract)", () => {
  it("a game notice opens the game; a booking notice opens that booking; anything else opens Home", () => {
    expect(noticeHref({ match_id: "m1", booking_id: null })).toBe("/matches/m1");
    expect(noticeHref({ match_id: "m1", booking_id: "b1" })).toBe("/matches/m1");   // a game's booking: the game
    expect(noticeHref({ match_id: null, booking_id: "b1" })).toBe("/bookings/b1");
    expect(noticeHref({ match_id: null, booking_id: null })).toBe("/");
    expect(noticeHref({ match_id: null })).toBe("/");
    expect(noticeHref({ match_id: null, booking_id: null, kind: "notice_delivery_failed" })).toBe("/admin/notices");                               // before 0115: no booking_id column read
    // 0154 (Paul, 17 Dec): a club application decision opens its own application by id; an old notice (no id): the list
    expect(noticeHref({ match_id: null, booking_id: null, kind: "club_application", application_id: "a1b2" })).toBe("/for-clubs/applications#application-a1b2");
    expect(noticeHref({ match_id: null, booking_id: null, kind: "club_application", application_id: null })).toBe("/for-clubs/applications");
    expect(noticeHref({ match_id: null, kind: "club_application" })).toBe("/for-clubs/applications");
    // 0157: administrators' "New club application to review" opens that application's review page
    expect(noticeHref({ match_id: null, booking_id: null, kind: "club_application_submitted", application_id: "a1b2" })).toBe("/admin/applications/a1b2");
    expect(noticeHref({ match_id: null, kind: "club_application_submitted", application_id: null })).toBe("/admin/applications");
    // 0159: coaching notices
    expect(noticeHref({ match_id: null, kind: "coach_application_submitted", coach_application_id: "c1" })).toBe("/admin/coach-applications?open=c1");
    expect(noticeHref({ match_id: null, kind: "coach_application" })).toBe("/coach/apply");
    expect(noticeHref({ match_id: null, kind: "lesson_update", lesson_id: "l1" })).toBe("/lessons");
    expect(noticeHref({ match_id: null, kind: "lesson_cancelled", lesson_id: "l1" })).toBe("/lessons");
    expect(noticeHref({ match_id: null, kind: "lesson_left", lesson_id: "l1" })).toBe("/coach/workspace?tab=calendar");
    expect(noticeHref({ match_id: null, kind: "lesson_booking_unlinked", lesson_id: "l1" })).toBe("/coach/workspace?tab=calendar");
    expect(noticeHref({ match_id: null, kind: "lesson_message", lesson_id: "l1" })).toBe("/lessons/l1");
  });
  it("the list links a club-cancelled booking notice to the booking", () => {
    render(<ActivityList initial={[{ id: "x", kind: "booking_cancelled", match_id: null, booking_id: "b9", body: "Batroun Club cancelled your booking for Mon 07 Dec, 10:00.", created_at: "2026-12-05T10:00:00Z", read_at: null }]} />);
    expect(screen.getByRole("link").getAttribute("href")).toBe("/bookings/b9");
  });
});
