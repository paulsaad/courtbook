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

describe("court terms on a booking row (the app's rules and words, Aux #199)", () => {
  const desk = { price: 30, fee: 0, paid: "none", cutoffHours: 6 } as const;
  it("pay at the club, and the club's own cutoff (6 h before 20:00 Beirut = Sat 14:00)", () => {
    expect(courtLine(row({}), desk, NOW)).toBe("Pay $30 at the club · free cancellation until Sat 14:00");
    expect(courtLine(row({}), { ...desk, price: 27.5 }, NOW)).toBe("Pay $27.50 at the club · free cancellation until Sat 14:00");
  });
  it("a missing or 0 price never reads $0", () => {
    expect(courtLine(row({}), { ...desk, price: null }, NOW)).toBe("Pay at the club · free cancellation until Sat 14:00");
    expect(courtLine(row({}), { ...desk, price: 0 }, NOW)).toBe("Pay at the club · free cancellation until Sat 14:00");
    expect(courtLine(row({}), { ...desk, price: null }, NOW)).not.toMatch(/\$0/);
  });
  it("fee-online with a fee: the court's cancellation apart from the non-refundable booking fee", () => {
    const fee = { price: 30, fee: 1, paid: "fee_only", cutoffHours: 6 } as const;
    expect(courtLine(row({}), fee, NOW)).toBe("Pay $30 at the club · court free to cancel until Sat 14:00 · booking fee not refundable");
    expect(courtLine(row({}), { ...fee, cutoffHours: 48 }, NOW)).toBe("Pay $30 at the club · inside the court's cancellation cutoff · booking fee not refundable");
    expect(courtLine(row({}), { ...fee, price: null }, NOW)).toBe("Pay at the club · court free to cancel until Sat 14:00 · booking fee not refundable");
  });
  it("fee-online with no fee on the booking reads as a desk club (no payment row, or a $0 fee record)", () => {
    expect(courtLine(row({}), { price: 30, fee: 0, paid: "none", cutoffHours: 6 }, NOW)).toBe("Pay $30 at the club · free cancellation until Sat 14:00");
    expect(courtLine(row({}), { price: 30, fee: 0, paid: "fee_only", cutoffHours: 6 }, NOW)).toBe("Pay $30 at the club · free cancellation until Sat 14:00");
  });
  it("inside the cutoff it says so; paid in the app gets no payment claim; no terms, no line", () => {
    expect(courtLine(row({}), { ...desk, cutoffHours: 48 }, NOW)).toBe("Pay $30 at the club · inside the cancellation cutoff");
    expect(courtLine(row({}), { price: 30, fee: 1, paid: "online", cutoffHours: 6 }, NOW)).toBe("Free cancellation until Sat 14:00");
    expect(courtLine(row({}), { price: 30, fee: 1, paid: "online", cutoffHours: 48 }, NOW)).toBe("Inside the cancellation cutoff");
    expect(courtLine(row({}), undefined, NOW)).toBeNull();
  });
});

describe("one agenda", () => {
  const up = [row({ id: "b1" }), row({ kind: "match", id: "m1", title: "Padel", start_at: "2026-12-06T17:00:00Z", end_at: null, role: "pending", status: "open" })];
  it("courts and games together in date order, start and end times, the app's status words; filters", () => {
    render(<BookingsTabs upcoming={up} past={[]} terms={{ b1: { price: 30, fee: 0, paid: "none", cutoffHours: 6 } }} now={NOW} />);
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
