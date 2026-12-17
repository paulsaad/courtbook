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
import { decisionTarget, type ClubApplication } from "../lib/clubApplications";
import { ClubEntry } from "../components/desk/ClubEntry";

describe("Bell: club application decisions (Main's 0154: kind club_application, no ids)", () => {
  it("opens the applications screen with the notice's time, which finds the decided application", () => {
    expect(noticeTarget({ kind: APPLICATION_NOTICE_KIND, match_id: null, created_at: "2026-12-17T12:00:00.123Z" }))
      .toEqual({ pathname: "/club-applications", params: { decided: "2026-12-17T12:00:00.123Z" }, hint: "Opens your application" });
    expect(kindIcon("club_application")).toBe("court");
  });
  const app = (id: string, status: ClubApplication["status"], decided_at: string | null, club_slug: string | null = null) =>
    ({ id, status, decided_at, club_slug } as unknown as ClubApplication);
  it("approved → that club's workspace; rejected or changes requested → that application; the closest within 5 s wins", () => {
    const list = [app("a1", "approved", "2026-12-17T12:00:00.123Z", "cedar-padel"), app("a2", "rejected", "2026-12-17T12:00:03Z"), app("a3", "changes_requested", "2026-12-17T09:00:00Z")];
    expect(decisionTarget(list, "2026-12-17T12:00:00.123Z")).toEqual({ kind: "workspace", club: "cedar-padel" });
    expect(decisionTarget(list, "2026-12-17T12:00:03.001Z")).toEqual({ kind: "application", id: "a2" });
    expect(decisionTarget(list, "2026-12-17T09:00:00Z")).toEqual({ kind: "application", id: "a3" });
  });
  it("approved without a club yet → the application; nothing at that time, or no time → null (the list)", () => {
    expect(decisionTarget([app("a1", "approved", "2026-12-17T12:00:00Z", null)], "2026-12-17T12:00:00Z")).toEqual({ kind: "application", id: "a1" });
    expect(decisionTarget([app("a1", "rejected", "2026-12-17T12:00:00Z")], "2026-12-17T12:01:00Z")).toBeNull();
    expect(decisionTarget([app("a1", "submitted", null)], "2026-12-17T12:00:00Z")).toBeNull();
    expect(decisionTarget([app("a1", "rejected", "2026-12-17T12:00:00Z")], undefined)).toBeNull();
    expect(decisionTarget([app("a1", "rejected", "2026-12-17T12:00:00Z")], "not a date")).toBeNull();
  });
  it("the website routes the same kind to its applications page (same backend contract)", () => {
    expect(readFileSync(join(__dirname, "../../src/app/notifications/ActivityList.tsx"), "utf8")).toContain('n.kind === "club_application"');
  });
  it("the Bell reads no new column (0154 adds none)", async () => {
    await fetchActivity();
    expect(mockSelect).toBe("id, kind, match_id, booking_id, body, created_at, read_at, rev, actor_id");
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
