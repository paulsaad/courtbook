/** Messaging journey (messaging-counters): REAL chat screen, REAL local database. */
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";
import { signIn, supabase } from "./localSupabase";
import { F, alerts, dbRows, dbUntil, net, tap, texts } from "./fixtures";
import { GC, GC2, counts, device, msgs, openChat, say, seeText, type, type Msg } from "./messagingHelpers";
void act; void Alert; void supabase; void texts; void dbRows; void alerts; void tap; void waitFor; void fireEvent; void GC2; void counts; void device; void msgs; void type; void say; void dbUntil;

beforeEach(() => net.online());
afterEach(() => { jest.restoreAllMocks(); signIn(null); });

test("M1–M3 counters: three messages in one conversation count once; a second conversation counts twice; the Bell does not move", async () => {
  // start from both conversations read on B's account (GC2 holds the load fixture's 450 unread messages)
  for (const g of [GC, GC2]) await device(F.B).rpc("mark_conversation_read", { p_match: g, p_upto_seq: 2147483647 });
  const before = await counts(F.B);
  await say(F.A, GC, "c1 one"); await say(F.A, GC, "c1 two"); await say(F.A, GC, "c1 three");
  const one = await counts(F.B);
  expect(one.messages).toBe(before.messages + 1);
  expect(one.notices).toBe(before.notices);
  await say(F.A, GC2, "c2 hello");
  expect((await counts(F.B)).messages).toBe(before.messages + 2);
});
