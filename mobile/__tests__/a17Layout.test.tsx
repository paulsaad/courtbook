/**
 * A17 acceptance (2 Dec), findings 1, 2, 8 and B: the phone's edges are handled once, in the root layout.
 * 1/8: content (the wrong-code message, Done, a note field, "Report this game") sat under Android's navigation bar:
 *      each screen chose its own bottom padding and many forgot the bar. Now every stacked screen stops above it.
 * 2:   the offline bar floated over the top of the screen and covered the Courts and Bookings titles; the status bar
 *      icons were dark on the dark bar. Now it takes its place in the layout and the icons turn light.
 * B:   the test-mode strip (test builds only) floated over buttons and tab labels at the bottom. Same fix.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { act, render, screen } from "@testing-library/react-native";
import { StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { onlineManager } from "@tanstack/react-query";

const mockStatusBar: { style: string | undefined }[] = [];
jest.mock("expo-status-bar", () => ({ StatusBar: (p: { style?: string }) => { mockStatusBar.push({ style: p.style }); return null; } }));
// a stand-in for expo-router's Stack: records the options every screen gets, and shows what a screen is told
const mockStack: { options?: { contentStyle?: { paddingBottom?: number } } } = {};
jest.mock("expo-router", () => {
  const { Text: T } = jest.requireActual("react-native");
  const { useSafeAreaInsets: use } = jest.requireActual("react-native-safe-area-context");
  function Probe() { const i = use(); return <T testID="screen-insets">{`${i.top},${i.bottom}`}</T>; }
  const Stack = ({ screenOptions, children }: { screenOptions: unknown; children: unknown }) => { mockStack.options = screenOptions as never; void children; return <Probe />; };
  Stack.Screen = () => null;
  return { Stack, usePathname: () => "/", router: { push: jest.fn() } };
});
jest.mock("../components/AgeGate", () => ({ AgeGate: () => null }));
jest.mock("../components/WelcomeStep", () => ({ WelcomeStep: () => null }));
jest.mock("../components/IntroChoice", () => ({ IntroChoice: () => null }));   // the first-launch cover (16 Dec) is tested in introChoice
jest.mock("expo-font", () => ({ useFonts: () => [true, null] }));
jest.mock("expo-splash-screen", () => ({ preventAutoHideAsync: jest.fn(async () => {}), hideAsync: jest.fn(async () => {}) }));
jest.mock("../lib/crash", () => ({ startCrashReporting: jest.fn(), wrapRoot: (c: unknown) => c }));
jest.mock("../lib/query", () => ({ makeQueryClient: jest.fn(), wireAppLifecycle: jest.fn() }));
jest.mock("../lib/session", () => ({ SessionProvider: ({ children }: { children: unknown }) => children, useSession: () => ({ status: "signed-out" }) }));
jest.mock("../lib/authRecovery", () => ({ trackPath: jest.fn() }));
jest.mock("../components/PendingReservation", () => ({ PendingReservationWatcher: () => null }));
jest.mock("../components/ConnectionBlocked", () => ({ ConnectionBlocked: () => null }));
jest.mock("../lib/supabase", () => ({ connectionBlocked: null, supabase: {} }));
jest.mock("../lib/testBuild", () => ({ TEST_BUILD: true, isTestBuild: () => true }));

import { Shell } from "../app/_layout";
import { OfflineBanner, OFFLINE } from "../components/OfflineBanner";
import { screenInsets } from "../lib/insets";
import { setFault, __setFaultsAvailableForTests } from "../lib/testFaults";

const PHONE = { frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 32, left: 0, right: 0, bottom: 48 } };
const shell = () => <SafeAreaProvider initialMetrics={PHONE}><Shell /></SafeAreaProvider>;
const told = () => screen.getByTestId("screen-insets").props.children as string;

afterEach(async () => { await act(async () => { onlineManager.setOnline(true); __setFaultsAvailableForTests(true); setFault("off"); }); mockStatusBar.length = 0; });

describe("the root layout handles the phone's edges once (A17, 2 Dec)", () => {
  it("every stacked screen stops above the navigation bar (48 here); screens are told the real edges", async () => {
    await render(shell());
    expect(mockStack.options?.contentStyle?.paddingBottom).toBe(48);
    expect(told()).toBe("32,48");
    expect(screen.queryByTestId("offline-banner")).toBeNull();
  });
  it("offline: the bar takes the top edge in the layout; screens are told the top is used; icons turn light", async () => {
    await render(shell());
    await act(async () => onlineManager.setOnline(false));
    const bar = await screen.findByTestId("offline-banner");
    expect(StyleSheet.flatten(bar.props.style).position).toBeUndefined();          // in the layout, not over it
    expect(StyleSheet.flatten(bar.props.style).paddingTop).toBe(32 + 4);           // under the status bar
    expect(told()).toBe("0,48");                                                    // headers are not pushed down twice
    expect(mockStatusBar.at(-1)).toEqual({ style: "light" });
    expect(screen.getByText(OFFLINE)).toBeTruthy();
    await act(async () => onlineManager.setOnline(true));                          // recovery: the bar goes, edges back
    expect(screen.queryByTestId("offline-banner")).toBeNull();
    expect(told()).toBe("32,48");
    expect(mockStatusBar.at(-1)).toEqual({ style: "dark" });                        // dark icons again on the light screen
  });
  it("one place decides the status bar (iPhone 11, 3 Dec: dark icons on the dark offline bar)", () => {
    // Two StatusBar elements (root: dark, bar: light) resolved by mount order. Exactly one may exist, in Shell.
    const fs = require("fs") as typeof import("fs");
    const path = require("path") as typeof import("path");
    const files: string[] = [];
    const walk = (d: string) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) =>
      e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) && files.push(path.join(d, e.name)));
    ["app", "components"].forEach((d) => walk(path.join(__dirname, "..", d)));
    const uses = files.flatMap((f) => (fs.readFileSync(f, "utf8").match(/<StatusBar\b/g) ?? []).map(() => path.relative(path.join(__dirname, ".."), f)));
    expect(uses).toEqual([path.join("app", "_layout.tsx")]);
  });
  it("test mode (test builds only): the strip takes the bottom edge; screens stop above the strip", async () => {
    await render(shell());
    await act(async () => { setFault("answer-lost"); });
    const strip = await screen.findByTestId("test-fault-strip");
    expect(StyleSheet.flatten(strip.props.style).position).toBeUndefined();
    expect(StyleSheet.flatten(strip.props.style).paddingBottom).toBe(48 + 2);
    expect(told()).toBe("32,0");
    expect(mockStack.options?.contentStyle?.paddingBottom).toBe(0);
  });
  it("screenInsets: only the edges a bar uses become 0", () => {
    const w = { top: 30, bottom: 40, left: 1, right: 2 };
    expect(screenInsets(w, { offline: false, testStrip: false })).toEqual(w);
    expect(screenInsets(w, { offline: true, testStrip: true })).toEqual({ top: 0, bottom: 0, left: 1, right: 2 });
  });
  it("the offline wording is true whether or not anything was loaded", () => {
    expect(OFFLINE).toBe("You're offline. What you see may be out of date.");
    void OfflineBanner; void View; void Text; void useSafeAreaInsets;
  });
});

// Guard: no screen pads for the navigation bar itself any more (the root layout does); only the tab bar does, and the
// bottom sheets, which are their own windows, use the window's real edges.
describe("navigation bar guard", () => {
  const files = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : []; });
  const src = [...files("app"), ...files("components")];
  it("only the tab bar reads the bottom inset with useSafeAreaInsets", () => {
    const offenders = src.filter((f) => /useSafeAreaInsets\(\)/.test(readFileSync(f, "utf8")) && /insets\.bottom/.test(readFileSync(f, "utf8")));
    // the player tab bar and the club workspace tab bar (0.9.0, app/desk/(ws)) + the coach workspace tab bar (18 Dec, app/coach-ws)
    expect(offenders.sort()).toEqual([join("app", "(tabs)", "_layout.tsx"), join("app", "desk", "(ws)", "_layout.tsx"), join("app", "coach-ws", "_layout.tsx")].sort());
  });
  it("bottom sheets (Modal) use the window's real edges", () => {
    const sheets = src.filter((f) => /<Modal\b/.test(readFileSync(f, "utf8")) && /insets\.bottom/.test(readFileSync(f, "utf8")));
    expect(sheets.length).toBeGreaterThan(0);
    for (const f of sheets) expect(readFileSync(f, "utf8")).toMatch(/useWindowInsets\(\)/);
  });
  it("no banner floats over the screens", () => {
    for (const f of ["components/OfflineBanner.tsx", "components/TestFaultBanner.tsx"]) expect(readFileSync(f, "utf8")).not.toMatch(/position: "absolute"/);
  });
});
