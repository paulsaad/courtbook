/**
 * WS11 (8 Dec): chat and inbox on a network that loses ANSWERS (the server acted, the phone never heard), through the
 * local fault proxy, on the REAL chat screen. messaging-offline covers a request that never left (the phone's own
 * network off) and the database rule for a repeated id; this covers the screen when the insert DID happen.
 * Named "zlost" so it runs after the other messaging journeys (file order is the fixture plan: sequencer.js).
 * CH-1..CH-4 run in ONE file in this order on purpose (WS1, 8 Dec afternoon): before the fix, an un-awaited event in
 * CH-1 left a React act() scope open and every later screen in the file rendered blank (see e2e/actGuard.ts).
 */
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { Text } from "react-native";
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
  await fireEvent.press(screen.getByTestId("chat-send"));
  // the app's insert takes the one lost answer (the proxy matches by path, so no other read may go first)
  await waitFor(() => { if (!calls.some((c) => c.method === "POST" && c.url.includes("/match_messages"))) throw new Error("not sent yet"); }, { timeout: 10000 });
  await act(async () => { await new Promise((r) => setTimeout(r, 1000)); });
  await fault({ clear: true });
  // the server stored it even though the phone never heard back
  await dbUntil<Msg>(`match_messages?match_id=eq.${GC}&body=eq.Answer lost on the way back&select=id`, (r) => r.length > 0);
  const failed = await seeText("Answer lost on the way back");
  await act(async () => { await new Promise((r) => setTimeout(r, 1500)); });
  // the person retries, impatiently: the second tap lands while the first resend is still in flight (each press
  // resolves when its handler returns, not when the send ends)
  await fireEvent.press(failed); await fireEvent.press(failed);
  await act(async () => { await new Promise((r) => setTimeout(r, 2500)); });
  expect((await msgs(GC)).filter((m) => m.body === "Answer lost on the way back")).toHaveLength(1);
  await waitFor(() => expect(count("Answer lost on the way back")).toBe(1), { timeout: 10000 });
  expect(texts().join(" ")).not.toMatch(/Couldn't send|Tap to retry|Not sent/);
}, 90000);

test("CH-2 a chat read whose answer is lost while new messages arrive: no duplicate and no missing bubble after recovery", async () => {
  await say(F.A, GC, "zlost anchor 2");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const qc = require("../../lib/query").makeQueryClient();
  signIn(F.B);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Chat = require("../../app/chat/[id]").default;
  await show(<Chat />, { id: GC }, qc);
  await seeText("zlost anchor 2");
  await fault({ match: "/rpc/conversation_messages", mode: "lose_response", count: 2 });
  const sent = ["zlost one", "zlost two", "zlost three"];
  for (const b of sent) await say(F.A, GC, b);
  await act(async () => { await qc.refetchQueries({ type: "active" }); });   // a refresh whose answers are lost
  await act(async () => { await new Promise((r) => setTimeout(r, 4000)); });   // the retries
  await act(async () => { await qc.refetchQueries({ type: "active" }); });   // the next refresh
  for (const b of sent) await seeText(b);
  for (const b of [...sent, "zlost anchor 2"]) expect(count(b)).toBe(1);
}, 90000);

test("CH-3 the Messages inbox: a lost answer on its read never blanks the list; the next read shows it", async () => {
  await say(F.A, GC, "zlost inbox");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const qc = require("../../lib/query").makeQueryClient();
  signIn(F.B);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Messages = require("../../app/messages").default;
  await show(<Messages />, {}, qc);
  await waitFor(() => { if (/Loading/.test(texts().join(" ")) || texts().length < 3) throw new Error(`loading: ${JSON.stringify(screen.toJSON())?.slice(0, 400)} texts=${texts().join("|")}`); }, { timeout: 20000 });
  const before = texts().length;
  await fault({ match: "/", mode: "lose_response", count: 6 });
  await act(async () => { await qc.refetchQueries({ type: "active" }); });
  await act(async () => { await new Promise((r) => setTimeout(r, 5000)); });
  expect(texts().length).toBeGreaterThanOrEqual(before - 1);   // the list stays (a "Couldn't refresh" line may replace one)
  await fault({ clear: true });
  await act(async () => { await qc.refetchQueries({ type: "active" }); });
  await waitFor(() => expect(texts().join(" ")).not.toMatch(/Couldn't refresh/), { timeout: 15000 });
}, 90000);

test("CH-4 regression (WS1): after a chat send in this file, a new screen still renders (no act() scope left open)", async () => {
  await show(<Text>still rendering</Text>);
  expect(screen.getByText("still rendering")).toBeTruthy();
  const { actQueueOpen } = jest.requireActual("../actGuard") as { actQueueOpen: () => boolean };
  expect(actQueueOpen()).toBe(false);
});
