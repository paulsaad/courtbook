// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => <a href={href} {...rest}>{children}</a> }));
const calls: { fn: string; args: unknown }[] = [];
let answers: { data: unknown; error: unknown }[] = [];
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: async (fn: string, args: unknown) => { calls.push({ fn, args }); return answers.shift() ?? { data: [], error: null }; } }) }));
import ConversationList, { PAGE, type Conversation } from "./ConversationList";

const conv = (i: number, unread = false): Conversation => ({ match_id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, sport: "padel", club_name: "Batroun Club", club_slug: "batroun", timezone: "Asia/Beirut",
  start_at: "2026-12-07T15:00:00Z", end_at: null, status: "open", i_organize: i % 2 === 0, last_message_at: null, activity_at: `2026-12-06T10:${String(59 - i).padStart(2, "0")}:00Z`, unread });
beforeEach(() => { calls.length = 0; answers = []; });
afterEach(cleanup);

describe("Messages inbox (0121)", () => {
  it("each conversation opens its game at the chat; unread ones are marked as such; no text or sender", () => {
    render(<ConversationList initial={[conv(1, true), conv(2)]} />);
    const links = screen.getAllByTestId("conversation");
    expect(links.map((a) => a.getAttribute("href"))).toEqual([`/matches/${conv(1).match_id}#chat`, `/matches/${conv(2).match_id}#chat`]);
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
