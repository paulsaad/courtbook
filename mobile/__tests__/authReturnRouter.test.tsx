/**
 * D5 (20 Dec), through the REAL Expo Router: on Android the browser's return to `matchslot://auth-callback?code=…` reaches
 * every Linking listener, Expo Router's included (expo-router/build/link/linking.js subscribe). Without +native-intent the
 * router navigated to that non-existent path: the "Unmatched Route" page, showing the return address with its code,
 * replaced the sign-in screen while the code was exchanged, and a sign-in error could no longer be shown.
 * The negative control (the same map without +native-intent) shows that defect on this router version, so the test
 * fails if the fix is removed or stops being read.
 */
import { Text } from "react-native";
import { act, renderRouter, screen } from "expo-router/testing-library";
import { router } from "expo-router";

declare const require: (m: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
const listeners: ((e: { url: string }) => void)[] = [];
// what Android delivers when the Custom Tab redirects back (the testing library's own mock drops listeners)
require("expo-linking").addEventListener = (_t: string, cb: (e: { url: string }) => void) => { listeners.push(cb); return { remove() {} }; };

const RETURN = "matchslot://auth-callback?code=abcdefgh12345678";
function routes(withIntent: boolean) {
  const map: Record<string, unknown> = {
    _layout: { default: () => { const { Stack } = require("expo-router"); return <Stack />; } },
    index: () => <Text>HOME</Text>,
    "sign-in": () => <Text>SIGN-IN</Text>,
    "booking/[id]": () => <Text>BOOKING</Text>,
  };
  if (withIntent) map["+native-intent"] = require("../app/+native-intent");
  return map;
}
async function signInThenReturn(withIntent: boolean, url = RETURN) {
  listeners.length = 0;
  await renderRouter(routes(withIntent) as never, { initialUrl: "/" });
  await act(async () => { router.push("/sign-in"); });
  expect(screen.getByText("SIGN-IN")).toBeTruthy();
  await act(async () => { for (const l of listeners) await l({ url }); });
  await act(async () => { await Promise.resolve(); jest.runOnlyPendingTimers(); });
}

it("negative control (this router version, no +native-intent): the return shows Unmatched Route over sign-in", async () => {
  await signInThenReturn(false);
  expect(screen.queryByTestId("expo-router-unmatched")).toBeTruthy();
  expect(screen.queryByText("SIGN-IN")).toBeNull();
});

it("with the app's +native-intent: sign-in stays on screen while the code is exchanged; no Unmatched Route", async () => {
  await signInThenReturn(true);
  expect(screen.queryByTestId("expo-router-unmatched")).toBeNull();
  expect(screen.getByText("SIGN-IN")).toBeTruthy();
  // finish(): back to where the player was
  await act(async () => { if (router.canGoBack()) router.back(); });
  expect(screen.getByText("HOME")).toBeTruthy();
});

it("other links still navigate (a booking link while the app runs)", async () => {
  await signInThenReturn(true, "matchslot://booking/6f1c2a8e-1111-4111-8111-111111111111");
  expect(screen.getByText("BOOKING")).toBeTruthy();
});
