/**
 * A3 (#187) wiring: the root asks Apple when an account with Apple signs in and each time the app comes back to the
 * foreground; REVOKED signs this phone out (scope local) and says why. The rules themselves: appleAuth.test "A3".
 */
const mockState = jest.fn();
jest.mock("expo-apple-authentication", () => ({
  getCredentialStateAsync: (...a: unknown[]) => mockState(...a),
  AppleAuthenticationCredentialState: { REVOKED: 0, AUTHORIZED: 1, NOT_FOUND: 2, TRANSFERRED: 3 },
}));
const mockSignOut = jest.fn(async () => ({ error: null }));
const mockNow = { id: "u1" as string | null };   // who the phone's stored session belongs to right now
jest.mock("../lib/supabase", () => ({ supabase: { auth: {
  signOut: (...a: unknown[]) => mockSignOut(...(a as [])),
  getSession: async () => ({ data: { session: mockNow.id ? { user: { id: mockNow.id } } : null } }),
} } }));
const mockSession = { current: { status: "signed-in", session: { user: { id: "u1", identities: [{ provider: "apple", identity_data: { sub: "001.abc" } }] } } } as unknown };
jest.mock("../lib/session", () => ({ useSession: () => mockSession.current }));

import { Alert, AppState } from "react-native";
import { act, render, waitFor } from "@testing-library/react-native";
import { AppleCredentialWatcher } from "../components/AppleCredentialWatcher";
import { APPLE_STOPPED } from "../lib/appleCredentialState";

let alert: jest.SpyInstance;
let onChange: ((s: string) => void) | null = null;
beforeEach(() => {
  jest.clearAllMocks();
  alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  jest.spyOn(AppState, "addEventListener").mockImplementation((_e, cb) => { onChange = cb as never; return { remove: jest.fn() } as never; });
});
afterEach(() => jest.restoreAllMocks());

it("authorised at sign-in, revoked on return to the foreground: signed out here, and told", async () => {
  mockState.mockResolvedValueOnce(1);
  await render(<AppleCredentialWatcher os="ios" />);
  await waitFor(() => expect(mockState).toHaveBeenCalledWith("001.abc"));
  expect(mockSignOut).not.toHaveBeenCalled();
  mockState.mockResolvedValueOnce(0);
  await act(async () => { onChange?.("active"); });
  await waitFor(() => expect(mockSignOut).toHaveBeenCalledWith({ scope: "local" }));
  expect(alert).toHaveBeenCalledWith(APPLE_STOPPED.title, APPLE_STOPPED.body);
});

it("an account without Apple: Apple is never asked", async () => {
  mockSession.current = { status: "signed-in", session: { user: { id: "u2", identities: [{ provider: "email" }] } } };
  await render(<AppleCredentialWatcher os="ios" />);
  await act(async () => { onChange?.("active"); });
  expect(mockState).not.toHaveBeenCalled();
  expect(mockSignOut).not.toHaveBeenCalled();
});

it("Android: Apple is never asked", async () => {
  mockSession.current = { status: "signed-in", session: { user: { id: "u3", identities: [{ provider: "apple", identity_data: { sub: "001.abc" } }] } } };
  await render(<AppleCredentialWatcher os="android" />);
  await act(async () => { onChange?.("active"); });
  expect(mockState).not.toHaveBeenCalled();
});

it("the account switches while Apple is answering about the previous one: nobody is signed out", async () => {
  mockSession.current = { status: "signed-in", session: { user: { id: "u1", identities: [{ provider: "apple", identity_data: { sub: "001.abc" } }] } } };
  mockNow.id = "u1";
  let answer: (v: number) => void = () => {};
  mockState.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
  await render(<AppleCredentialWatcher os="ios" />);
  await waitFor(() => expect(mockState).toHaveBeenCalled());
  mockNow.id = "u2";                                   // another account signed in on this phone meanwhile
  await act(async () => { answer(0); });               // ...then Apple says the first account's credential is revoked
  expect(mockSignOut).not.toHaveBeenCalled();
  expect(alert).not.toHaveBeenCalled();
});
