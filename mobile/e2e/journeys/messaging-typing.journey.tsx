/** Messaging journey (messaging-typing): REAL chat screen, REAL local database. */
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";
import { signIn, supabase } from "./localSupabase";
import { F, alerts, dbRows, dbUntil, net, tap, texts } from "./fixtures";
import { GC, GC2, counts, device, msgs, openChat, say, seeText, type, type Msg } from "./messagingHelpers";
void act; void Alert; void supabase; void texts; void dbRows; void alerts; void tap; void waitFor; void fireEvent; void GC2; void counts; void device; void msgs; void type; void say; void dbUntil;

beforeEach(() => net.online());
afterEach(() => { jest.restoreAllMocks(); signIn(null); });

test("incoming while typing: A writes while B has a draft → the draft stays, A's message appears", async () => {
  await say(F.A, GC, "typing-test anchor");
  await openChat(F.B, GC);
  await seeText("typing-test anchor");
  await type("half-typed reply");
  await say(F.A, GC, "message arriving while B types");
  await waitFor(() => expect(screen.getByText("message arriving while B types")).toBeTruthy(), { timeout: 40000 });
  expect(screen.getByTestId("chat-input").props.value).toBe("half-typed reply");
}, 60000);
