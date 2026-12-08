/** Messaging journey (messaging-send): REAL chat screen, REAL local database. */
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";
import { signIn, supabase } from "./localSupabase";
import { F, alerts, dbRows, dbUntil, net, tap, texts } from "./fixtures";
import { GC, GC2, counts, device, msgs, openChat, say, seeText, type, type Msg } from "./messagingHelpers";
void act; void Alert; void supabase; void texts; void dbRows; void alerts; void tap; void waitFor; void fireEvent; void GC2; void counts; void device; void msgs; void type; void say; void dbUntil;

beforeEach(() => net.online());
afterEach(() => { jest.restoreAllMocks(); signIn(null); });

test("send: B types and sends → one row in the database with the typed text; the screen shows it", async () => {
  await say(F.A, GC, "send-test anchor");
  await openChat(F.B, GC);
  await seeText("send-test anchor");
  await type("See you at six");
  await tap(screen.getByTestId("chat-send"));
  const rows = await dbUntil<Msg>(`match_messages?match_id=eq.${GC}&body=eq.See you at six&select=id,profile_id,body,deleted_at`, (r) => r.length > 0);
  expect(rows).toHaveLength(1); expect(rows[0].profile_id).toBe(F.B);
  expect(await screen.findByText("See you at six")).toBeTruthy();
});
