/**
 * A2 (#187) on the sign-in screen: an Apple sign-in that has just created a new account asks before anything is
 * written. Sign out → signed out, the name not saved, the screen stays. Continue → the name saved (if any), then the
 * screen closes. An existing account closes at once, with no notice.
 */
const mockReplace = jest.fn();
const mockSignOut = jest.fn(async () => ({ error: null }));
const mockStored = { id: "u1" as string | null };   // whose session the phone holds when a choice is tapped
jest.mock("../lib/supabase", () => ({ supabase: { auth: {
  signOut: (...a: unknown[]) => mockSignOut(...(a as [])),
  getSession: async () => ({ data: { session: mockStored.id ? { user: { id: mockStored.id } } : null } }),
} } }));
jest.mock("expo-router", () => ({ router: { canGoBack: () => false, back: jest.fn(), replace: (...a: unknown[]) => mockReplace(...a) }, useLocalSearchParams: () => ({}) }));
jest.mock("expo-apple-authentication", () => {
  const { Pressable } = jest.requireActual("react-native");
  return {
    AppleAuthenticationButton: ({ onPress }: { onPress: () => void }) => <Pressable testID="apple-button" onPress={onPress} />,
    AppleAuthenticationButtonType: { CONTINUE: 1 }, AppleAuthenticationButtonStyle: { BLACK: 2 },
  };
});
jest.mock("expo-linking", () => ({}));
jest.mock("expo-web-browser", () => ({ openAuthSessionAsync: jest.fn() }));
jest.mock("../lib/authRedirect", () => ({ AUTH_REDIRECT_URL: "matchslot-staging://auth-callback" }));
const mockSignInWithApple = jest.fn();
const mockSaveName = jest.fn(async () => {});
jest.mock("../lib/appleAuth", () => ({
  ...jest.requireActual("../lib/appleAuth"),
  appleAvailable: async () => true,
  signInWithApple: () => mockSignInWithApple(),
  saveAppleName: (...a: unknown[]) => mockSaveName(...(a as [])),
}));
jest.mock("../lib/appIdentity", () => ({ installedVariant: "production", serverVariant: "production" }));
const mockCapture = jest.fn();
jest.mock("../lib/appleTokenCapture", () => ({ captureAfterApple: (...a: unknown[]) => mockCapture(...a) }));

import { Alert } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import SignIn from "../app/sign-in";
import { NEW_APPLE_ACCOUNT } from "../lib/appleAuth";

type Btn = { text: string; onPress?: () => void };
let alert: jest.SpyInstance;
beforeEach(() => { jest.clearAllMocks(); mockStored.id = "u1"; alert = jest.spyOn(Alert, "alert").mockImplementation(() => {}); });
afterEach(() => alert.mockRestore());
const buttons = () => alert.mock.calls[0][2] as Btn[];

async function appleSignIn(result: unknown) {
  mockSignInWithApple.mockResolvedValue(result);
  await render(<SignIn />);
  await fireEvent.press(await screen.findByTestId("apple-button"));
}

describe("A2 on the sign-in screen", () => {
  it("a new account: the notice, and nothing written or closed until the person chooses", async () => {
    await appleSignIn({ ok: true, newAccount: true, userId: "u1", name: "Rana" });
    await waitFor(() => expect(alert).toHaveBeenCalledWith(NEW_APPLE_ACCOUNT.title, NEW_APPLE_ACCOUNT.body, expect.any(Array), { cancelable: false }));
    expect(buttons().map((b) => b.text)).toEqual(["Sign out", "Continue"]);
    expect(mockSaveName).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });
  it("Sign out: this phone is signed out; no name is saved; the screen stays", async () => {
    await appleSignIn({ ok: true, newAccount: true, userId: "u1", name: "Rana" });
    await waitFor(() => expect(alert).toHaveBeenCalled());
    buttons()[0].onPress?.();
    await waitFor(() => expect(mockSignOut).toHaveBeenCalledWith({ scope: "local" }));
    expect(mockSaveName).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });
  it("Continue: the name is saved, then the screen closes", async () => {
    await appleSignIn({ ok: true, newAccount: true, userId: "u1", name: "Rana" });
    await waitFor(() => expect(alert).toHaveBeenCalled());
    buttons()[1].onPress?.();
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(mockSaveName).toHaveBeenCalledWith("u1", "Rana");
    expect(mockSignOut).not.toHaveBeenCalled();
  });
  it("an existing account: no notice; the screen closes", async () => {
    await appleSignIn({ ok: true, newAccount: false, userId: "u1", name: null });
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(alert).not.toHaveBeenCalled();
  });
});

describe("review of #192 (3 Dec): a notice left open while another account signs in does nothing", () => {
  it("stale Sign out: the other account is not signed out", async () => {
    await appleSignIn({ ok: true, newAccount: true, userId: "u1", name: "Rana" });
    await waitFor(() => expect(alert).toHaveBeenCalled());
    mockStored.id = "u2";
    await act(async () => { buttons()[0].onPress?.(); });
    expect(mockSignOut).not.toHaveBeenCalled();
  });
  it("stale Continue: no name written to anyone, the screen does not act for the other account", async () => {
    await appleSignIn({ ok: true, newAccount: true, userId: "u1", name: "Rana" });
    await waitFor(() => expect(alert).toHaveBeenCalled());
    mockStored.id = "u2";
    await act(async () => { buttons()[1].onPress?.(); });
    expect(mockSaveName).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });
  it("signed out meanwhile: Sign out and Continue do nothing", async () => {
    await appleSignIn({ ok: true, newAccount: true, userId: "u1", name: "Rana" });
    await waitFor(() => expect(alert).toHaveBeenCalled());
    mockStored.id = null;
    await act(async () => { buttons()[0].onPress?.(); buttons()[1].onPress?.(); });
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(mockSaveName).not.toHaveBeenCalled();
  });
});

describe("#202: Apple's one-time code goes to the server only for the account that keeps it", () => {
  it("an existing account: sent for that account, after the sign-in, without holding the screen", async () => {
    await appleSignIn({ ok: true, newAccount: false, userId: "u1", name: null, code: "c-1" });
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(mockCapture).toHaveBeenCalledWith("u1", "c-1");
  });
  it("a new account: nothing until Continue; Continue sends it for that account", async () => {
    await appleSignIn({ ok: true, newAccount: true, userId: "u1", name: null, code: "c-2" });
    await waitFor(() => expect(alert).toHaveBeenCalled());
    expect(mockCapture).not.toHaveBeenCalled();
    buttons()[1].onPress?.();
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(mockCapture).toHaveBeenCalledWith("u1", "c-2");
  });
  it("a new account, Sign out: never sent", async () => {
    await appleSignIn({ ok: true, newAccount: true, userId: "u1", name: null, code: "c-3" });
    await waitFor(() => expect(alert).toHaveBeenCalled());
    buttons()[0].onPress?.();
    await waitFor(() => expect(mockSignOut).toHaveBeenCalled());
    expect(mockCapture).not.toHaveBeenCalled();
  });
  it("a stale Continue (another account signed in by then): never sent", async () => {
    await appleSignIn({ ok: true, newAccount: true, userId: "u1", name: null, code: "c-4" });
    await waitFor(() => expect(alert).toHaveBeenCalled());
    mockStored.id = "u2";
    buttons()[1].onPress?.();
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(mockCapture).not.toHaveBeenCalled();
  });
  it("a capture that throws never blocks the sign-in", async () => {
    mockCapture.mockImplementationOnce(() => { throw new Error("boom"); });
    await appleSignIn({ ok: true, newAccount: false, userId: "u1", name: null, code: "c-5" });
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
  });
});
