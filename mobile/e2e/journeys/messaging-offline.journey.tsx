/** Messaging journey (messaging-offline): REAL chat screen, REAL local database. */
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";
import { signIn, supabase } from "./localSupabase";
import { F, alerts, dbRows, dbUntil, net, tap, texts } from "./fixtures";
import { GC, GC2, counts, device, msgs, openChat, say, seeText, type, type Msg } from "./messagingHelpers";
void act; void Alert; void supabase; void texts; void dbRows; void alerts; void tap; void waitFor; void fireEvent; void GC2; void counts; void device; void msgs; void type; void say; void dbUntil;

beforeEach(() => net.online());
afterEach(() => { jest.restoreAllMocks(); signIn(null); });

test("offline: the composer does not offer sending (nothing can be sent); the database receives nothing", async () => {
  await say(F.A, GC, "offline-test anchor");
  await openChat(F.B, GC);
  await seeText("offline-test anchor");
  net.offline();
  await waitFor(() => expect(screen.queryByTestId("chat-send")).toBeNull(), { timeout: 10000 });
  net.online();
  expect(await screen.findByTestId("chat-send", {}, { timeout: 10000 })).toBeTruthy();
});

test("connection lost DURING a send: the message is kept as failed; a tap resends it; a double tap still makes ONE row", async () => {
  await say(F.A, GC, "drop-test anchor");
  await openChat(F.B, GC);
  await seeText("drop-test anchor");
  await type("Sent as the line drops");
  jest.requireActual("./localSupabase").setNetwork(false);           // the request itself fails; the phone still shows online
  await tap(screen.getByTestId("chat-send"));
  await act(async () => { await new Promise((r) => setTimeout(r, 1500)); });
  expect((await msgs(GC)).filter((m) => m.body === "Sent as the line drops")).toHaveLength(0);
  jest.requireActual("./localSupabase").setNetwork(true);
  const failed = await seeText("Sent as the line drops");
  await fireEvent.press(failed); await fireEvent.press(failed);
  await dbUntil<Msg>(`match_messages?match_id=eq.${GC}&body=eq.Sent as the line drops&select=id`, (r) => r.length > 0);
  await act(async () => { await new Promise((r) => setTimeout(r, 1000)); });
  expect((await msgs(GC)).filter((m) => m.body === "Sent as the line drops")).toHaveLength(1);
});

test("lost response: the same message id sent twice (a retry after a lost answer) makes ONE row", async () => {
  const id = crypto.randomUUID();
  const dev = device(F.B);
  await dev.from("match_messages").insert({ id, match_id: GC, profile_id: F.B, body: "lost answer" });
  const second = await dev.from("match_messages").insert({ id, match_id: GC, profile_id: F.B, body: "lost answer" });
  expect(second.error?.code).toBe("23505");
  expect((await msgs(GC)).filter((m) => m.id === id)).toHaveLength(1);
});
