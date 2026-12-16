/**
 * Account switching during the optional welcome (review, 4 Dec): nothing typed, chosen or failed carries over.
 * The optional welcome (approved 4 Dec): once per account on this phone, after the 18+ question, only without a name;
 * Skip for now and Save and continue both finish it; nothing is required; Sign out is on the screen.
 */
const mockState = { age: "confirmed", name: null as string | null, flag: null as string | null, saved: [] as unknown[], user: "u-1", fail: false };
const mockFlags: Record<string, string> = {};
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(async (k: string) => mockFlags[k] ?? null), setItemAsync: jest.fn(async (k: string, v: string) => { mockFlags[k] = v; mockState.flag = v; }) }));
jest.mock("../lib/supabase", () => ({ supabase: { auth: { signOut: jest.fn(async () => ({})) } } }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: mockState.user, email: `${mockState.user}@example.com` } } }) }));
jest.mock("../lib/age", () => ({ useAgeState: () => mockState.age }));
jest.mock("../lib/sports", () => ({ useSports: () => [{ code: "basketball", name: "Basketball" }, { code: "football", name: "Football" }, { code: "padel", name: "Padel" }, { code: "tennis", name: "Tennis" }] }));
jest.mock("../lib/myProfile", () => ({
  useMyProfile: () => ({ data: { name: mockState.name, phone: null, sports: [] } }),
  useSaveDetails: () => ({ isPending: false, mutateAsync: async (p: unknown) => { if (mockState.fail) throw new Error("x"); mockState.saved.push(p); return p; } }),
  saveProblem: () => "Couldn't save",
}));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}) }));

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { WelcomeStep } from "../components/WelcomeStep";
import { welcomeKey } from "../lib/accountKeys";


it("switching accounts mid-way: the next account starts empty (no typed name, sports or error carry over)", async () => {
  mockState.user = "u-9";
  const r = await render(<WelcomeStep />); await act(async () => {});
  const input = await screen.findByTestId("welcome-name");
  await act(async () => { fireEvent.changeText(input, "Paul"); });
  await act(async () => { fireEvent.press(screen.getByTestId("welcome-sport-tennis")); });
  mockState.fail = true;
  await act(async () => { fireEvent.press(screen.getByTestId("welcome-save")); });
  expect(await screen.findByText("Couldn't save")).toBeTruthy();
  mockState.user = "u-10"; mockState.fail = false;
  await act(async () => { r.rerender(<WelcomeStep />); });
  await act(async () => {});
  expect(await screen.findByText("u-10@example.com")).toBeTruthy();
  expect(screen.getByTestId("welcome-name").props.value).toBe("");
  expect(screen.queryByText("Couldn't save")).toBeNull();
  expect(screen.getByTestId("welcome-sport-tennis").props.accessibilityState.selected).toBe(false);
  await act(async () => { fireEvent.press(screen.getByTestId("welcome-skip")); });
  expect(Object.keys(mockFlags)).toEqual([welcomeKey("u-10")]);   // finishing for one account never finishes it for another
});
