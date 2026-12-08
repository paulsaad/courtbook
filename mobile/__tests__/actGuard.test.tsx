/**
 * WS1 (8 Dec, afternoon): deliberate-fault control for e2e/actGuard.ts. Two act() scopes that overlap and end in the
 * wrong order (what an un-awaited fireEvent followed by another act does) leave React's act queue installed; the guard
 * must see it. This test then closes the scope it opened so the file can go on.
 */
import { act } from "react";
import { Text } from "react-native";
import { render, screen } from "@testing-library/react-native";
import { actQueueOpen } from "../e2e/actGuard";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("an overlapping act() leaves the queue open and the next render blank; the guard detects it", async () => {
  const err = jest.spyOn(console, "error").mockImplementation(() => {});
  const outer = act(async () => { await sleep(60); });   // started, not awaited (the un-awaited event)
  await act(async () => { await sleep(5); });             // a second act that ends first
  const open = actQueueOpen();
  await outer;                                             // close the first one (the fix: await it)
  err.mockRestore();
  expect(open).toBe(true);
});

test("awaited acts leave nothing open, and a screen renders", async () => {
  await act(async () => { await sleep(5); });
  await act(async () => { await sleep(5); });
  expect(actQueueOpen()).toBe(false);
  await render(<Text>rendered</Text>);
  expect(screen.getByText("rendered")).toBeTruthy();
});
