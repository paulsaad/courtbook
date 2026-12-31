// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => { throw new Error("default client used"); } }));
import RequestLesson from "./RequestLesson";
import { REQUEST_WORDS, type RpcClient } from "@/lib/lessonRequests";
afterEach(() => { cleanup(); vi.useRealTimers(); });
/** a literal text, or a pattern */
const txt = (x: string | RegExp) => (typeof x === "string" ? new RegExp(x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) : x);

const NOW = Date.parse("2027-01-10T06:00:00Z");   // 08:00 Beirut
const free = [{ starts_at: "2027-01-11T08:00:00Z", ends_at: "2027-01-11T11:00:00Z" }];   // 10:00–13:00 Beirut, tomorrow
const OFF = [{ id: "o60", sport: "padel", sportName: "Padel", minutes: 60, price_usd: 25 }, { id: "o90", sport: "padel", sportName: "Padel", minutes: 90, price_usd: 35 }];
// the page's clock and the browser's agree (the form re-checks the start against Date.now() before sending)
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
function client(answers: { data: unknown; error: unknown }[]) {
  const calls: Record<string, unknown>[] = [];
  const c: RpcClient = { rpc: (_fn, args) => { calls.push(args); return Promise.resolve((answers.shift() ?? { data: null, error: { message: "unknown" } }) as never); } };
  return { c, calls };
}
const ui = (c: RpcClient, extra: Partial<React.ComponentProps<typeof RequestLesson>> = {}) =>
  render(<RequestLesson coachId="c1" coachName="Rami" clubId="k1" clubName="Batroun Padel (test)" offerings={OFF} free={free} pending={0} pendingWithCoach={0} now={NOW} client={c} {...extra} />);
function choose(offering: string, time: string) {
  fireEvent.click(screen.getByLabelText(new RegExp(offering)));
  fireEvent.change(screen.getByLabelText("Day"), { target: { value: "2027-01-11" } });
  const opt = screen.getAllByRole("option").find((o) => o.textContent?.startsWith(time))!;
  fireEvent.change(screen.getByLabelText(/Start/), { target: { value: (opt as HTMLOptionElement).value } });
}

describe("website: request a lesson (0163, development)", () => {
  it("offers only starts where the whole lesson fits the coach's free time: 60 min 10:00-12:00, 90 min 10:00-11:30", () => {
    const { c } = client([]); ui(c);
    fireEvent.click(screen.getByLabelText(/60 min/));
    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "2027-01-11" } });
    expect(screen.getAllByRole("option").map((o) => o.textContent).filter((t) => /^\d/.test(t ?? ""))).toEqual(["10:00–11:00", "10:30–11:30", "11:00–12:00", "11:30–12:30", "12:00–13:00"]);
    fireEvent.click(screen.getByLabelText(/90 min/));
    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "2027-01-11" } });
    expect(screen.getAllByRole("option").map((o) => o.textContent).filter((t) => /^\d/.test(t ?? ""))).toEqual(["10:00–11:30", "10:30–12:00", "11:00–12:30", "11:30–13:00"]);
  });
  it("a retry after a refusal reuses the attempt token; a different time takes a new one; sent shows the answer deadline", async () => {
    const { c, calls } = client([{ data: null, error: { message: "Failed to fetch" } }, { data: "r1", error: null }]);
    ui(c);
    choose("60 min", "11:00");
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(txt(REQUEST_WORDS.network));
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    await screen.findByTestId("request-sent");
    expect(calls[0].p_token).toBe(calls[1].p_token);
    expect(calls[1]).toMatchObject({ p_coach: "c1", p_offering: "o60", p_place_club: "k1", p_start: "2027-01-11T09:00:00.000Z", p_note: null });
    expect(screen.getByRole("status").textContent).toMatch(txt(/Rami has until .* to accept\. Nothing is booked or paid/));
  });
  it("changing the time after a refusal is a new attempt (new token)", async () => {
    const { c, calls } = client([{ data: null, error: { message: "coach_time_taken" } }, { data: "r2", error: null }]);
    ui(c);
    choose("60 min", "11:00");
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(txt(REQUEST_WORDS.coach_time_taken));
    choose("60 min", "12:00");
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    await screen.findByTestId("request-sent");
    expect(calls[0].p_token).not.toBe(calls[1].p_token);
  });
  it("a waiting request with this coach, or 3 waiting: the form is replaced by the reason (nothing can be sent)", () => {
    const { c } = client([]);
    ui(c, { pendingWithCoach: 1, pending: 1 });
    expect(screen.getByRole("status").textContent).toMatch(txt(REQUEST_WORDS.request_limit_coach));
    expect(screen.queryByRole("button", { name: "Send request" })).toBeNull();
    cleanup(); ui(c, { pending: 3 });
    expect(screen.getByRole("status").textContent).toMatch(txt(REQUEST_WORDS.request_limit));
  });
  it("no free time this week: says so and sends nothing", () => {
    const { c } = client([]); ui(c, { free: [] });
    fireEvent.click(screen.getByLabelText(/60 min/));
    expect(screen.getByText(/No free time for this lesson/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Send request" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("a server refusal is shown in its own words (slow_down)", async () => {
    const { c } = client([{ data: null, error: { message: "slow_down" } }]);
    ui(c); choose("60 min", "10:00");
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(txt(REQUEST_WORDS.slow_down)));
  });
});
