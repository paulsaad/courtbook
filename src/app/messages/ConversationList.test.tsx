// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NOTICES_CHANGED_EVENT } from "@/lib/liveNotices";
import { NOTICES_READ_EVENT } from "@/lib/noticeRead";

vi.mock("next/link", () => ({ default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => <a href={href} {...rest}>{children}</a> }));
const calls: { fn: string; args: unknown }[] = [];
let answers: { data: unknown; error: unknown }[] = [];
let pending: Promise<{ data: unknown; error: unknown }>[] = [];
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: async (fn: string, args: unknown) => { calls.push({ fn, args }); const p = pending.shift(); if (p) return p; return answers.shift() ?? { data: [], error: null }; } }) }));
import ConversationList, { PAGE, type Conversation } from "./ConversationList";

const conv = (i: number, unread = false): Conversation => ({ match_id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, sport: "padel", club_name: "Batroun Club", club_slug: "batroun", timezone: "Asia/Beirut",
  start_at: "2026-12-07T15:00:00Z", end_at: null, status: "open", i_organize: i % 2 === 0, last_message_at: null, activity_at: `2026-12-06T10:${String(59 - i).padStart(2, "0")}:00Z`, unread });
beforeEach(() => { calls.length = 0; answers = []; pending = []; });
afterEach(cleanup);

describe("Messages inbox (0121)", () => {
  it("each conversation opens its game at the chat; unread ones are marked as such; no text or sender", () => {
    render(<ConversationList initial={[conv(1, true), conv(2)]} />);
    const links = screen.getAllByTestId("conversation");
    // the chat view (review of #285, finding 7): opening a conversation never marks the game's general notices read
    expect(links.map((a) => a.getAttribute("href"))).toEqual([`/matches/${conv(1).match_id}?view=chat#chat`, `/matches/${conv(2).match_id}?view=chat#chat`]);
    expect(links[0].textContent).toMatch(/^Unread: Padel · Batroun Club/);
    expect(links[1].textContent).not.toMatch(/Unread/);
  });
  it("Show older asks for the page after the last row (keyset), and appends without duplicates", async () => {
    const first = Array.from({ length: PAGE }, (_, i) => conv(i + 1));
    answers = [{ data: [conv(PAGE), conv(PAGE + 1)], error: null }];
    render(<ConversationList initial={first} />);
    fireEvent.click(screen.getByText("Show older"));
    await waitFor(() => expect(screen.getAllByTestId("conversation")).toHaveLength(PAGE + 1));
    expect(calls).toEqual([{ fn: "my_conversations", args: { p_limit: PAGE, p_before_at: first[PAGE - 1].activity_at, p_before_match: first[PAGE - 1].match_id } }]);
    expect(screen.queryByText("Show older")).toBeNull();   // a short page: nothing older
  });
  it("a failed page says so and keeps what is shown", async () => {
    answers = [{ data: null, error: { message: "Failed to fetch" } }];
    render(<ConversationList initial={Array.from({ length: PAGE }, (_, i) => conv(i + 1))} />);
    fireEvent.click(screen.getByText("Show older"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/Couldn't load more/));
    expect(screen.getAllByTestId("conversation")).toHaveLength(PAGE);
  });
  it("empty, and before 0121", () => {
    render(<ConversationList initial={[]} />);
    expect(screen.getByText(/No conversations yet/)).toBeTruthy();
    cleanup();
    render(<ConversationList initial={[]} unavailable />);
    expect(screen.getByText(/appear here soon/)).toBeTruthy();
  });
});

describe("the inbox stays current while open (review of #285, finding 5)", () => {
  const unreadOf = () => screen.getAllByTestId("conversation").map((a) => /Unread/.test(a.textContent ?? ""));
  it("a change elsewhere (Realtime) re-reads the loaded rows: a message arriving makes a row unread and moves it up", async () => {
    render(<ConversationList initial={[conv(1), conv(2)]} />);
    answers = [{ data: [{ ...conv(2, true), activity_at: "2026-12-06T11:00:00Z" }, conv(1)], error: null }];
    await act(async () => { window.dispatchEvent(new Event(NOTICES_CHANGED_EVENT)); });
    await waitFor(() => expect(unreadOf()).toEqual([true, false]));
    expect(screen.getAllByTestId("conversation")[0].getAttribute("href")).toContain(conv(2).match_id);
    expect(calls[0]).toEqual({ fn: "my_conversations", args: { p_limit: PAGE, p_before_at: null, p_before_match: null } });
  });
  it("read elsewhere (a read made in this browser or on another device): the row stops being unread", async () => {
    render(<ConversationList initial={[conv(1, true)]} />);
    answers = [{ data: [conv(1, false)], error: null }];
    await act(async () => { window.dispatchEvent(new Event(NOTICES_READ_EVENT)); });
    await waitFor(() => expect(unreadOf()).toEqual([false]));
  });
  it("an older answer that arrives late never replaces a newer one", async () => {
    render(<ConversationList initial={[conv(1, true)]} />);
    let releaseOld: (v: { data: unknown; error: unknown }) => void = () => {};
    pending = [new Promise((r) => { releaseOld = r; })];       // first re-read: slow, says unread
    answers = [{ data: [conv(1, false)], error: null }];         // second re-read: fast, says read
    await act(async () => { window.dispatchEvent(new Event(NOTICES_CHANGED_EVENT)); window.dispatchEvent(new Event(NOTICES_CHANGED_EVENT)); });
    await waitFor(() => expect(unreadOf()).toEqual([false]));
    await act(async () => { releaseOld({ data: [conv(1, true)], error: null }); });
    expect(unreadOf()).toEqual([false]);
  });
  it("a failed re-read keeps what is shown; older pages already loaded stay below the re-read rows", async () => {
    const first = Array.from({ length: PAGE + 2 }, (_, i) => conv(i + 1));
    render(<ConversationList initial={first} />);
    answers = [{ data: null, error: { message: "Failed to fetch" } }];
    await act(async () => { window.dispatchEvent(new Event(NOTICES_CHANGED_EVENT)); });
    expect(screen.getAllByTestId("conversation")).toHaveLength(PAGE + 2);
    answers = [{ data: first.slice(0, PAGE + 2), error: null }];
    await act(async () => { window.dispatchEvent(new Event(NOTICES_CHANGED_EVENT)); });
    await waitFor(() => expect(calls.at(-1)?.args).toEqual({ p_limit: PAGE + 2, p_before_at: null, p_before_match: null }));
    expect(screen.getAllByTestId("conversation")).toHaveLength(PAGE + 2);
  });
  it("polls every 30 s only while the page is visible", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "setTimeout"] });
    try {
      const vis = (v: string) => Object.defineProperty(document, "visibilityState", { configurable: true, get: () => v });
      vis("visible");
      render(<ConversationList initial={[conv(1)]} />);
      await act(async () => { vi.advanceTimersByTime(30_000); });
      expect(calls).toHaveLength(1);
      vis("hidden");
      await act(async () => { vi.advanceTimersByTime(5 * 30_000); });
      expect(calls).toHaveLength(1);
      vis("visible"); await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
      expect(calls).toHaveLength(2);
    } finally { vi.useRealTimers(); }
  });
});
