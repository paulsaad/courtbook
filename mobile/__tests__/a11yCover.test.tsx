/**
 * WS9 (13 Dec): while a full-screen cover (age gate, welcome step) is up, the screens behind it are hidden from screen
 * readers on Android as well (importantForAccessibility), not only on iOS (accessibilityViewIsModal).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Text, View } from "react-native";
import { act, render, screen } from "@testing-library/react-native";
import { useCoverShown, useCovered } from "../lib/a11yCover";

function Cover() { useCoverShown(); return <Text>cover</Text>; }
function Behind() { const c = useCovered(); return <View testID="behind" importantForAccessibility={c ? "no-hide-descendants" : "auto"} accessibilityElementsHidden={c} />; }
function App({ a, b }: { a: boolean; b: boolean }) { return <><Behind />{a ? <Cover /> : null}{b ? <Cover /> : null}</>; }
const el = () => screen.getByTestId("behind", { includeHiddenElements: true });
const hidden = () => [el().props.importantForAccessibility, el().props.accessibilityElementsHidden];

it("C1 no cover: the screens are read normally", async () => {
  await render(<App a={false} b={false} />);
  expect(hidden()).toEqual(["auto", false]);
});
it("C2 a cover hides the screens behind it; they come back when it goes", async () => {
  const r = await render(<App a b={false} />);
  expect(hidden()).toEqual(["no-hide-descendants", true]);
  expect(screen.queryByTestId("behind")).toBeNull();          // what a screen reader meets: nothing behind the cover
  await act(async () => { r.rerender(<App a={false} b={false} />); });
  expect(hidden()).toEqual(["auto", false]);
});
it("C3 two covers at once (welcome step and age gate): hidden until both are gone", async () => {
  const r = await render(<App a b />);
  await act(async () => { r.rerender(<App a={false} b />); });
  expect(hidden()).toEqual(["no-hide-descendants", true]);
  await act(async () => { r.rerender(<App a={false} b={false} />); });
  expect(hidden()).toEqual(["auto", false]);
});
it("C4 the age gate and the welcome step register; the root layout hides the screens behind them", () => {
  for (const f of ["components/AgeGate.tsx", "components/WelcomeStep.tsx"]) expect(readFileSync(join(__dirname, "..", f), "utf8")).toMatch(/accessibilityViewIsModal testID="[a-z-]+">\n {6}<CoverShown \/>/);
  const layout = readFileSync(join(__dirname, "../app/_layout.tsx"), "utf8");
  expect(layout).toMatch(/<BehindCover>\n\s*<Stack/);
  expect(layout).toContain('importantForAccessibility={covered ? "no-hide-descendants" : "auto"}');
});
