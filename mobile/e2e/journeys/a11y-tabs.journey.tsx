/** Accessibility audit of the tab screens and lists, with real data from the local database (a11y.ts). */
// the Notifications screen is audited as it is when push is ON (0.8.0 core ships OFF: it then shows one line, pushOffScreens)
jest.mock("../../lib/push/switch", () => ({ pushOn: () => true }));
import type React from "react";
import { act, waitFor } from "@testing-library/react-native";
import { signIn } from "./localSupabase";
import { F, net, show, texts } from "./fixtures";
import * as A from "./a11y";

const audit = (w: string) => { const r = A.audit(w); expect(A.audited).toBeGreaterThan(0); return r; };
const settle = async () => { await waitFor(() => { if (/Loading/.test(texts().join(" ")) || texts().length === 0) throw new Error(`loading: ${texts().slice(0, 20).join(" | ")}`); }, { timeout: 20000 }); await act(async () => { await new Promise((r) => setTimeout(r, 500)); }); };
beforeEach(() => net.online());
afterEach(() => signIn(null));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const SCREENS: [string, () => { default: React.ComponentType }][] = [
  ["profile", () => require("../../app/(tabs)/profile")],
  ["activity", () => require("../../app/activity")],
  ["messages", () => require("../../app/messages")],
  ["bookings", () => require("../../app/(tabs)/bookings")],
  ["games", () => require("../../app/(tabs)/games")],
  ["home", () => require("../../app/(tabs)/index")],
  // P1 (7 Dec evening): the screens the audit did not reach yet
  ["courts", () => require("../../app/(tabs)/courts")],
  ["coaches", () => require("../../app/coaches/index")],
  ["areas", () => require("../../app/areas")],
  ["help", () => require("../../app/help")],
  ["my-details", () => require("../../app/my-details")],
  ["notifications", () => require("../../app/notifications")],
];
test.each(SCREENS)("%s", async (name, load) => {
  const Screen = load().default;
  signIn(F.A); await show(<Screen />, {});
  await settle();
  expect(audit(name)).toEqual([]);
}, 60000);

// screens that need their subject: a club (with a time and court chosen), a coach, a game to edit, sign-in signed out
test("club page with a selection", async () => {
  const Club = require("../../app/club/[id]").default;
  signIn(F.A); await show(<Club />, { id: F.club, name: "Synthetic Pay-at-Club" });
  await settle();
  expect(audit("club")).toEqual([]);
}, 60000);
test("coach page", async () => {
  const Coach = require("../../app/coaches/[id]").default;
  signIn(F.A); await show(<Coach />, { id: "c0ac0000-0000-4000-8000-0000000000c1" });
  await settle();
  expect(audit("coach")).toEqual([]);
}, 60000);
test("edit a game", async () => {
  const Edit = require("../../app/games/edit").default;
  signIn(F.A); await show(<Edit />, { id: "90000000-0000-4000-8000-0000000000f2" });
  await settle();
  expect(audit("games/edit")).toEqual([]);
}, 60000);
test("sign-in", async () => {
  // the journey environment has no app.json: the redirect URL the screen derives from its scheme is given here
  jest.doMock("../../lib/authRedirect", () => ({ AUTH_REDIRECT_URL: "matchslot://auth-callback" }));
  const SignIn = require("../../app/sign-in").default;
  signIn(null); await show(<SignIn />, {});
  await act(async () => { await new Promise((r) => setTimeout(r, 500)); });
  expect(audit("sign-in")).toEqual([]);
}, 60000);
