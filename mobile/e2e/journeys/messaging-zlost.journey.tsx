/**
 * WS11 (8 Dec): chat and inbox on a network that loses ANSWERS (the server acted, the phone never heard), through the
 * local fault proxy, on the REAL chat screen. messaging-offline covers a request that never left (the phone's own
 * network off) and the database rule for a repeated id; this covers the screen when the insert DID happen.
 * Named "zlost" so it runs after the other messaging journeys (file order is the fixture plan: sequencer.js).
 */
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { calls, realFetch, signIn } from "./localSupabase";
import { F, dbUntil, net, show, texts } from "./fixtures";
import { GC, msgs, openChat, say, seeText, type, type Msg } from "./messagingHelpers";

const env = (globalThis as unknown as { __journeyEnv: Record<string, string> }).__journeyEnv;
const fault = (f: object) => realFetch(`${env.API_URL}/__fault`, { method: "POST", body: JSON.stringify(f) });
const count = (t: string) => texts().filter((x) => x === t).length;

beforeEach(() => net.online());
afterEach(async () => { await fault({ clear: true }); signIn(null); });

test("CH-1 send whose answer is lost: the row exists once; the screen shows it failed, a retry (twice) settles it as sent, ONE bubble, ONE row", async () => {
  await say(F.A, GC, "zlost anchor 1");
  await openChat(F.B, GC);
  await seeText("zlost anchor 1");
  await fault({ match: "/match_messages", mode: "lose_response", count: 1 });
  await type("Answer lost on the way back");
  calls.length = 0;
  fireEvent.press(screen.getByTestId("chat-send"));
  // the app's insert takes the one lost answer (the proxy matches by path, so no other read may go first)
  await waitFor(() => { if (!calls.some((c) => c.method === "POST" && c.url.includes("/match_messages"))) throw new Error("not sent yet"); }, { timeout: 10000 });
  await act(async () => { await new Promise((r) => setTimeout(r, 1000)); });
  await fault({ clear: true });
  // the server stored it even though the phone never heard back
  await dbUntil<Msg>(`match_messages?match_id=eq.${GC}&body=eq.Answer lost on the way back&select=id`, (r) => r.length > 0);
  const failed = await seeText("Answer lost on the way back");
  await act(async () => { await new Promise((r) => setTimeout(r, 1500)); });
  fireEvent.press(failed); fireEvent.press(failed);   // the person retries, impatiently
  await act(async () => { await new Promise((r) => setTimeout(r, 2500)); });
  expect((await msgs(GC)).filter((m) => m.body === "Answer lost on the way back")).toHaveLength(1);
  await waitFor(() => expect(count("Answer lost on the way back")).toBe(1), { timeout: 10000 });
  expect(texts().join(" ")).not.toMatch(/Couldn't send|Tap to retry|Not sent/);
}, 90000);
