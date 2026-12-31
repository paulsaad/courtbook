/**
 * Messages that appear after an action are read out to TalkBack and VoiceOver users (release pass, 2 Dec). React Native
 * 0.88's `alert` role does not do it: Android only names the role, iOS maps it to nothing. lib/announce.ts announces;
 * on Android an alert Text is also a polite live region, which speaks later changes (never both for one change).
 */
const mockStore = { state: {} as Record<string, unknown>, listeners: new Set<() => void>() };
jest.mock("../lib/pendingReservation", () => ({
  reservations: () => ({
    subscribe: (l: () => void) => { mockStore.listeners.add(l); return () => mockStore.listeners.delete(l); },
    getState: () => mockStore.state,
    check: jest.fn(), acknowledge: jest.fn(),
  }),
}));
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("../lib/supabase", () => ({ supabase: {} }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));

import { AccessibilityInfo, Platform } from "react-native";
import { act, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { onlineManager } from "@tanstack/react-query";
import { shouldAnnounce, plainText } from "../lib/announce";
import { AlertText, Text } from "../components/Text";
import { ErrorState } from "../components/StateView";
import { OfflineBanner } from "../components/OfflineBanner";
import { PendingReservationBanner, describe as describeSel, foundTitle } from "../components/PendingReservation";

let announce: jest.SpyInstance;
beforeEach(() => { announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => {}); });
afterEach(() => { announce.mockRestore(); jest.restoreAllMocks(); });
const said = () => announce.mock.calls.map((c) => c[0]);
const onAndroid = () => jest.replaceProperty(Platform, "OS", "android");

describe("the rule", () => {
  it.each([
    // os, live region, message, previous, announce?
    ["ios", true, "A", null, true], ["ios", true, "B", "A", true], ["ios", true, "A", "A", false], ["ios", false, null, "A", false],
    ["android", true, "A", null, true], ["android", true, "B", "A", false],   // live region speaks the change
    ["android", false, "B", "A", true], ["android", false, "A", "A", false], ["android", true, null, null, false],
    ["web", false, "A", null, false],
  ] as const)("%s, live region %s: %s after %s → %s", (os, live, msg, prev, want) => {
    expect(shouldAnnounce(os, live, msg, prev)).toBe(want);
  });
  it("only plain text is announced", () => {
    expect(plainText("Not saved")).toBe("Not saved");
    expect(plainText(["You can keep up to ", 10, " areas."])).toBe("You can keep up to 10 areas.");
    expect(plainText(<Text>x</Text>)).toBeNull();
  });
});

describe("an alert Text", () => {
  it("iOS: read out when it appears and when it changes, once each; a plain Text is not", async () => {
    const r = await render(<><Text accessibilityRole="alert">Couldn't save. Try again.</Text><Text>Not an alert</Text></>);
    expect(said()).toEqual(["Couldn't save. Try again."]);
    await r.rerender(<><Text accessibilityRole="alert">This account is closed.</Text><Text>Not an alert</Text></>);
    await r.rerender(<><Text accessibilityRole="alert">This account is closed.</Text><Text>Not an alert</Text></>);
    expect(said()).toEqual(["Couldn't save. Try again.", "This account is closed."]);
  });
  it("Android: read out when it appears; a change while shown is left to its polite live region", async () => {
    onAndroid();
    const r = await render(<Text accessibilityRole="alert" testID="p">Couldn't save. Try again.</Text>);
    expect(screen.getByTestId("p").props.accessibilityLiveRegion).toBe("polite");
    await r.rerender(<Text accessibilityRole="alert" testID="p">This account is closed.</Text>);
    expect(said()).toEqual(["Couldn't save. Try again."]);
    await r.rerender(<></>);
    await r.rerender(<Text accessibilityRole="alert" testID="p">Couldn't save. Try again.</Text>);   // shown again: new
    expect(said()).toEqual(["Couldn't save. Try again.", "Couldn't save. Try again."]);
  });
  it("AlertText (React Native's own Text) behaves the same; only the interface face is added", async () => {
    await render(<AlertText accessibilityRole="alert" style={{ color: "red" }} testID="a">Enter the 6-digit code.</AlertText>);
    expect(said()).toEqual(["Enter the 6-digit code."]);
    // its own style, plus only the interface face (Paul 23 Dec: Inter, not the phone's font)
    expect(screen.getByTestId("a").props.style).toEqual([{ color: "red" }, { fontFamily: "Inter_400Regular", fontWeight: "normal" }]);
  });
});

describe("views that come and go", () => {
  const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
  it.each(["ios", "android"] as const)("%s: the offline bar is read out every time it appears", async (os) => {
    if (os === "android") onAndroid();
    onlineManager.setOnline(true);
    await render(<SafeAreaProvider initialMetrics={metrics}><OfflineBanner /></SafeAreaProvider>);
    for (const online of [false, true, false]) await act(async () => onlineManager.setOnline(online));
    expect(said()).toEqual(["You're offline. What you see may be out of date.", "You're offline. What you see may be out of date."]);
    onlineManager.setOnline(true);
  });
  it("a page that failed to load is read out, without saying its title twice", async () => {
    await render(<ErrorState error={new TypeError("Network request failed")} />);
    expect(said()).toEqual(["No connection. Check your internet and try again."]);
  });

  const sel = { key: "k", mode: "desk", clubId: "c1", clubName: "Batroun Padel", timezone: "Asia/Beirut", courtId: "k1", courtName: "Court 1", date: "2026-12-05", start: "2026-12-05T16:00:00Z", minutes: 60, price: null };
  const setState = async (st: Record<string, unknown>) => act(async () => { mockStore.state = { userId: "me", loaded: true, notice: null, ...st }; mockStore.listeners.forEach((l) => l()); });
  it.each(["ios", "android"] as const)("%s: a booking's way to its outcome is heard at each step, once", async (os) => {
    if (os === "android") onAndroid();
    mockStore.state = { userId: "me", loaded: true, pending: null, phase: "idle", note: null, outcome: null, notice: null };
    await render(<PendingReservationBanner />);
    await setState({ pending: { userId: "me", sel }, phase: "sending", note: null, outcome: null });
    expect(said()).toEqual([]);                                             // "Reserving…" is not an outcome
    await setState({ pending: { userId: "me", sel }, phase: "uncertain", note: "We couldn't confirm your booking yet.", outcome: null });
    await setState({ pending: null, phase: "idle", note: null, outcome: { kind: "booked", userId: "me", sel, bookingId: "b1", status: "confirmed" } });
    expect(said()).toEqual(["Booking not confirmed yet. We couldn't confirm your booking yet.", `Your booking went through. ${describeSel(sel)}`]);
    expect(screen.getByTestId("pending-banner").props.accessibilityLiveRegion).toBeUndefined();   // the hook speaks; no double
    await setState({ pending: null, phase: "idle", note: null, outcome: { kind: "not-booked", userId: "me", sel, message: "That time was just taken." } });
    expect(said().at(-1)).toBe("Booking not made. That time was just taken.");
  });

  // 2 Dec: the token check can find the booking long after it was made; it says "went through" only if it still is.
  it.each([
    ["confirmed", "Your booking went through", true],
    ["cancelled", "Booking made, then cancelled", false],
    ["expired", "Not booked because the hold expired", false],
    ["pending", "Court held, waiting for payment", false],
    ["something_new", "Check this booking", false],
  ] as const)("a found booking that is %s: \"%s\", seen and heard", async (status, title, ok) => {
    expect(foundTitle(status)).toEqual({ title, ok });
    mockStore.state = { userId: "me", loaded: true, pending: null, phase: "idle", note: null, outcome: null, notice: null };
    await render(<PendingReservationBanner />);
    await setState({ pending: null, phase: "idle", note: null, outcome: { kind: "booked", userId: "me", sel, bookingId: "b1", status } });
    expect(screen.getByText(title)).toBeTruthy();
    if (!ok) expect(screen.queryByText("Your booking went through")).toBeNull();
    expect(said().at(-1)).toBe(`${title}. ${describeSel(sel)}`);
    expect(screen.getByText("View booking")).toBeTruthy();                  // the booking page shows the details
  });
});
