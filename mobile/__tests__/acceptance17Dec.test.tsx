/**
 * 17 Dec acceptance (Paul; backend contract proposed to Main on #510 for 0154): MatchSlot's decisions on a club
 * application reach the Bell and open the right place; an approved owner finds the club workspace at once.
 */
const mockPush = jest.fn();
let mockFocus: (() => void) | null = null;
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) }, useFocusEffect: (f: () => void) => { mockFocus = f; } }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "u-1" } } }) }));
jest.mock("../lib/testBuild", () => ({ TEST_BUILD: false }));
jest.mock("../lib/desk/sampleBundle", () => ({ sampleText: null }));
let mockClubs: { club_id: string; slug: string; name: string }[] = [];
let mockReads = 0;
jest.mock("../lib/desk/source", () => ({ serverSource: () => ({ memberships: async () => { mockReads++; return { kind: "ok", value: mockClubs }; } }) }));
let mockSelect = "";
jest.mock("../lib/supabase", () => ({ supabase: { from: () => ({ select: (cols: string) => { mockSelect = cols; const q = { neq: () => q, order: () => q, limit: async () => ({ data: [], error: null }) }; return q; } }) } }));

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { APPLICATION_NOTICE_KINDS, fetchActivity, kindIcon, noticeTarget } from "../lib/activity";
import { ClubEntry } from "../components/desk/ClubEntry";

describe("Bell: club application decisions", () => {
  it("approved opens the club's workspace by the notice's club id (club mode re-checks the membership)", () => {
    expect(noticeTarget({ kind: "club_application_approved", match_id: null, application_id: "a-1", club_id: "c-1" }))
      .toEqual({ pathname: "/desk", params: { club: "c-1" }, hint: "Opens your club workspace" });
  });
  it("approved without a club id, rejected and changes requested open the application", () => {
    for (const kind of APPLICATION_NOTICE_KINDS) {
      const t = noticeTarget({ kind, match_id: null, application_id: "a-1", club_id: null });
      expect(t).toEqual({ pathname: "/club-applications/[id]", params: { id: "a-1" }, hint: "Opens your application" });
    }
  });
  it("without ids: the applications list, never nothing", () => {
    expect(noticeTarget({ kind: "club_application_changes", match_id: null })).toEqual({ pathname: "/club-applications", params: {}, hint: "Opens your applications" });
  });
  it("icons: approved ✓, rejected ✕, changes requested info", () => {
    expect([kindIcon("club_application_approved"), kindIcon("club_application_rejected"), kindIcon("club_application_changes")]).toEqual(["check", "close", "info"]);
  });
  it("the Bell reads the two new columns", async () => {
    await fetchActivity();
    expect(mockSelect.split(", ")).toEqual(expect.arrayContaining(["application_id", "club_id"]));
  });
  it("the routes exist in the app", () => {
    for (const f of ["club-applications/[id].tsx", "club-applications/index.tsx", "desk/index.tsx"]) expect(() => readFileSync(join(__dirname, "../app", f))).not.toThrow();
  });
});

describe("Profile: the club workspace entry", () => {
  const wrap = (qc: QueryClient) => render(<QueryClientProvider client={qc}><ClubEntry /></QueryClientProvider>);
  beforeEach(() => { mockPush.mockReset(); mockReads = 0; mockFocus = null; });

  it("one club: 'Open <club>' opens that club directly", async () => {
    mockClubs = [{ club_id: "c-1", slug: "cedar-padel", name: "Cedar Padel" }];
    await wrap(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    expect(await screen.findByText("Open Cedar Padel")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("profile-club-workspace"));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/desk", params: { club: "cedar-padel" } });
  });

  it("an approval made a moment ago shows on the next visit to Profile (read again on focus, not after 5 minutes)", async () => {
    mockClubs = [];
    await wrap(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    await act(async () => {});
    expect(screen.queryByTestId("profile-club-workspace")).toBeNull();
    mockClubs = [{ club_id: "c-1", slug: "cedar-padel", name: "Cedar Padel" }];
    const before = mockReads;
    await act(async () => { mockFocus?.(); });
    expect(mockReads).toBeGreaterThan(before);
    expect(await screen.findByText("Open Cedar Padel")).toBeTruthy();
  });

  it("several clubs: the workspace list", async () => {
    mockClubs = [{ club_id: "c-1", slug: "a", name: "A" }, { club_id: "c-2", slug: "b", name: "B" }];
    await wrap(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    expect(await screen.findByText("Club workspace")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("profile-club-workspace"));
    expect(mockPush).toHaveBeenCalledWith("/desk");
  });
});
