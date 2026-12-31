// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => { throw new Error("default client used"); } }));
import CoachRequests from "./CoachRequests";
import { REQUEST_WORDS, type LessonRequest, type RpcClient } from "@/lib/lessonRequests";
afterEach(cleanup);

const NOW = Date.parse("2027-01-10T06:00:00Z");
const row = (id: string, status: LessonRequest["status"], expires: number, rev = 1): LessonRequest => ({
  id, role: "coach", coach_id: "c1", coach_name: "Rami", player_name: "Nour", sport: "padel", minutes: 90, price_usd: 35,
  starts_at: "2027-01-11T08:00:00Z", place: null, note: "Backhand please", status, decline_reason: null, lesson_id: null, rev, expires_at: new Date(expires).toISOString() });
const client = (answer: { data: unknown; error: unknown }) => {
  const calls: [string, Record<string, unknown>][] = [];
  const c: RpcClient = { rpc: (fn, a) => { calls.push([fn, a]); return Promise.resolve(answer as never); } };
  return { c, calls };
};

describe("website: coach workspace → Lesson requests (0163, development)", () => {
  it("lists only waiting requests (a lapsed one is gone even before the tick writes it), with player, length, price and note", () => {
    const { c } = client({ data: null, error: null });
    render(<CoachRequests now={NOW} blocked={false} client={c} rows={[row("w", "pending", NOW + 3_600_000), row("x", "pending", NOW - 1), row("a", "accepted", NOW - 1)]} />);
    expect(screen.getByRole("heading").textContent).toBe("Lesson requests (1)");
    const li = screen.getByRole("listitem").textContent ?? "";
    expect(li).toMatch(/Mon 11 Jan · 10:00–11:30/); expect(li).toMatch(/Nour · 90 min · \$35/); expect(li).toMatch(/Backhand please/); expect(li).toMatch(/Answer by .* or the request lapses/);
  });
  it("Accept sends the request with the revision read; the server's refusal (availability_changed) is in its words", async () => {
    const r = client({ data: null, error: { message: "availability_changed" } });
    render(<CoachRequests now={NOW} blocked={false} client={r.c} rows={[row("w", "pending", NOW + 3_600_000, 4)]} />);
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect((await screen.findByRole("alert")).textContent).toBe(REQUEST_WORDS.availability_changed);
    expect(r.calls).toEqual([["decide_lesson_request", { p_request: "w", p_accept: true, p_reason: null, p_rev: 4 }]]);
  });
  it("Decline needs one of the three reasons the player sees", async () => {
    const r = client({ data: null, error: null });
    render(<CoachRequests now={NOW} blocked={false} client={r.c} rows={[row("w", "pending", NOW + 3_600_000)]} />);
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Not available then", "Fully booked", "Please message me first", "Back"]);
    fireEvent.click(screen.getByRole("button", { name: "Fully booked" }));
    expect((await screen.findByRole("status")).textContent).toBe("Declined; the player was told.");
    expect(r.calls).toEqual([["decide_lesson_request", { p_request: "w", p_accept: false, p_reason: "Fully booked", p_rev: 1 }]]);
  });
  it("a blocked coach sees the requests but cannot answer them", () => {
    render(<CoachRequests now={NOW} blocked client={client({ data: null, error: null }).c} rows={[row("w", "pending", NOW + 3_600_000)]} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
