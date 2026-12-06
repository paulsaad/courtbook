/**
 * Post a game: a clubs refresh that fails keeps the form (mobile audit, 1 Dec; same cause as #144).
 *
 * The clubs list is cached for 10 minutes, then reloaded when the app returns to the foreground or reconnects. The
 * screen tested `clubs.error` alone, so a reload that failed replaced the form with an error page — hiding the player's
 * choices and, after a post whose answer was lost, "We couldn't confirm whether your game was posted" with Check again.
 * A first load that fails is still an error page with Try again.
 */
jest.setTimeout(20_000);
// The name rule has its own tests (nameGate.test.tsx); here the account has a name.
jest.mock("../components/NameSheet", () => ({ useNameGate: () => ({ check: () => true, sheet: null }) }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { getUser: jest.fn(), onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } } }));
const mockParams = { current: {} as Record<string, string> };
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => mockParams.current }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("../lib/online", () => ({ useOnline: () => true }));
jest.mock("../lib/gameActions", () => ({ ...jest.requireActual("../lib/gameActions"), GAME_WRITES_AVAILABLE: true }));
jest.mock("../lib/postGame", () => ({ ...jest.requireActual("../lib/postGame"), usePostGame: jest.fn(), POST_TOKEN_AVAILABLE: true }));

import type { ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import * as postGameLib from "../lib/postGame";
import PostGame from "../app/games/post";
import { bookingDays } from "../lib/days";

const from = supabase.from as jest.Mock;
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
type Answer = { data: unknown; error: unknown };
const LOST: Answer = { data: null, error: { message: "Failed to fetch" } };
const CLUB_ROW = { id: "c1", name: "Batroun Padel & Tennis Club", timezone: "Asia/Beirut", open_time: "08:00:00", close_time: "23:00:00", slot_minutes: 30, town: { name_en: "Batroun" }, courts: [{ sport: "padel", active: true }] };
const CLUBS = [{ id: "c1", name: "Batroun Padel & Tennis Club", town: "Batroun", timezone: "Asia/Beirut", openTime: "08:00:00", closeTime: "23:00:00", slotMinutes: 30, sports: ["padel"] }];
const BOOKINGS = [
  { id: "b1", clubId: "c1", clubName: "Batroun Padel & Tennis Club", timezone: "Asia/Beirut", courtName: "Padel 2", sport: "padel", startAt: "2030-01-05T16:00:00Z", endAt: "2030-01-05T17:30:00Z", gameId: null },
];
const UNCERTAIN = "We couldn't confirm whether your game was posted. Check again before posting.";

/** The clubs read answers in turn with `answers` (the last one repeats). */
function clubsServer(...answers: Answer[]) {
  from.mockImplementation((table: string) => {
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "in", "gte", "is"]) chain[m] = () => chain;
    // the sports catalogue (its own read, #203/#205): empty, so the sports this version knows are used
    chain.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
      Promise.resolve(table === "sports" ? { data: [], error: null } : answers.length > 1 ? answers.shift()! : answers[0]).then(res, rej);
    return chain;
  });
}
/** Clubs and the player's bookings already loaded (as when the form was opened earlier). */
function loadedClient() {
  const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, staleTime: Infinity, retry: false } } });
  qc.setQueryData(["post-clubs"], CLUBS);
  qc.setQueryData(["post-bookings", "me"], BOOKINGS);
  return qc;
}
async function show(ui: ReactNode, qc: QueryClient) {
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}>{ui}</QueryClientProvider></SafeAreaProvider>);
}
/** React Query passes cache changes to the screen on a zero-delay timer (notifyManager); let one pass. */
const flushQueryNotifications = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function failClubsRefresh(qc: QueryClient) {
  clubsServer(LOST);
  await act(async () => { await qc.refetchQueries({ queryKey: ["post-clubs"] }); });
  await waitFor(() => expect(qc.getQueryState(["post-clubs"])?.status).toBe("error"));   // failed in the cache…
  await flushQueryNotifications();                                                        // …and the screen was told
}
function fakePost(rpc: jest.Mock) {
  const real = jest.requireActual("../lib/postGame") as typeof postGameLib;
  (postGameLib.usePostGame as jest.Mock).mockImplementation(() => {
    const qc = new QueryClient();
    return {
      post: (args: Parameters<typeof real.postGame>[1]) => real.postGame(qc, args, { available: true, rpc, lookup: async () => { throw new TypeError("Network request failed"); } }),
      check: jest.fn(async () => ({ kind: "none" })),
      busy: false,
    };
  });
}
async function chooseTime() {
  await fireEvent.press(screen.getByText("No booking, choose a time"));
  await fireEvent.press(screen.getByText("Padel"));
  await fireEvent.press(screen.getByTestId("club-c1"));
  await fireEvent.press(screen.getByLabelText(bookingDays("Asia/Beirut", 2)[1].a11y));
  await fireEvent.press(screen.getByText("18:00"));
}

beforeEach(() => { jest.clearAllMocks(); from.mockReset(); mockParams.current = {}; fakePost(jest.fn()); });

it("a clubs refresh that fails keeps the form and the player's choices (no error page)", async () => {
  const qc = loadedClient();
  await show(<PostGame />, qc);
  await chooseTime();
  expect(screen.getByTestId("club-c1").props.accessibilityState?.selected).toBe(true);

  await failClubsRefresh(qc);
  expect(screen.queryByText("Try again")).toBeNull();
  expect(screen.getByTestId("post-submit")).toBeTruthy();
  expect(screen.getByTestId("club-c1").props.accessibilityState?.selected).toBe(true);   // the choice is still there
});

it("after a post with no answer, a failed clubs refresh keeps 'couldn't confirm' and its Check again on screen", async () => {
  fakePost(jest.fn(async () => { throw new TypeError("Network request failed"); }));
  const qc = loadedClient();
  await show(<PostGame />, qc);
  await chooseTime();
  await fireEvent.press(screen.getByTestId("post-submit"));
  expect(await screen.findByText(UNCERTAIN)).toBeTruthy();

  await failClubsRefresh(qc);
  expect(screen.getByText(UNCERTAIN)).toBeTruthy();
  expect(screen.getByTestId("post-retry")).toBeTruthy();
});

it("a first load that fails is still an error page with Try again, and Try again shows the form", async () => {
  clubsServer(LOST, { data: [CLUB_ROW], error: null });
  const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
  qc.setQueryData(["post-bookings", "me"], BOOKINGS);
  await show(<PostGame />, qc);
  expect(await screen.findByText("Try again")).toBeTruthy();
  expect(screen.queryByTestId("post-submit")).toBeNull();
  await fireEvent.press(screen.getByText("Try again"));
  expect(await screen.findByText("No booking, choose a time")).toBeTruthy();
  expect(screen.queryByText("Try again")).toBeNull();
});
