/**
 * Paul (16 Dec): "Report this club" on the club's Info tab, through the existing moderation flow (report_content with
 * kind 'club', 0152). Signed-in only; hidden for the club's own staff; the ordinary reasons (no photo reason); the
 * server's two refusals in plain words. The real 0152 is proven in localdbClubReport.
 */
const mockState = { session: "signed-in" as "signed-in" | "signed-out", clubs: [] as { club_id: string }[], answer: null as null | { message: string }, calls: [] as { fn: string; args: Record<string, unknown> }[] };
jest.mock("../lib/session", () => ({ useSession: () => (mockState.session === "signed-in" ? { status: "signed-in", session: { user: { id: "me" } } } : { status: "signed-out" }) }));
jest.mock("../lib/supabase", () => ({
  supabase: {
    rpc: jest.fn(async (fn: string, args: Record<string, unknown>) => {
      mockState.calls.push({ fn, args });
      if (fn === "my_clubs") return { data: mockState.clubs.map((c) => ({ ...c, slug: "s", name: "n", role: "manager", rank: 2, timezone: "Asia/Beirut", payment_mode: "on_site", published: true, is_demo: false })), error: null };
      if (fn === "report_content") return { data: null, error: mockState.answer };
      return { data: null, error: { message: "unexpected " + fn } };
    }),
    auth: { getSession: jest.fn(async () => ({ data: { session: null } })) },
  },
}));
jest.mock("../lib/authRecovery", () => ({ recoverFromAuthFailure: jest.fn() }), { virtual: true });

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ClubReport, CLUB_REPORT_REFUSED } from "../components/ClubReport";

const metrics = { frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
beforeEach(() => { mockState.session = "signed-in"; mockState.clubs = []; mockState.answer = null; mockState.calls = []; });
async function show() {
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ClubReport clubId="club-1" clubName="Cedar Padel" />
  </QueryClientProvider></SafeAreaProvider>);
  await act(async () => {}); await act(async () => {});
}
const press = async (id: string) => { await fireEvent.press(await screen.findByTestId(id)); await act(async () => {}); };
const reports = () => mockState.calls.filter((c) => c.fn === "report_content").map((c) => c.args);

it("a player reports the club: the ordinary reasons, sent as kind 'club' with the club's id, then the usual thanks", async () => {
  await show();
  await press("report-club");
  expect(screen.getByText("Report Cedar Padel")).toBeTruthy();
  expect(screen.queryByTestId("reason-photo")).toBeNull();
  for (const r of ["spam", "abuse", "inappropriate", "danger", "other"]) expect(screen.getByTestId(`reason-${r}`)).toBeTruthy();
  await press("reason-danger");
  await fireEvent.changeText(screen.getByLabelText("Note for the report"), "  Unsafe lighting on court 2  ");
  await press("report-send");
  expect(reports()).toEqual([{ p_kind: "club", p_target: "club-1", p_reason: "danger", p_note: "Unsafe lighting on court 2" }]);
  expect(screen.getByText("Report sent")).toBeTruthy();
});

it("hidden for the club's own staff, and for a signed-out visitor", async () => {
  mockState.clubs = [{ club_id: "club-1" }];
  await show();
  expect(screen.queryByTestId("report-club")).toBeNull();
  mockState.session = "signed-out";
  await show();
  expect(screen.queryByTestId("report-club")).toBeNull();
});

it("staff of ANOTHER club may report this one", async () => {
  mockState.clubs = [{ club_id: "club-2" }];
  await show();
  expect(await screen.findByTestId("report-club")).toBeTruthy();
});

it.each(["bad_target", "not_found"])("the server's refusal %s in plain words (own staff; a club no longer listed)", async (code) => {
  mockState.answer = { message: code };
  await show();
  await press("report-club"); await press("reason-spam"); await press("report-send");
  expect(await screen.findByText(CLUB_REPORT_REFUSED[code])).toBeTruthy();
});
