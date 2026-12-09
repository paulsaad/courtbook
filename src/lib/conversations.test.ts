import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CHAT_VIEW, chatHref } from "./conversations";

// Review of #285, finding 7: opening a conversation (Messages) must not clear the game's general notices (Bell).
describe("a conversation opens the game's chat view, which marks no general notice", () => {
  it("the inbox link carries the chat view", () => {
    expect(chatHref("abc")).toBe("/matches/abc?view=chat#chat");
    expect(CHAT_VIEW).toBe("chat");
  });
  it("the game page skips marking its notices in the chat view, and only there", () => {
    const page = readFileSync("src/app/matches/[id]/page.tsx", "utf8");
    expect(page).toContain("const chatView = (await searchParams)?.view === CHAT_VIEW;");
    expect(page).toContain("const marked = chatView ? [] : await markGameNoticesRead(supabase as never, user.id, id);");
    expect(page.match(/markGameNoticesRead\(/g)).toHaveLength(1);   // no other path marks them
  });
});
