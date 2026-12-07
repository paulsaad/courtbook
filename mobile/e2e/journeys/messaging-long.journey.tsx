/** Messaging journey (messaging-long): REAL chat screen, REAL local database. */
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";
import { signIn, supabase } from "./localSupabase";
import { F, alerts, dbRows, dbUntil, net, serviceInsert, tap, texts } from "./fixtures";
import { GC, GC2, counts, device, msgs, openChat, say, seeText, type, type Msg } from "./messagingHelpers";
void act; void Alert; void supabase; void texts; void dbRows; void alerts; void tap; void waitFor; void fireEvent; void GC2; void counts; void device; void msgs; void type; void say; void dbUntil;

beforeEach(() => net.online());
afterEach(() => { jest.restoreAllMocks(); signIn(null); });

test("long conversation: 450 messages → the screen opens on the newest and reads it in 3 page requests (no repeats) and shows it all", async () => {
  // 450 messages from seed-load.sql
  const { requests } = jest.requireActual("./localSupabase") as { requests: string[] };
  requests.length = 0;
  const t0 = Date.now();
  await openChat(F.B, GC2);
  await seeText("bulk 449", 30000);
  const opened = Date.now() - t0;
  const shown = screen.queryAllByTestId(/^msg-/).length;
  const pages = requests.filter((r) => r.endsWith("/rpc/conversation_messages")).length;
  // design (lib/chat.ts): the opening read takes the newest page, then older full pages, at most FULL_PAGES × PAGE
  expect(shown).toBeGreaterThanOrEqual(450); expect(shown).toBeLessThanOrEqual(5 * 200 + 5);
  expect(pages).toBe(3);                                            // 450 messages = pages of 200, 200, 50: no repeats
  console.log(`PERF long-conversation open: ${opened} ms, ${shown} message elements, ${pages} page reads, ${requests.length} requests in all: ${JSON.stringify(Object.entries(requests.reduce((a: Record<string, number>, r) => { a[r] = (a[r] ?? 0) + 1; return a; }, {})))}`);
}, 60000);
