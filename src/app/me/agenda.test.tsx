// @vitest-environment jsdom
/** Bookings, option A (Paul, 4 Dec; as the app): one chronological agenda with real court terms. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
vi.mock("next/link", () => ({ default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => <a href={href} {...rest}>{children}</a> }));
import BookingsTabs, { courtLine, type CourtPay } from "./BookingsTabs";
import type { AgendaRow } from "@/lib/agenda";
afterEach(cleanup);

const tz = "Asia/Beirut";
const row = (o: Partial<AgendaRow>): AgendaRow => ({ kind: "booking", id: "b1", start_at: "2026-12-05T18:00:00Z", end_at: "2026-12-05T19:30:00Z", club_name: "Batroun Sports Club", club_slug: "batroun", timezone: tz, title: "Court 2", status: "confirmed", role: null, ...o });
const NOW = Date.parse("2026-12-04T12:00:00Z");

describe("court terms on a booking row: word for word as the app (mobile/lib/bookings.ts, #234 a16c6029)", () => {
  const t = (pay: CourtPay, price: number | null = 30, cutoffHours = 6) => ({ price, cutoffHours, pay });
  it("at the club: price and the club's own cutoff (6 h before 20:00 Beirut = Sat 14:00)", () => {
    expect(courtLine(row({}), t("at_club"), NOW)).toBe("Pay $30 at the club · free cancellation until Sat 14:00");
    expect(courtLine(row({}), t("at_club", 27.5), NOW)).toBe("Pay $27.50 at the club · free cancellation until Sat 14:00");
    expect(courtLine(row({}), t("at_club", 30, 48), NOW)).toBe("Pay $30 at the club · inside the cancellation cutoff");
  });
  it("a missing or 0 price never reads $0", () => {
    for (const price of [null, 0]) expect(courtLine(row({}), t("at_club", price), NOW)).toBe("Pay at the club · free cancellation until Sat 14:00");
  });
  it("a PAID booking fee: the court's cancellation apart from the fee, which is not refunded if YOU cancel", () => {
    expect(courtLine(row({}), t("fee_only"), NOW)).toBe("Pay $30 at the club · court free to cancel until Sat 14:00 · booking fee not refunded if you cancel");
    expect(courtLine(row({}), t("fee_only", 30, 48), NOW)).toBe("Pay $30 at the club · inside the court's cancellation cutoff · booking fee not refunded if you cancel");
    expect(courtLine(row({}), t("fee_only", null), NOW)).toBe("Pay at the club · court free to cancel until Sat 14:00 · booking fee not refunded if you cancel");
  });
  it("a fee record that is not paid says nothing about the fee", () => {
    expect(courtLine(row({}), t("fee_unsettled"), NOW)).toBe("Pay $30 at the club · court free to cancel until Sat 14:00");
  });
  it("paid in the app; payment records unreadable: no payment claim; no terms, no line", () => {
    expect(courtLine(row({}), t("online"), NOW)).toBe("Free cancellation until Sat 14:00");
    expect(courtLine(row({}), t("online", 30, 48), NOW)).toBe("Inside the cancellation cutoff");
    expect(courtLine(row({}), t("unknown"), NOW)).toBe("Court free to cancel until Sat 14:00");
    expect(courtLine(row({}), undefined, NOW)).toBeNull();
  });
});

describe("one agenda", () => {
  const up = [row({ id: "b1" }), row({ kind: "match", id: "m1", title: "Padel", start_at: "2026-12-06T17:00:00Z", end_at: null, role: "pending", status: "open" })];
  it("courts and games together in date order, start and end times, the app's status words; filters", () => {
    render(<BookingsTabs upcoming={up} past={[]} terms={{ b1: { price: 30, cutoffHours: 6, pay: "at_club" } }} now={NOW} />);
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
