/**
 * Coach sport filter (next milestone, not 0.8.0): chips only when the listed coaches teach more than one sport; a chip
 * narrows the list to that sport's coaches; "All sports" restores it; a club's list (?club=) filters within that club.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
const mockParams = { current: {} as Record<string, string> };
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/coaches", useLocalSearchParams: () => mockParams.current }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));

import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import { coachSports, withSport, type CoachRow } from "../lib/coaches";
import Coaches from "../app/coaches/index";

const rpc = supabase.rpc as jest.Mock;
const from = supabase.from as jest.Mock;
const row = (o: Partial<CoachRow>): CoachRow => ({ coach_id: "k1", name: "Rami", sports: ["padel"], levels: ["beginner"], price_usd: 25, whatsapp: null, club_id: "c1", club_name: "Batroun Club", club_slug: "b", town: "Batroun", ...o });
const ROWS = [row({ coach_id: "k1", name: "Rami", sports: ["padel"] }), row({ coach_id: "k2", name: "Lina", sports: ["tennis", "padel"] }), row({ coach_id: "k3", name: "Omar", sports: ["squash"], club_id: "c2", club_name: "Tripoli" })];
function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><QueryClientProvider client={qc}>{ui}</QueryClientProvider></SafeAreaProvider>;
}
beforeEach(() => {
  mockParams.current = {};
  rpc.mockReset().mockResolvedValue({ data: ROWS, error: null });
  from.mockImplementation(() => { const c = { select: () => c, eq: () => c, order: async () => ({ data: [{ code: "padel", name_en: "Padel", active: true }, { code: "squash", name_en: "Squash", active: true }, { code: "tennis", name_en: "Tennis", active: true }], error: null }) }; return c; });
});

it("the sports offered: each once, in name order; filtering keeps coaches who teach it", () => {
  expect(coachSports(ROWS)).toEqual(["padel", "squash", "tennis"]);
  expect(withSport(ROWS, "padel").map((r) => r.coach_id)).toEqual(["k1", "k2"]);
  expect(withSport(ROWS, null)).toHaveLength(3);
});

it("chips narrow the list; All sports restores it", async () => {
  await render(wrap(<Coaches />));
  await screen.findByText("Omar");
  await fireEvent.press(screen.getByTestId("coach-sport-tennis"));
  await waitFor(() => expect(screen.queryByText("Rami")).toBeNull());
  expect(screen.getByText("Lina")).toBeTruthy();
  expect(screen.queryByText("Omar")).toBeNull();
  await fireEvent.press(screen.getByText("All sports"));
  expect(await screen.findByText("Omar")).toBeTruthy();
});

it("one sport only (a club's coaches all teach padel): no chips", async () => {
  mockParams.current = { club: "c1" };
  rpc.mockResolvedValue({ data: [ROWS[0], row({ coach_id: "k4", name: "Nour", sports: ["padel"] })], error: null });
  await render(wrap(<Coaches />));
  await screen.findByText("Nour");
  expect(screen.queryByTestId("coach-sport-chips")).toBeNull();
});
