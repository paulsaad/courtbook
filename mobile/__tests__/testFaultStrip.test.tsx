// 13 Dec (Paul item 2): when a fault is on it is clearly visible on every screen; when off, nothing.
import { act, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { TestFaultBanner } from "../components/TestFaultBanner";
import { __setFaultsAvailableForTests, setFault } from "../lib/testFaults";
afterEach(() => { setFault("off"); });
it("S1 off: no strip; on: the strip names the fault and where to turn it off; off again: gone", async () => {
  __setFaultsAvailableForTests(true);
  await render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}><TestFaultBanner /></SafeAreaProvider>);
  expect(screen.queryByTestId("test-fault-strip")).toBeNull();
  await act(async () => { setFault("answer-lost"); });
  expect(screen.getByTestId("test-fault-strip")).toBeTruthy();
  expect(screen.getByText(/Test mode: answer lost/i)).toBeTruthy();
  expect(screen.getByText(/Profile → Test tools/)).toBeTruthy();
  await act(async () => { setFault("off"); });
  expect(screen.queryByTestId("test-fault-strip")).toBeNull();
});
