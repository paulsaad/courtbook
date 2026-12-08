/**
 * WS9 (8 Dec), found by the poor-network journey: the game screens pass ErrorState a failure that gameFailure() has
 * already classified. ErrorState classified it again, and a classified failure matches nothing, so a dropped connection
 * on the Games board read "Couldn't load this · Something went wrong", a game refusal ("This game is no longer open.")
 * was replaced by the same generic line, and an ended session still offered "Try again".
 */
jest.mock("../lib/supabase", () => ({ supabase: {} }));
import { AccessibilityInfo } from "react-native";
import { render, screen } from "@testing-library/react-native";
import { ErrorState, isFailure } from "../components/StateView";
import { gameFailure } from "../lib/gameErrors";

beforeEach(() => { jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => {}); });
afterEach(() => jest.restoreAllMocks());
const dropped = { message: "Error: socket hang up", details: "", hint: "", code: "" };   // what supabase-js returns

test("a dropped connection on a game screen says No connection, and offers Try again", async () => {
  await render(<ErrorState error={gameFailure(dropped)} onRetry={() => {}} />);
  expect(screen.getByText("No connection")).toBeTruthy();
  expect(screen.getByText("No connection. Check your internet and try again.")).toBeTruthy();
  expect(screen.queryByText("Something went wrong. Try again.")).toBeNull();
  expect(screen.getByText("Try again")).toBeTruthy();
});

test("a game refusal keeps its own sentence", async () => {
  await render(<ErrorState error={gameFailure({ message: "match_closed", code: "P0001" })} onRetry={() => {}} />);
  expect(screen.getByText("This game is no longer open.")).toBeTruthy();
  expect(screen.queryByText("Something went wrong. Try again.")).toBeNull();
});

test("an ended session offers no Try again", async () => {
  await render(<ErrorState error={gameFailure({ message: "JWT expired", code: "PGRST301" })} onRetry={() => {}} />);
  expect(screen.getByText("Your session has ended. Sign in again to continue.")).toBeTruthy();
  expect(screen.queryByText("Try again")).toBeNull();
});

test("a raw error is still classified (every other screen passes the query's own error)", async () => {
  await render(<ErrorState error={dropped} onRetry={() => {}} />);
  expect(screen.getByText("No connection")).toBeTruthy();
});

test("isFailure: only a classified failure, never a raw error or a PostgREST error", () => {
  expect(isFailure({ kind: "network", message: "x" })).toBe(true);
  expect(isFailure(dropped)).toBe(false);
  expect(isFailure(Object.assign(new Error("x"), { kind: "network" }))).toBe(false);
  expect(isFailure({ kind: "other", message: "x" })).toBe(false);
  expect(isFailure(null)).toBe(false);
});
