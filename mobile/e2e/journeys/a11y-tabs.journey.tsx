/** Accessibility audit of the tab screens and lists, with real data from the local database (a11y.ts). */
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
];
test.each(SCREENS)("%s", async (name, load) => {
  const Screen = load().default;
  signIn(F.A); await show(<Screen />, {});
  await settle();
  expect(audit(name)).toEqual([]);
}, 60000);
