/**
 * F2 review S2 (26 Nov): the age screen's "Sign out" is an ordinary sign-out, so it ends this phone's session only
 * (scope local), like Profile. It used the auth-js default (global), which signed the person out on every device.
 */
import { fireEvent, render, screen } from "@testing-library/react-native";

const mockSignOut = jest.fn(async (_o?: unknown) => ({ error: null }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.requireActual("./fixtures/builderRpc").builderRpc().mockImplementation(async () => ({ data: null, error: null })), auth: { signOut: (o?: unknown) => mockSignOut(o), getUser: jest.fn(async () => ({ data: { user: null } })), getSession: jest.fn(async () => ({ data: { session: { access_token: "t", user: { id: mockUser.id } } }, error: null })) } } }));
const mockUser = { id: "me" };
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: mockUser.id, email: `${mockUser.id}@example.com` } } }) }));
jest.mock("../lib/age", () => ({ useAgeState: () => "needed", useConfirmAge: () => async () => null }));

import { AgeGate } from "../components/AgeGate";

it("'No, I am under 18' → Sign out: this phone only (scope local), never the default (global)", async () => {
  await render(<AgeGate />);
  await fireEvent.press(screen.getByTestId("age-no"));
  await fireEvent.press(screen.getByTestId("age-signout"));
  expect(mockSignOut).toHaveBeenCalledTimes(1);
  expect(mockSignOut).toHaveBeenCalledWith({ scope: "local" });
});

it("a new account that has not answered the age question can still reach account deletion, and come back (review, 4 Dec)", async () => {
  await render(<AgeGate />);
  await fireEvent.press(screen.getByTestId("age-delete-account"));
  expect(screen.getByTestId("delete-account")).toBeTruthy();
  expect(screen.queryByTestId("age-yes")).toBeNull();
  await fireEvent.press(screen.getByTestId("age-delete-back"));
  expect(screen.getByTestId("age-yes")).toBeTruthy();
  // the answer "under 18" also keeps the way to deletion
  await fireEvent.press(screen.getByTestId("age-no"));
  await fireEvent.press(screen.getByTestId("age-delete-account"));
  expect(screen.getByTestId("delete-account")).toBeTruthy();
});


it("Sign out is on the screen before answering, and signs out this phone only", async () => {
  mockSignOut.mockClear();
  await render(<AgeGate />);
  await fireEvent.press(screen.getByTestId("age-signout-top"));
  expect(mockSignOut).toHaveBeenCalledWith({ scope: "local" });
});

it("no adults-only wording: the question stays, the platform is not described as adults-only", async () => {
  await render(<AgeGate />);
  expect(screen.getByText("Are you 18 or over?")).toBeTruthy();
  expect(screen.queryByText(/is for (people aged|ages) 18/)).toBeNull();
  await fireEvent.press(screen.getByTestId("age-no"));
  expect(screen.queryByText(/is for (people aged|ages) 18/)).toBeNull();
});

it("switching accounts resets the screen: another account starts at the question", async () => {
  mockUser.id = "a";
  const r = await render(<AgeGate />);
  await fireEvent.press(screen.getByTestId("age-no"));
  expect(screen.getByTestId("age-back")).toBeTruthy();
  mockUser.id = "b";
  await r.rerender(<AgeGate />);
  expect(screen.getByTestId("age-yes")).toBeTruthy();
  expect(screen.queryByTestId("age-back")).toBeNull();
  await fireEvent.press(screen.getByTestId("age-delete-account"));
  mockUser.id = "c";
  await r.rerender(<AgeGate />);
  expect(screen.queryByTestId("age-delete")).toBeNull();
  expect(screen.getByText("c@example.com")).toBeTruthy();
  mockUser.id = "me";
});

it("deletion from the age screen sits inside a keyboard-avoiding view (its code and password fields stay above the keyboard)", async () => {
  await render(<AgeGate />);
  await fireEvent.press(screen.getByTestId("age-delete-account"));
  const lift = screen.getByTestId("age-gate-keyboard");
  const { within } = jest.requireActual("@testing-library/react-native");
  expect(within(lift).getByTestId("delete-account")).toBeTruthy();
});
