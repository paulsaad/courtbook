/** Android tab pages: nothing under the clock, at rest or scrolled (A20; 0.8.0 plan §6). */
import { render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { StatusBarStrip } from "../components/StatusBarStrip";
import { color } from "../lib/theme";

it("Android: an opaque strip in the page colour, exactly the status bar's height, above the content", async () => {
  await render(<StatusBarStrip top={36} platform="android" />);
  const s = StyleSheet.flatten(screen.getByTestId("status-bar-strip", { includeHiddenElements: true }).props.style);
  expect(s).toMatchObject({ position: "absolute", top: 0, height: 36, backgroundColor: color.ground, zIndex: 10 });
  expect(screen.getByTestId("status-bar-strip", { includeHiddenElements: true }).props.pointerEvents).toBe("none");   // touches go to the page
});
it("no strip on iOS, or while the offline bar uses the top edge (inset 0)", async () => {
  await render(<StatusBarStrip top={47} platform="ios" />);
  expect(screen.queryByTestId("status-bar-strip", { includeHiddenElements: true })).toBeNull();
  await render(<StatusBarStrip top={0} platform="android" />);
  expect(screen.queryByTestId("status-bar-strip", { includeHiddenElements: true })).toBeNull();
});
