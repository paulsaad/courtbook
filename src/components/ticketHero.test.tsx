// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
afterEach(cleanup);
import { readFileSync } from "node:fs";
vi.mock("next/link", () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));
const { Ticket, TicketRow } = await import("./Ticket");
const { GameHero, gameStatusLabel, NO_COURT } = await import("./GameHero");

/** Review 3 Dec (website visual review): the website follows the app's approved hierarchy on four player screens. */
describe("booking ticket (as the app's Ticket)", () => {
  it("date on the band, the start time large, 'to <end>' on its own line, the details below; red edge and perforation", () => {
    render(<Ticket date="Saturday 5 December" start="18:00" end="19:30" sport="Padel"><TicketRow label="Club" value="Batroun" last /></Ticket>);
    expect(screen.getByTestId("ticket-start").textContent).toBe("18:00");
    expect(screen.getByTestId("ticket-start").className).toMatch(/text-\[50px\]/);
    expect(screen.getByTestId("ticket-end").textContent).toBe("to 18:00".replace("18:00", "19:30"));
    expect(screen.getByTestId("ticket-date").textContent).toBe("Saturday 5 December");
    expect(screen.getByTestId("ticket-perforation")).toBeTruthy();
    expect(screen.getByTestId("ticket").querySelector(".bg-signature")).toBeTruthy();
    expect(screen.getByTestId("ticket").querySelector(".bg-night")).toBeTruthy();
    expect(screen.getByText("Batroun")).toBeTruthy();
  });
  it("a cancelled status is a badge in words, not colour alone", () => {
    render(<Ticket date="d" start="10:00"><TicketRow label="Status" value="Cancelled" danger last /></Ticket>);
    expect(screen.getByTestId("status-badge").textContent).toBe("Cancelled");
  });
});

const game = {
  match_id: "m", club_id: "c", club_name: "Batroun Padel", club_slug: "batroun", sport: "padel", start_at: "2026-12-05T16:00:00Z", end_at: "2026-12-05T17:30:00Z",
  level_min: 3, level_max: 5, level_legacy: false, my_level: 4, players_needed: 3, joined: 1, pending: 0, status: "open", closed_reason: null, note: "Friendly",
  join_mode: "open", organizer_id: "o", organizer_name: "Omar", my_status: null, i_organize: false, booking_id: null, court_name: null,
};
describe("game header (as the app's GameHero)", () => {
  it("start large, end smaller below, minutes, one status pill with the spots left, club and court lines", () => {
    render(<GameHero m={game} tz="Asia/Beirut" />);
    expect(screen.getByTestId("game-hero-start").textContent).toBe("18:00");
    expect(screen.getByTestId("game-hero-end").textContent).toBe("to 19:30");
    expect(screen.getByTestId("game-hero").textContent).toMatch(/90\s*min/);
    expect(screen.getByTestId("game-status").textContent).toBe("2 spots left");
    expect(screen.getByTestId("game-court").textContent).toBe(NO_COURT);
    expect(screen.getByText("Friendly")).toBeTruthy();
    expect(screen.getByText(/By Omar/)).toBeTruthy();
  });
  it("a booked court is named; the status words match the lists", () => {
    render(<GameHero m={{ ...game, court_name: "Padel 1", booking_id: "b" }} tz="Asia/Beirut" />);
    expect(screen.getByTestId("game-court").textContent).toBe("Padel 1 · Booked through MatchSlot");
    expect(gameStatusLabel({ ...game, joined: 3 })).toBe("Full");
    expect(gameStatusLabel({ ...game, status: "cancelled" })).toBe("Cancelled");
    expect(gameStatusLabel({ ...game, status: "closed", closed_reason: "no_court" })).toBe("Court cancelled");
  });
});

describe("home actions (as the app's home)", () => {
  const src = readFileSync("src/components/HomeClient.tsx", "utf8");
  it("Book a court is the one dominant card (emerald fill), then Find a game and Find a coach (visual design v1)", () => {
    const book = src.indexOf('data-testid="home-book-a-court"'), gameAt = src.indexOf('data-testid="home-find-a-game"'), coach = src.indexOf('data-testid="home-coaches"');
    expect(book).toBeGreaterThan(0);
    expect(book).toBeLessThan(gameAt);
    expect(gameAt).toBeLessThan(coach);
    expect(src).toMatch(/data-testid="home-book-a-court"\s+className="[^"]*\bbg-turf\b/);
    // the red brand rule sits under the dark hero, not on the card (red is never a card border)
    expect(src).toMatch(/border-b-\[3px\] border-signature bg-night/);
  });
});
