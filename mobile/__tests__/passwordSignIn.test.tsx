/**
 * E7: the store-reviewer sign-in (email and password).
 * - staging: the test-account box, always open, as before (same testIDs for the automated flows);
 * - the live app: a plainly labelled link that opens the form (no switch: it must not vanish after an update);
 * - not a native build of either app: no password sign-in at all.
 * Errors on the live app never show Supabase's text and never say whether an address exists.
 */
import { PASSWORD_HELP, PASSWORD_LINK, passwordErrorText, passwordReady, passwordSignInMode } from "../lib/passwordSignIn";

const mockSignInWithPassword = jest.fn();
jest.mock("../lib/supabase", () => ({
  supabase: { auth: { signInWithPassword: (...a: unknown[]) => mockSignInWithPassword(...a), signInWithOtp: jest.fn(), verifyOtp: jest.fn() } },
}));
const mockBack = jest.fn();
jest.mock("expo-router", () => ({ router: { canGoBack: () => true, back: (...a: unknown[]) => mockBack(...a), replace: jest.fn() }, useLocalSearchParams: () => ({}) }));
jest.mock("expo-apple-authentication", () => ({}));
jest.mock("expo-linking", () => ({}));
jest.mock("expo-web-browser", () => ({ openAuthSessionAsync: jest.fn() }));
jest.mock("../lib/authRedirect", () => ({ AUTH_REDIRECT_URL: "courtbook://auth-callback" }));
jest.mock("../lib/appleAuth", () => ({ appleAvailable: async () => false, signInWithApple: jest.fn() }));
let mockVariant: string | null = "production";
jest.mock("../lib/appIdentity", () => ({ get installedVariant() { return mockVariant; }, get serverVariant() { return mockVariant; } }));

import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import SignInScreen from "../app/sign-in";

function loadSignIn(variant: string | null) {
  mockVariant = variant;
  return SignInScreen;
}

describe("who sees password sign-in", () => {
  it("from the installed app only: staging box, live link, nothing for an unknown bundle", () => {
    expect(passwordSignInMode("staging")).toBe("staging");
    expect(passwordSignInMode("production")).toBe("store");
    expect(passwordSignInMode(null)).toBe("off");
  });
});

describe("input rule", () => {
  it("needs something like an email address and a password", () => {
    expect(passwordReady("review@courtbook.app", "x")).toBe(true);
    expect(passwordReady("  review@courtbook.app ", "x")).toBe(true);
    expect(passwordReady("review@courtbook.app", "")).toBe(false);
    expect(passwordReady("review", "x")).toBe(false);
    expect(passwordReady("re view@x.y", "x")).toBe(false);
    expect(passwordReady("a@b", "x".repeat(1025))).toBe(false);
  });
});

describe("error texts", () => {
  it("live: fixed texts, never Supabase's message, one text for a wrong address or password", () => {
    const wrong = passwordErrorText({ message: "Invalid login credentials", status: 400, code: "invalid_credentials" }, "store");
    expect(wrong).toBe("That email and password don't match.");
    expect(passwordErrorText({ message: "Email not confirmed", status: 400, code: "email_not_confirmed" }, "store")).toBe(wrong);
    expect(passwordErrorText({ message: "Request rate limit reached", status: 429, code: "over_request_rate_limit" }, "store")).toMatch(/^Too many attempts/);
    const other = passwordErrorText({ message: "internal secret detail" }, "store");
    expect(other).not.toContain("secret");
    expect(other).toMatch(/connection/);
  });
  it("staging keeps the raw message for testers", () => {
    expect(passwordErrorText({ message: "Invalid login credentials" }, "staging")).toBe("Test sign-in failed: Invalid login credentials");
  });
});

describe("sign-in screen", () => {
  beforeEach(() => { mockSignInWithPassword.mockReset(); mockBack.mockReset(); });
  it("outside a native build there is no password sign-in", async () => {
    const SignIn = loadSignIn(null);
    await render(<SignIn />);
    expect(screen.queryByText(PASSWORD_LINK)).toBeNull();
    expect(screen.queryByTestId("staging-password")).toBeNull();
  });

  it("the live app shows a labelled link that opens the form, with the help text", async () => {
    const SignIn = loadSignIn("production");
    await render(<SignIn />);
    expect(screen.queryByTestId("staging-password")).toBeNull();   // closed until tapped
    await fireEvent.press(screen.getByTestId("password-sign-in-open"));
    expect(screen.getAllByText(PASSWORD_LINK).length).toBe(1);   // the box title replaces the link
    expect(screen.getByText(PASSWORD_HELP)).toBeTruthy();
    expect(screen.getByTestId("staging-password").props.secureTextEntry).toBe(true);
  });

  it("signs in with the trimmed address and the password as typed, then closes the sheet", async () => {
    mockSignInWithPassword.mockResolvedValue({ error: null });
    const SignIn = loadSignIn("production");
    await render(<SignIn />);
    await fireEvent.press(screen.getByTestId("password-sign-in-open"));
    expect(screen.getByTestId("staging-sign-in").props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByTestId("staging-email"), " review@courtbook.app ");
    await fireEvent.changeText(screen.getByTestId("staging-password"), " pass with spaces ");
    await fireEvent.press(screen.getByTestId("staging-sign-in"));
    await waitFor(() => expect(mockSignInWithPassword).toHaveBeenCalledWith({ email: "review@courtbook.app", password: " pass with spaces " }));
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
  });

  it("a wrong password: fixed text, the sheet stays, nothing of Supabase's message", async () => {
    mockSignInWithPassword.mockResolvedValue({ error: { message: "Invalid login credentials", status: 400, code: "invalid_credentials" } });
    const SignIn = loadSignIn("production");
    await render(<SignIn />);
    await fireEvent.press(screen.getByTestId("password-sign-in-open"));
    await fireEvent.changeText(screen.getByTestId("staging-email"), "review@courtbook.app");
    await fireEvent.changeText(screen.getByTestId("staging-password"), "wrong");
    await fireEvent.press(screen.getByTestId("staging-sign-in"));
    await waitFor(() => expect(screen.getByText("That email and password don't match.")).toBeTruthy());
    expect(screen.queryByText(/Invalid login credentials/)).toBeNull();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it("a network failure is caught and explained", async () => {
    mockSignInWithPassword.mockRejectedValue(new Error("Network request failed"));
    const SignIn = loadSignIn("production");
    await render(<SignIn />);
    await fireEvent.press(screen.getByTestId("password-sign-in-open"));
    await fireEvent.changeText(screen.getByTestId("staging-email"), "review@courtbook.app");
    await fireEvent.changeText(screen.getByTestId("staging-password"), "x");
    await fireEvent.press(screen.getByTestId("staging-sign-in"));
    await waitFor(() => expect(screen.getByText(/Check your connection/)).toBeTruthy());
  });

  it("staging: the test-account box is open at once, with the same testIDs as the automated flows", async () => {
    const SignIn = loadSignIn("staging");
    await render(<SignIn />);
    expect(screen.getByText("Staging test account")).toBeTruthy();
    expect(screen.queryByTestId("password-sign-in-open")).toBeNull();
    for (const id of ["staging-email", "staging-password", "staging-sign-in"]) expect(screen.getByTestId(id)).toBeTruthy();
    expect(screen.queryByText(PASSWORD_HELP)).toBeNull();
  });
});
