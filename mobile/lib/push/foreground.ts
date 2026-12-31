import type { Push } from "./payload";

/**
 * A push arriving while the app is in front (plan §3.3, O7): another account's payload is dropped (no banner); a sync
 * is never shown; a chat message for the chat on screen and a join request for the game on screen get no banner.
 * Everything else shows the banner. Receiving a push marks nothing read.
 */
export function showInForeground(push: Push | null, me: string | null, screen: { chat: string | null; game: string | null; lesson?: string | null }): boolean {
  if (!push || push.t === "r" || !me || push.p !== me) return false;
  if (push.t === "c") return screen.chat !== push.m;
  if (push.k === "join_request" && push.m && screen.game === push.m) return false;
  if (push.k === "lesson_message" && push.l && screen.lesson === push.l) return false;   // 19 Dec: that lesson chat is open
  return true;
}
