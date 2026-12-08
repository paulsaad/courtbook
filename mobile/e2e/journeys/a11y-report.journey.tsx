/**
 * Accessibility journey (report sheet, alone: a fresh app state): the principal screens, rendered with real data from the local database, audited control by
 * control (a11y.ts). Every problem found is fixed in the app; this suite keeps them fixed.
 */
import { act, screen, waitFor } from "@testing-library/react-native";
import Booking from "../../app/booking/[id]";
import Game from "../../app/game/[id]";
import Chat from "../../app/chat/[id]";
import Post from "../../app/games/post";
import { signIn } from "./localSupabase";
import { F, net, show, texts } from "./fixtures";
import * as A from "./a11y";
const audit = (w: string) => { const r = A.audit(w); console.log(`A11Y ${w}: ${A.audited} controls audited`); expect(A.audited).toBeGreaterThan(0); return r; };

const GC = "90000000-0000-4000-8000-0000000000c1";
const ready = async (text: RegExp) => { await waitFor(() => { if (!text.test(texts().join(" "))) throw new Error(`not yet: ${texts().slice(0, 40).join(" | ")}`); }, { timeout: 20000 }); await act(async () => { await new Promise((r) => setTimeout(r, 300)); }); };

beforeEach(() => net.online());
afterEach(() => signIn(null));

test("report sheet (reason choices) on a game", async () => {
  signIn(F.B); await show(<Game />, { id: GC });                  // B plays in this game
  await ready(/Report this game/);
  const { fireEvent } = jest.requireActual("@testing-library/react-native");
  await act(async () => { await fireEvent.press(screen.getByText("Report this game")); });
  await ready(/Spam/);
  expect(audit("report sheet")).toEqual([]);
});
