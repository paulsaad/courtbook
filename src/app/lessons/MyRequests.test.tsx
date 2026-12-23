// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => { throw new Error("default client used"); } }));
import MyRequests from "./MyRequests";
import { REQUEST_WORDS, type LessonRequest, type RpcClient } from "@/lib/lessonRequests";
afterEach(cleanup);

const NOW = Date.parse("2027-01-10T06:00:00Z");
const row = (id: string, status: LessonRequest["status"], expires: number, extra: Partial<LessonRequest> = {}): LessonRequest => ({
  id, role: "player", coach_id: "c1", coach_name: "Rami", player_name: "Me", sport: "padel", minutes: 60, price_usd: 25,
  starts_at: "2027-01-11T08:00:00Z", place: "Batroun Padel (test)", note: null, status, decline_reason: null, lesson_id: null, rev: 1,
  expires_at: new Date(expires).toISOString(), ...extra });
const client = (answer: { data: unknown; error: unknown }) => {
  const calls: [string, Record<string, unknown>][] = [];
  const c: RpcClient = { rpc: (fn, a) => { calls.push([fn, a]); return Promise.resolve(answer as never); } };
  return { c, calls };
};

describe("website: My lessons → Lesson requests (0163, development)", () => {
  it("waiting, lapsed (not yet written by the tick), declined with its reason, accepted: Withdraw only while waiting", () => {
    const { c } = client({ data: null, error: null });
    render(<MyRequests now={NOW} client={c} rows={[row("w", "pending", NOW + 3_600_000), row("x", "pending", NOW - 1),
      row("d", "declined", NOW - 1, { decline_reason: "Fully booked" }), row("a", "accepted", NOW - 1, { lesson_id: "l1" })]} />);
    const items = screen.getAllByRole("listitem");
    expect(items.map((i) => i.getAttribute("data-status"))).toEqual(["pending", "expired", "declined", "accepted"]);
    expect(items[0].textContent).toMatch(/Waiting for the coach · answer by/);
    expect(items[1].textContent).toMatch(/No answer in time/);
    expect(items[2].textContent).toMatch(/Declined: Fully booked/);
    expect(items[3].textContent).toMatch(/Accepted: see it in your lessons/);
    expect(screen.getAllByRole("button", { name: "Withdraw request" })).toHaveLength(1);
    expect(within(items[0]).getByRole("button", { name: "Withdraw request" })).toBeTruthy();
  });
  it("Withdraw calls withdraw_lesson_request with the request; a refusal is in its own words", async () => {
    const ok = client({ data: null, error: null });
    render(<MyRequests now={NOW} client={ok.c} rows={[row("w", "pending", NOW + 3_600_000)]} />);
    fireEvent.click(screen.getByRole("button", { name: "Withdraw request" }));
    expect((await screen.findByRole("status")).textContent).toBe("Request withdrawn; the coach was told.");
    expect(ok.calls).toEqual([["withdraw_lesson_request", { p_request: "w" }]]);
    cleanup();
    const late = client({ data: null, error: { message: "request_expired" } });
    render(<MyRequests now={NOW} client={late.c} rows={[row("w", "pending", NOW + 3_600_000)]} />);
    fireEvent.click(screen.getByRole("button", { name: "Withdraw request" }));
    expect((await screen.findByRole("alert")).textContent).toBe(REQUEST_WORDS.request_expired);
  });
  it("no requests: nothing is shown", () => {
    const { container } = render(<MyRequests now={NOW} rows={[]} />);
    expect(container.textContent).toBe("");
  });
});
