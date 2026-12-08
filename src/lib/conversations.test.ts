import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CHAT_VIEW, chatHref } from "./conversations";

// Review of #285, finding 7: opening a conversation (Messages) must not clear the game's general notices (Bell).
describe("a conversation opens the game's chat view, which marks no general notice", () => {
  it("the inbox link carries the chat view", () => {
    expect(chatHref("abc")).toBe("/matches/abc?view=chat#chat");
    expect(CHAT_VIEW).toBe("chat");
  });
  it("the game page gives its seen-tracking no notices in the chat view, and only there (0.8.0: marks only on sight)", () => {
    const page = readFileSync("src/app/matches/[id]/page.tsx", "utf8");
    expect(page).toContain("const chatView = (await searchParams)?.view === CHAT_VIEW;");
    expect(page).toContain("const seenZones = chatView ? {} : gameNoticeZones(unreadRes.error ? [] : unreadRes.data);");
    expect(page.match(/byZone=\{/g)).toHaveLength(1);   // the one provider, fed only from seenZones
    expect(page).toContain("byZone={seenZones}");
  });
});
