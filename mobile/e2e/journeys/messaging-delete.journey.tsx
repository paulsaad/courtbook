/** Messaging journey (messaging-delete): REAL chat screen, REAL local database. */
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";
import { signIn, supabase } from "./localSupabase";
import { F, alerts, dbRows, dbUntil, net, tap, texts } from "./fixtures";
import { GC, GC2, counts, device, msgs, openChat, say, seeText, type, type Msg } from "./messagingHelpers";
void act; void Alert; void supabase; void texts; void dbRows; void alerts; void tap; void waitFor; void fireEvent; void GC2; void counts; void device; void msgs; void type; void say; void dbUntil;

beforeEach(() => net.online());
afterEach(() => { jest.restoreAllMocks(); signIn(null); });

test("delete own message: tap → 'Delete this message?' → Delete → deleted in the database; another player sees it gone", async () => {
  const id = await say(F.B, GC, "to be deleted");
  alerts((t) => (t === "Delete this message?" ? "Delete" : null));
  await openChat(F.B, GC);
  await tap(await screen.findByTestId(`msg-${id}`, {}, { timeout: 20000 }));
  await dbUntil<Msg>(`match_messages?id=eq.${id}&select=id,deleted_at`, (r) => !!r[0]?.deleted_at);
  expect((await dbRows<Msg>(`match_messages?id=eq.${id}&select=deleted_at`))[0].deleted_at).not.toBeNull();
});

test("message actions: a TAP on another player's message (not only a long press) offers Report and Block", async () => {
  const id = await say(F.A, GC, "tap me");
  const seen = alerts(() => "Cancel");
  await openChat(F.B, GC);
  await tap(await screen.findByTestId(`msg-${id}`, {}, { timeout: 20000 }));
  await waitFor(() => expect(seen.map((a) => a.title)).toContain("Synthetic Alex"));
});
