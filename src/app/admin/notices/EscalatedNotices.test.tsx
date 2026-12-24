// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const calls: { fn: string; args: unknown }[] = [];
let answer: { data: unknown; error: unknown } = { data: true, error: null };
let delayMs = 0;   // WS8: the server's answer may arrive after the call is recorded (as on CI, run 51461458442)
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: async (fn: string, args: unknown) => {
  calls.push({ fn, args }); if (delayMs) await new Promise((r) => setTimeout(r, delayMs)); return answer; } }) }));
import EscalatedNotices, { type Escalated } from "./EscalatedNotices";

const row = (id: number): Escalated => ({ id, kind: "booking_cancelled", club: "Batroun Club", starts_at: "2026-12-07T08:00:00Z", attempts: 10, last_sqlstate: "55P03", waiting_since: "2026-12-05T10:00:00Z", escalated_at: "2026-12-05T14:00:00Z" });
beforeEach(() => { calls.length = 0; answer = { data: true, error: null }; delayMs = 0; });
afterEach(cleanup);

describe("admin: notices not delivered (0119 recovery)", () => {
  it("lists kind, club and time, without any player details", () => {
    render(<EscalatedNotices initial={[row(1)]} />);
    expect(screen.getByTestId("escalated").textContent).toMatch(/Booking cancelled · Batroun Club · Mon 7 Dec 10:00/);
    expect(screen.getByTestId("escalated").textContent).toMatch(/10 attempts.*55P03/);
  });
  it("Retry now asks the server for that notice only", async () => {
    render(<EscalatedNotices initial={[row(1), row(2)]} />);
    fireEvent.click(screen.getAllByText("Retry now")[1]);
    await waitFor(() => expect(calls).toEqual([{ fn: "retry_notice_now", args: { p_id: 2 } }]));
    // the outcome is said once the server has ANSWERED, not when the call was made: wait for the words themselves
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/within 15 minutes/));
  });
  it("WS8 regression: a slow answer (after the call is recorded) is still announced, in the live region that was already there", async () => {
    delayMs = 120;
    render(<EscalatedNotices initial={[row(1)]} />);
    const region = screen.getByRole("status");   // present (and empty) before anything is said: screen readers announce changes to it
    expect(region.textContent).toBe("");
    expect(region.getAttribute("aria-live")).toBe("polite");
    fireEvent.click(screen.getByText("Retry now"));
    await waitFor(() => expect(calls.length).toBe(1));
    expect(region.textContent).toBe("");   // the call is recorded but nothing is claimed before the answer
    await waitFor(() => expect(region.textContent).toMatch(/within 15 minutes/));
    expect(screen.getByRole("status")).toBe(region);   // the same element: the change, not a new insertion, is what is announced
  });
  it("Resolve needs a reason, then closes it with that reason and removes it from the list", async () => {
    render(<EscalatedNotices initial={[row(1)]} />);
    fireEvent.click(screen.getByText("Resolve"));
    expect(calls).toEqual([]);
    expect(screen.getByRole("status").textContent).toMatch(/Choose why/);
    fireEvent.change(screen.getByLabelText("Why it is resolved"), { target: { value: "club_told_player" } });
    fireEvent.click(screen.getByText("Resolve"));
    await waitFor(() => expect(calls).toEqual([{ fn: "resolve_notice", args: { p_id: 1, p_reason: "club_told_player" } }]));
    await waitFor(() => expect(screen.queryByTestId("escalated")).toBeNull());
  });
  it("a failed resolve keeps the row and says so", async () => {
    answer = { data: null, error: { message: "forbidden" } };
    render(<EscalatedNotices initial={[row(1)]} />);
    fireEvent.change(screen.getByLabelText("Why it is resolved"), { target: { value: "not_needed" } });
    fireEvent.click(screen.getByText("Resolve"));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Couldn't resolve/));
    expect(screen.getByTestId("escalated")).toBeTruthy();
  });
  it("nothing waiting, and before 0119", () => {
    render(<EscalatedNotices initial={[]} />);
    expect(screen.getByText(/Every notice was delivered/)).toBeTruthy();
    cleanup();
    render(<EscalatedNotices initial={[]} unavailable />);
    expect(screen.getByText(/Not available/)).toBeTruthy();
  });
});
