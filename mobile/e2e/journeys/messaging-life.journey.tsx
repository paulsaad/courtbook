/**
 * Chat in the game's later life (D13, 7 Dec): a cancelled game, a removed player, a very long name, and the chat
 * opened from a notice's destination. REAL chat screen, REAL local database; its own game (organiser E1, players
 * E2 and E3) so no other messaging file is affected.
 */
import { screen, waitFor } from "@testing-library/react-native";
import { noticeTarget } from "../../lib/activity";
import { msgs, openChat, say, seeText, device } from "./messagingHelpers";
import { net, serviceInsert, serviceUpdate, texts } from "./fixtures";
import { beirutAt } from "../beirut";   // club time, DST-safe (14 Dec, T2)

const E = (n: number) => `e${n}000000-0000-4000-8000-0000000000e${n}`;
const G = "9d000000-0000-4000-8000-0000000000d1";
const at = (days: number, hh: string) => { return beirutAt(new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10), Number(hh.slice(0, 2)), Number(hh.slice(3, 5))).toISOString(); };
const LONG = "Synthetic Alexandra-Marie Haddad-Khoury Abi-Nader of Batroun North";

beforeAll(async () => {
  await serviceUpdate("profiles", `id=eq.${E(3)}`, { name: LONG });
  await serviceInsert("matches", [{ id: G, club_id: "c0000000-0000-4000-8000-00000000000c", sport: "padel", organizer_id: E(1), start_at: at(3, "19:00"), end_at: at(3, "20:30"), players_needed: 3, join_mode: "open", note: "Chat life" }]);
  await serviceInsert("match_players", [{ match_id: G, profile_id: E(2), status: "accepted" }, { match_id: G, profile_id: E(3), status: "accepted" }]);
});
beforeEach(() => net.online());

test("CH-1 a message notice opens this game's chat; a very long sender name is shown without breaking the screen", async () => {
  expect(noticeTarget({ kind: "match_message", match_id: G })).toMatchObject({ pathname: "/chat/[id]", params: { id: G } });
  await say(E(3), G, "long-name hello");
  await openChat(E(2), G);
  await seeText("long-name hello");
  expect(texts().join(" ")).toMatch(/Synthetic Alexandra-Marie/);
  expect(screen.getByTestId("chat-input")).toBeTruthy();
});

test("CH-2 a removed player: the database refuses their messages and their chat closes; others still see the history", async () => {
  const rm = await device(E(1)).rpc("remove_player", { p_match: G, p_profile: E(3) });   // the organiser's real removal path
  expect(rm.error).toBeNull();
  const { error } = await device(E(3)).from("match_messages").insert({ id: crypto.randomUUID(), match_id: G, profile_id: E(3), body: "after removal" });
  expect(error).not.toBeNull();
  await openChat(E(3), G);
  await waitFor(() => expect(screen.queryByTestId("chat-input")).toBeNull(), { timeout: 20000 });
  expect(screen.queryByText("long-name hello")).toBeNull();
  await openChat(E(2), G);
  await seeText("long-name hello");
});

test("CH-3 a cancelled game: nobody can write (database refuses); the chat says the game was cancelled", async () => {
  await serviceUpdate("matches", `id=eq.${G}`, { status: "cancelled" });
  const before = (await msgs(G)).length;
  const { error } = await device(E(2)).from("match_messages").insert({ id: crypto.randomUUID(), match_id: G, profile_id: E(2), body: "after cancel" });
  expect(error).not.toBeNull();
  expect((await msgs(G)).length).toBe(before);
  await openChat(E(2), G);
  await waitFor(() => expect(texts().join(" ")).toMatch(/cancelled/i), { timeout: 20000 });
  expect(screen.queryByTestId("chat-input")).toBeNull();
});
