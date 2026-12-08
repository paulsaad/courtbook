/**
 * WS11 (8 Dec): chat and inbox on a network that loses ANSWERS (the server acted, the phone never heard), through the
 * local fault proxy, on the REAL chat screen. messaging-offline covers a request that never left (the phone's own
 * network off) and the database rule for a repeated id; this covers the screen when the insert DID happen.
 * CH-2 and CH-3 are in their own file: run after CH-1 in the same file, their screens rendered nothing (an empty
 * tree, no error). Each passes alone and both pass together; the cause was not established (open item in the WS11 notes). Named "zlost" so it runs after the other messaging journeys (file order is the fixture plan: sequencer.js).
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
