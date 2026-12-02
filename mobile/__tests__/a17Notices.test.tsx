/**
 * A17 acceptance (2 Dec), finding 4: a "new message" notice opened the game, not the chat.
 * Activity sent every notice to /game/[id]. Now a message notice opens the chat; every other kind keeps its target.
 * Access is still decided by the chat screen (members only, chat.test.tsx "A17 acceptance"), not by the link.
 */
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));

import { fireEvent, render, screen } from "@testing-library/react-native";
import { ActivityRow } from "../app/activity";
import { noticeTarget, type Notice } from "../lib/activity";

const n = (kind: string, o: Partial<Notice> = {}): Notice => ({ id: kind, kind, match_id: "m1", body: "Nour: see you at 6", created_at: "2026-12-02T10:00:00Z", read_at: null, ...o });
const OTHERS = ["join_request", "player_joined", "join_accepted", "join_declined", "player_removed", "player_left", "match_cancelled", "match_court_lost"];

describe("where a notice goes (A17, 2 Dec)", () => {
  beforeEach(() => mockPush.mockClear());

  it("a message notice opens the chat", async () => {
    await render(<ActivityRow n={n("match_message")} />);
    const row = screen.getByTestId("notice-match_message");
    expect(row.props.accessibilityHint).toBe("Opens the chat");
    await fireEvent.press(row);
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/chat/[id]", params: { id: "m1" } });
  });

  it.each(OTHERS)("%s still opens the game", async (kind) => {
    await render(<ActivityRow n={n(kind)} />);
    await fireEvent.press(screen.getByTestId(`notice-${kind}`));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/game/[id]", params: { id: "m1" } });
  });

  it("a notice with no game is not a link", async () => {
    expect(noticeTarget(n("match_message", { match_id: null }))).toBeNull();
    await render(<ActivityRow n={n("match_message", { match_id: null })} />);
    await fireEvent.press(screen.getByTestId("notice-match_message"));
    expect(mockPush).not.toHaveBeenCalled();
  });
});
