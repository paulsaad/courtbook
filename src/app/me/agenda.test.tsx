// @vitest-environment jsdom
/** Bookings, option A (Paul, 4 Dec; as the app): one chronological agenda with real court terms. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
vi.mock("next/link", () => ({ default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => <a href={href} {...rest}>{children}</a> }));
import BookingsTabs, { courtLine } from "./BookingsTabs";
import type { AgendaRow } from "@/lib/agenda";
afterEach(cleanup);

const tz = "Asia/Beirut";
const row = (o: Partial<AgendaRow>): AgendaRow => ({ kind: "booking", id: "b1", start_at: "2026-12-05T18:00:00Z", end_at: "2026-12-05T19:30:00Z", club_name: "Batroun Sports Club", club_slug: "batroun", timezone: tz, title: "Court 2", status: "confirmed", role: null, ...o });
const NOW = Date.parse("2026-12-04T12:00:00Z");

describe("court terms on a booking row", () => {
  it("pay at the club, and the club's own cutoff (6 h before 20:00 Beirut = Fri 14:00)", () => {
    expect(courtLine(row({}), { price: 30, atDesk: true, cutoffHours: 6 }, NOW)).toBe("Pay $30 at the club · free cancellation until Sat 14:00");
  });
  it("inside the cutoff it says so; a club that is not pay-at-the-club gets no payment claim", () => {
    expect(courtLine(row({}), { price: 30, atDesk: true, cutoffHours: 48 }, NOW)).toBe("Pay $30 at the club · inside the cancellation cutoff");
    expect(courtLine(row({}), { price: 30, atDesk: false, cutoffHours: 6 }, NOW)).toBe("Free cancellation until Sat 14:00");
    expect(courtLine(row({}), undefined, NOW)).toBeNull();
  });
});

describe("one agenda", () => {
  const up = [row({ id: "b1" }), row({ kind: "match", id: "m1", title: "Padel", start_at: "2026-12-06T17:00:00Z", end_at: null, role: "pending", status: "open" })];
  it("courts and games together in date order, start and end times, the app's status words; filters", () => {
    render(<BookingsTabs upcoming={up} past={[]} terms={{ b1: { price: 30, atDesk: true, cutoffHours: 6 } }} now={NOW} />);
    const items = () => [...document.querySelectorAll("ul li a")].map((a) => a.getAttribute("href"));
    expect(items()).toEqual(["/bookings/b1", "/matches/m1"]);
    expect(screen.getByText("20:00–21:30")).toBeTruthy();
    expect(screen.getByText("Confirmed")).toBeTruthy();
    expect(screen.getByText("Requested")).toBeTruthy();
    expect(screen.getByText(/Pay \$30 at the club/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Games" }));
    expect(items()).toEqual(["/matches/m1"]);
    fireEvent.click(screen.getByRole("button", { name: "Courts" }));
    expect(items()).toEqual(["/bookings/b1"]);
  });
  it("past and cancelled: no payment line; an empty view offers the next step", () => {
    render(<BookingsTabs upcoming={[]} past={[row({ status: "cancelled" })]} now={NOW} />);
    expect(screen.getByText("Nothing booked yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Past and cancelled" }));
    expect(screen.getByText("Cancelled")).toBeTruthy();
    expect(screen.queryByText(/Pay \$/)).toBeNull();
  });
});
