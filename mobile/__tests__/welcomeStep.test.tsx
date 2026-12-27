/**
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
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { WelcomeStep } from "../components/WelcomeStep";
import { welcomeKey } from "../lib/accountKeys";

beforeEach(() => { mockState.age = "confirmed"; mockState.name = null; mockState.flag = null; mockState.saved = []; mockState.user = "u-1"; mockState.fail = false; for (const k of Object.keys(mockFlags)) delete mockFlags[k]; });
const show = async () => { await render(<WelcomeStep />); await act(async () => {}); };

it("shows for an account with no name, after 18+, saying it is optional, with the active catalogue and Sign out", async () => {
  await show();
  expect(screen.getByTestId("welcome-step")).toBeTruthy();
  expect(screen.getByText(/\(optional\)/)).toBeTruthy();
  expect(screen.getByText(/Skip it and start browsing now/)).toBeTruthy();
  expect(screen.getByTestId("welcome-sport-basketball")).toBeTruthy();
  expect(screen.getByTestId("welcome-signout")).toBeTruthy();
  expect(screen.queryByText(/for adults/)).toBeNull();
});

it.each([["age not answered", () => { mockState.age = "needed"; }], ["already has a name", () => { mockState.name = "Paul"; }], ["already done on this phone", () => { mockFlags[welcomeKey("u-1")] = "1"; }]])(
  "not shown when %s", async (_n, set) => {
    set();
    await show();
    expect(screen.queryByTestId("welcome-step")).toBeNull();
  });

it("Skip for now finishes it and saves nothing", async () => {
  await show();
  await act(async () => { fireEvent.press(screen.getByTestId("welcome-skip")); });
  expect(mockState.flag).toBe("1");
  expect(mockState.saved).toEqual([]);
  expect(screen.queryByTestId("welcome-step")).toBeNull();
  expect(jest.requireMock("expo-router").router.push).not.toHaveBeenCalled();   // A17: skipping opens nothing else
});

it("Save and continue saves the name and sports, then finishes", async () => {
  await show();
  fireEvent.changeText(screen.getByTestId("welcome-name"), " Paul ");
  await act(async () => { fireEvent.press(screen.getByTestId("welcome-sport-tennis")); });
  await act(async () => { fireEvent.press(screen.getByTestId("welcome-save")); });
  expect(mockState.saved).toEqual([{ name: "Paul", sports: ["tennis"] }]);
  expect(mockState.flag).toBe("1");
  expect(jest.requireMock("expo-router").router.push).toHaveBeenCalledWith("/get-started");   // A17: offered once, optional
});

