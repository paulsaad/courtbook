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

import { byMonth } from "../components/DateStrip";
it("More dates comes first, before the days, so it is visible without scrolling", async () => {
  await wrap(<DateStrip days={days} selected={days[0].key} onSelect={() => {}} more windowNote="Book up to 14 days ahead" />);
  const order = screen.getAllByRole(/tab|button/).map((e) => e.props.testID);
  expect(order[0]).toBe("more-dates");
});
it("the sheet names each month and scrolls (a window crossing into January)", async () => {
  const dec = Array.from({ length: 15 }, (_, i) => { const d = new Date(Date.UTC(2026, 11, 25 + i, 12)); const key = d.toISOString().slice(0, 10); return { key, weekday: "x", day: String(d.getUTCDate()), a11y: key }; });
  expect(byMonth(dec).map((m) => [m.title, m.days.length])).toEqual([["December 2026", 7], ["January 2027", 8]]);
  await wrap(<DateStrip days={dec} selected={dec[0].key} onSelect={() => {}} more />);
  await act(async () => { fireEvent.press(screen.getByTestId("more-dates")); });
  expect(screen.getByTestId("month-December 2026")).toBeTruthy();
  expect(screen.getByTestId("month-January 2027")).toBeTruthy();
  expect(screen.getByTestId("date-sheet-scroll")).toBeTruthy();
});
