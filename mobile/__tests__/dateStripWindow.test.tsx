/**
 * The whole booking window is one tap away (ChatGPT review, 4 Dec): "More dates" after the strip opens every day of the
 * window; the selected day is emerald with the red indicator (design standards v1).
 */
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}) }));
import { StyleSheet } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { DateStrip } from "../components/DateStrip";
import { bookingDays } from "../lib/days";
import { color } from "../lib/theme";

const days = bookingDays("Asia/Beirut", 15);
const wrap = (el: React.ReactElement) => render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 393, height: 852 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>{el}</SafeAreaProvider>);

it("More dates lists every day of the window and picks one", async () => {
  const onSelect = jest.fn();
  await wrap(<DateStrip days={days} selected={days[0].key} onSelect={onSelect} more windowNote="Book up to 14 days ahead" />);
  expect(screen.getByLabelText("More dates. Book up to 14 days ahead")).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByTestId("more-dates")); });
  expect(screen.getByTestId("date-sheet")).toBeTruthy();
  for (const d of days) expect(screen.getByTestId(`sheet-day-${d.key}`)).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByTestId(`sheet-day-${days[14].key}`)); });
  expect(onSelect).toHaveBeenCalledWith(days[14].key);
  expect(screen.queryByTestId("date-sheet")).toBeNull();
});

it("the selected day is emerald, never black or red", async () => {
  await wrap(<DateStrip days={days} selected={days[1].key} onSelect={() => {}} />);
  const style = StyleSheet.flatten(screen.getByTestId(`day-${days[1].key}`).props.style);
  expect(style.backgroundColor).toBe(color.cedar);
  expect(screen.queryByTestId("more-dates")).toBeNull();
});
