// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
const calls: [string, Record<string, unknown>][] = [];
let answer: { data: unknown; error: { message: string } | null } = { data: 2, error: null };
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: (fn: string, a: Record<string, unknown>) => { calls.push([fn, a]); return Promise.resolve(answer); } }) }));
import Workspace, { type WsData } from "./Workspace";
afterEach(() => { cleanup(); calls.length = 0; });

const NOW = Date.parse("2027-01-10T06:00:00Z");
const d = (over: Partial<WsData["lessons"][number]> = {}): WsData => ({
  coachId: "c1", coachSports: ["padel"], blocked: false, independent: true, clients: [{ id: "k1", name: "Nour", phone: null, notes: null, profile_id: "p1", archived_at: null, link_code: null, link_expires_at: null }],
  offerings: [], quals: [], rules: [], excs: [], clubs: [{ id: "club1", name: "Harbour" }], sports: [{ code: "padel", name: "Padel" }], money: null,
  from: "2027-01-10", to: "2027-03-10", now: NOW,
  lessons: [{ id: "L1", kind: "individual", sport: "padel", during: '["2027-01-11 08:00:00+00","2027-01-11 09:30:00+00")', capacity: 1, place_club_id: "club1",
    place_text: null, booking_id: "B1", status: "scheduled", rev: 3, note: "Backhand", lesson_participants: [{ id: "pp1", client_id: "k1", status: "in", price_usd: 35, paid_usd: 0, paid_method: null, attended: null }], ...over }],
});

describe("website: coach changes a lesson's time (update_lesson; app parity, 22 Dec)", () => {
  it("sends the new start and length with the revision read, and keeps place, capacity, court booking and note", async () => {
    render(<Workspace tab="calendar" d={d()} />);
    fireEvent.click(screen.getByText("10:00–11:30"));
    fireEvent.click(screen.getByRole("button", { name: "Change time" }));
    expect(screen.getByText(/The linked court booking stays/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Start"), { target: { value: "10:30" } });
    fireEvent.change(screen.getByLabelText("Minutes"), { target: { value: "60" } });
    fireEvent.click(screen.getByRole("button", { name: "Save new time" }));
    await waitFor(() => expect(calls.length).toBe(1));
    expect(calls[0]).toEqual(["update_lesson", { p_lesson: "L1", p_rev: 3, p_start: "2027-01-11T08:30:00.000Z", p_minutes: 60, p_capacity: 1,
      p_place_club: "club1", p_place_text: null, p_booking: "B1", p_note: "Backhand" }]);
    expect(await screen.findByText("Lesson moved; participants were told.")).toBeTruthy();
  });
  it("the database's refusal is said in the coach's words (a player's other lesson at that time)", async () => {
    answer = { data: null, error: { message: "client_time_taken" } };
    render(<Workspace tab="calendar" d={d({ booking_id: null })} />);
    fireEvent.click(screen.getByText("10:00–11:30"));
    fireEvent.click(screen.getByRole("button", { name: "Change time" }));
    expect(screen.queryByText(/The linked court booking stays/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save new time" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/already has a lesson with another coach/);
    answer = { data: 2, error: null };
  });
  it("a past or cancelled lesson offers no change", () => {
    render(<Workspace tab="calendar" d={d({ status: "cancelled" })} />);
    fireEvent.click(screen.getByText("10:00–11:30"));
    expect(screen.queryByRole("button", { name: "Change time" })).toBeNull();
  });
});
