/**
 * Accessibility journeys: the principal screens, rendered with real data from the local database, audited control by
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

test("booking screen (own booking, pay at the club)", async () => {
  signIn(F.A); await show(<Booking />, { id: F.bookingA3 });
  await ready(/at the club/);
  expect(audit("booking")).toEqual([]);
});

test("game screen, organiser with a join request waiting", async () => {
  signIn(F.A); await show(<Game />, { id: F.gameApproval });
  await ready(/Players/);
  expect(audit("game/organiser")).toEqual([]);
});

test("game screen, outsider", async () => {
  signIn(F.D); await show(<Game />, { id: F.gameApproval });
  await ready(/Players|not available/);
  expect(audit("game/outsider")).toEqual([]);
});

test("chat screen", async () => {
  signIn(F.B); await show(<Chat />, { id: GC });
  await ready(/Chat|message|Today|game/i);
  expect(audit("chat")).toEqual([]);
});

test("post a game", async () => {
  signIn(F.D); await show(<Post />, { club: F.club });
  await ready(/Sport/);
  expect(audit("post")).toEqual([]);
});

void screen;

test("post a game, after choosing a sport (club choices shown)", async () => {
  signIn(F.D); await show(<Post />, {});
  await ready(/Sport/);
  const { tap } = jest.requireActual("./fixtures");
  await tap(await screen.findByTestId("sport-tennis")); await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
  await ready(/Club/);
  expect(audit("post/club choices")).toEqual([]);
});

