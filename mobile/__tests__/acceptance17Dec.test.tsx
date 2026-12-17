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
import { APPLICATION_NOTICE_KIND, fetchActivity, kindIcon, noticeTarget } from "../lib/activity";
import { ClubEntry } from "../components/desk/ClubEntry";

describe("Bell: club application decisions (Main's 0154: kind club_application with the application's id)", () => {
  it("approved, with the club's id → that club's workspace (club mode re-checks the membership)", () => {
    expect(noticeTarget({ kind: APPLICATION_NOTICE_KIND, match_id: null, application_id: "a-1", club_id: "c-1" }))
      .toEqual({ pathname: "/desk", params: { club: "c-1" }, hint: "Opens your club workspace" });
  });
  it("any other decision (or approved without a club id) → that application, read again from the server", () => {
    expect(noticeTarget({ kind: APPLICATION_NOTICE_KIND, match_id: null, application_id: "a-1", club_id: null }))
      .toEqual({ pathname: "/club-applications/[id]", params: { id: "a-1", from: "notice" }, hint: "Opens your application" });
  });
  it("a row without an id (written before the column) → the applications list; never by time", () => {
    expect(noticeTarget({ kind: APPLICATION_NOTICE_KIND, match_id: null })).toEqual({ pathname: "/club-applications", params: {}, hint: "Opens your applications" });
    expect(readFileSync(join(__dirname, "../lib/activity.ts"), "utf8")).not.toMatch(/decided_at|decided:/);
    expect(kindIcon("club_application")).toBe("court");
  });
  it("the Bell reads the application and club ids", async () => {
    await fetchActivity();
    expect(mockSelect.split(", ")).toEqual(expect.arrayContaining(["application_id", "club_id"]));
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
