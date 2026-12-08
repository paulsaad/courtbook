/** Messaging journey (messaging-block): REAL chat screen, REAL local database. */
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";
import { signIn, supabase } from "./localSupabase";
import { F, alerts, dbRows, dbUntil, net, tap, texts } from "./fixtures";
import { GC, GC2, counts, device, msgs, openChat, say, seeText, type, type Msg } from "./messagingHelpers";
void act; void Alert; void supabase; void texts; void dbRows; void alerts; void tap; void waitFor; void fireEvent; void GC2; void counts; void device; void msgs; void type; void say; void dbUntil;

beforeEach(() => net.online());
afterEach(() => { jest.restoreAllMocks(); signIn(null); });

test("block: B blocks C from a message → block in the database; C's messages are hidden for B", async () => {
  const id = await say(F.C, GC, "block-test words");
  jest.spyOn(Alert, "alert").mockImplementation((title, _m, buttons) => {
    const want = title === "Synthetic Cy" ? "Block Synthetic Cy" : (buttons ?? []).find((b) => b.style === "destructive")?.text;
    buttons?.find((b) => b.text === want)?.onPress?.();
  });
  await openChat(F.B, GC);
  await tap(await screen.findByTestId(`msg-${id}`, {}, { timeout: 20000 }));
  const rows = await dbUntil<{ blocked_id: string }>(`player_blocks?blocker_id=eq.${F.B}&select=blocked_id`, (r) => r.length > 0);
  expect(rows.map((r) => r.blocked_id)).toContain(F.C);
  await waitFor(() => expect(screen.queryByText("block-test words")).toBeNull(), { timeout: 20000 });
});

test("leaving the game: C leaves → C cannot write (database refuses) and C's chat is closed", async () => {
  signIn(F.C);
  const { error: le } = await supabase.rpc("leave_match", { p_match: GC });
  expect(le).toBeNull();
  const { error } = await device(F.C).from("match_messages").insert({ id: crypto.randomUUID(), match_id: GC, profile_id: F.C, body: "after leaving" });
  expect(error).not.toBeNull();
  await openChat(F.C, GC);
  await waitFor(() => expect(screen.queryByTestId("chat-input")).toBeNull(), { timeout: 20000 });
  await waitFor(() => expect(texts().join(" ")).toMatch(/no longer|isn't available|for the players/i), { timeout: 20000 });
});

test("an outsider (D) opening the chat by link sees no messages and cannot write", async () => {
  await openChat(F.D, GC);
  await waitFor(() => expect(texts().join(" ")).toMatch(/for the players|no longer|isn't available/i), { timeout: 20000 });
  expect(screen.queryByText("block-test words")).toBeNull();
  expect(screen.queryByTestId("chat-input")).toBeNull();
});
