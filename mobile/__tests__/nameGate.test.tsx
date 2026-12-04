/**
 * The name rule before joining, posting or chatting (decision D/F; Paul, 4 Dec): without a name the action opens the
 * name sheet instead; saving returns to the screen and does NOT perform the action; with a name, nothing is asked.
 */
const mockState = { name: null as string | null, saved: [] as unknown[] };
jest.mock("../lib/myProfile", () => ({
  useMyProfile: () => ({ data: { name: mockState.name, phone: null, sports: [] } }),
  useSaveDetails: () => ({ isPending: false, mutateAsync: async (p: { name: string }) => { mockState.saved.push(p); mockState.name = p.name; return p; } }),
  saveProblem: () => "Couldn't save",
}));
import { Pressable, Text } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useNameGate, type NamePurpose } from "../components/NameSheet";

const action = jest.fn();
function Screen({ purpose }: { purpose: NamePurpose }) {
  const gate = useNameGate("u-1");
  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => { if (gate.check(purpose)) action(); }}><Text>Act</Text></Pressable>
      {gate.sheet}
    </>
  );
}
const show = (p: NamePurpose) => render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 393, height: 852 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Screen purpose={p} /></SafeAreaProvider>);
beforeEach(() => { mockState.name = null; mockState.saved = []; action.mockClear(); });

it.each([["join", "Add your name to join"], ["post", "Add your name to post a game"], ["chat", "Add your name to chat"]] as const)(
  "%s without a name: the sheet opens and the action is not performed", async (p, title) => {
    await show(p);
    await act(async () => { fireEvent.press(screen.getByText("Act")); });
    expect(screen.getByText(title)).toBeTruthy();
    expect(action).not.toHaveBeenCalled();
  });

it("saving the name closes the sheet and still does not perform the action; the next tap does", async () => {
  await show("join");
  await act(async () => { fireEvent.press(screen.getByText("Act")); });
  await act(async () => { fireEvent.changeText(screen.getByTestId("name-sheet-input"), "  Paul "); });
  await act(async () => { fireEvent.press(screen.getByTestId("name-sheet-save")); });
  expect(mockState.saved).toEqual([{ name: "Paul" }]);
  expect(screen.queryByTestId("name-sheet")).toBeNull();
  expect(action).not.toHaveBeenCalled();
});

it("with a name, nothing is asked", async () => {
  mockState.name = "Paul";
  await show("chat");
  await act(async () => { fireEvent.press(screen.getByText("Act")); });
  expect(action).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId("name-sheet")).toBeNull();
});

it("Not now closes the sheet without saving", async () => {
  await show("post");
  await act(async () => { fireEvent.press(screen.getByText("Act")); });
  await act(async () => { fireEvent.press(screen.getByTestId("name-sheet-cancel")); });
  expect(screen.queryByTestId("name-sheet")).toBeNull();
  expect(mockState.saved).toEqual([]);
});
