/**
 * WS1 (16 Dec): the first-launch choice. MatchSlot · FIND · BOOK · PLAY · Player (primary) · Club Owner · sign in.
 * Once per phone, only before anyone has signed in; the choice opens a journey and grants nothing.
 */
const mockState = { status: "signed-out" as "signed-out" | "signed-in" | "loading" };
const mockFlags: Record<string, string> = {};
const mockPush = jest.fn();
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(async (k: string) => mockFlags[k] ?? null), setItemAsync: jest.fn(async (k: string, v: string) => { mockFlags[k] = v; }) }));
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock("../lib/session", () => ({ useSession: () => (mockState.status === "signed-in" ? { status: "signed-in", session: { user: { id: "u-1" } } } : { status: mockState.status }) }));

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { IntroChoice } from "../components/IntroChoice";

beforeEach(() => { mockState.status = "signed-out"; for (const k of Object.keys(mockFlags)) delete mockFlags[k]; mockPush.mockReset(); });
const show = async () => { const r = await render(<IntroChoice />); await act(async () => {}); return r; };

it("first launch, signed out: the approved words, Player first and primary, Coach, Club Owner and sign-in present", async () => {
  await show();
  expect(screen.getByTestId("intro-choice")).toBeTruthy();
  expect(screen.getByText("MatchSlot")).toBeTruthy();
  expect(screen.getByText("FIND · BOOK · PLAY")).toBeTruthy();
  const buttons = screen.getAllByRole("button").map((b) => b.props.accessibilityLabel);
  expect(buttons).toEqual(["Player", "Coach", "Club Owner", "I already have an account · Sign in"]);   // 18 Dec: three roles
  // no long explanations: the only text is the name, the tagline and the three buttons
  expect(screen.queryAllByText(/./).map((t) => t.props.children).filter((c) => typeof c === "string")).toEqual(
    expect.arrayContaining(["MatchSlot", "FIND · BOOK · PLAY"]));
});

it.each([
  ["Player", "intro-player", null],
  ["Coach", "intro-coach", "/register-coach"],
  ["Club Owner", "intro-club-owner", "/register-club"],
  ["Sign in", "intro-sign-in", "/sign-in"],
])("%s closes it for good and opens its journey", async (_n, id, path) => {
  await show();
  await fireEvent.press(screen.getByTestId(id)); await act(async () => {});
  expect(screen.queryByTestId("intro-choice")).toBeNull();
  expect(mockFlags["intro-choice-seen-v1"]).toBe("1");
  if (path) expect(mockPush).toHaveBeenCalledWith(path); else expect(mockPush).not.toHaveBeenCalled();
  const again = await show();                       // a later launch
  expect(again.queryByTestId("intro-choice")).toBeNull();
});

it("an existing user (signed in, e.g. after an update) never sees it, and it is marked seen", async () => {
  mockState.status = "signed-in";
  await show();
  expect(screen.queryByTestId("intro-choice")).toBeNull();
  expect(mockFlags["intro-choice-seen-v1"]).toBe("1");
});

it("never shown while the session or the flag is unknown", async () => {
  mockState.status = "loading";
  await show();
  expect(screen.queryByTestId("intro-choice")).toBeNull();
});
