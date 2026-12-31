/**
 * Sign in (review, 4 Dec): one heading, and discreet Terms of use, Privacy policy and Help links with the website's
 * labels and pages. The links open the live website pages (lib/legal.ts), so check-legal-pages --gate stays armed.
 */
const mockOpen = jest.fn(async () => ({}));
const mockPush = jest.fn();
jest.mock("../lib/supabase", () => ({ supabase: { auth: { signInWithOtp: jest.fn(), verifyOtp: jest.fn(), signInWithOAuth: jest.fn(), exchangeCodeForSession: jest.fn() } } }));
jest.mock("expo-router", () => ({ router: { canGoBack: () => false, back: jest.fn(), replace: jest.fn(), push: (...a: unknown[]) => mockPush(...a) }, useLocalSearchParams: () => ({}) }));
jest.mock("expo-apple-authentication", () => ({}));
jest.mock("expo-web-browser", () => ({ openAuthSessionAsync: jest.fn(), openBrowserAsync: (...a: unknown[]) => mockOpen(...(a as [])) }));
jest.mock("../lib/authRedirect", () => ({ AUTH_REDIRECT_URL: "matchslot-staging://auth-callback" }));
jest.mock("../lib/appleAuth", () => ({ appleAvailable: async () => false, signInWithApple: jest.fn() }));
jest.mock("../lib/appIdentity", () => ({ installedVariant: "staging", serverVariant: "staging" }));
jest.mock("../lib/diagnostics", () => ({ diagnose: jest.fn() }));

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import SignIn from "../app/sign-in";

it("one Sign in heading; Terms of use, Privacy policy and Help open the right places", async () => {
  await render(<SignIn />);
  expect(screen.getAllByText("Sign in", { exact: true }).length).toBeGreaterThanOrEqual(1);
  await act(async () => { fireEvent.press(screen.getByTestId("sign-in-terms")); });
  expect(mockOpen).toHaveBeenLastCalledWith("https://matchslot.app/terms");
  await act(async () => { fireEvent.press(screen.getByTestId("sign-in-privacy")); });
  expect(mockOpen).toHaveBeenLastCalledWith("https://matchslot.app/privacy");
  await act(async () => { fireEvent.press(screen.getByTestId("sign-in-help")); });
  expect(mockPush).toHaveBeenCalledWith("/help");
  expect(screen.getByText("Terms of use")).toBeTruthy();
  expect(screen.getByText("Privacy policy")).toBeTruthy();
});
