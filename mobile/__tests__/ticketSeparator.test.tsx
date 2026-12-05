/**
 * Booking confirmation ticket (Paul, Android test 5 Dec): between the band and the details, a thin continuous red line;
 * no white semicircle cut-outs and no perforated (dashed) separator. Exactly one red line: the 4 px brand rule under the band is gone (doubled red, device test 5 Dec).
 */
import { render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import { Ticket } from "../components/Ticket";
import { color } from "../lib/theme";

const flat = (s: unknown) => jest.requireActual("react-native").StyleSheet.flatten(s);

function allStyles(node: { props?: { style?: unknown }; children?: unknown[] } | null, out: Record<string, unknown>[] = []) {
  if (!node || typeof node !== "object") return out;
  if (node.props?.style) out.push(flat(node.props.style));
  for (const c of (node.children ?? []) as never[]) allStyles(c, out);
  return out;
}

it("a thin continuous red separator, no dashes, no round cut-outs; the times and the details are still there", async () => {
  await render(<Ticket date="Sat 6 Dec" start="18:00" end="19:30"><Text>Court 1</Text></Ticket>);
  const sep = flat(screen.getByTestId("ticket-separator").props.style);
  expect(sep.backgroundColor).toBe(color.red);
  expect(sep.height).toBeGreaterThan(0);
  expect(sep.height).toBeLessThanOrEqual(2);
  expect(sep.borderStyle).toBeUndefined();
  expect(screen.queryByTestId("ticket-perforation")).toBeNull();
  const styles = allStyles(screen.toJSON() as never);
  expect(styles.some((st) => st.borderStyle === "dashed" || st.borderStyle === "dotted")).toBe(false);
  expect(styles.some((st) => st.position === "absolute" && st.borderRadius === 10)).toBe(false);   // the old notches
  // Exactly one red element (device test 5 Dec: the 4 px brand rule plus the thin line read as a doubled red rule),
  // and it runs edge to edge.
  const red = styles.filter((st) => st.backgroundColor === color.red || st.borderColor === color.red || st.borderTopColor === color.red || st.borderBottomColor === color.red);
  expect(red).toHaveLength(1);
  expect(sep.marginHorizontal ?? 0).toBe(0);
  expect(screen.getByTestId("ticket-start")).toBeTruthy();
  expect(screen.getByTestId("ticket-end")).toBeTruthy();
  expect(screen.getByText("Court 1")).toBeTruthy();
});
