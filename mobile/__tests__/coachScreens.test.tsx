/**
 * 18 Dec (WS8, WS10): coach registration and the lesson editor against a fake server answering with the contract's
 * shapes and refusal codes (lib/coach/contract.ts). The server itself is Main's; these prove what the phone sends and shows.
 */
type Row = Record<string, unknown>;
const mockDb = {
  calls: [] as { fn: string; args: Row }[],
  answers: {} as Record<string, ((args: Row) => { data?: unknown; error?: { message: string } }) | undefined>,
  tables: {} as Record<string, Row[]>,
};
const TOWNS = [{ id: "t-1", name_en: "Tripoli", name_ar: "طرابلس" }, { id: "t-2", name_en: "Tourza", name_ar: "طورزا" }];
const mockNav = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
let mockParams: Record<string, string> = {};
jest.mock("expo-router", () => ({ useRouter: () => mockNav, get router() { return mockNav; }, Redirect: () => null, Stack: { Screen: () => null }, useLocalSearchParams: () => mockParams }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "u-coach" } } }) }));
jest.mock("../lib/sports", () => ({ useSports: () => [{ code: "padel", name: "Padel" }, { code: "tennis", name: "Tennis" }], useCourtSports: () => [{ code: "padel", name: "Padel" }, { code: "tennis", name: "Tennis" }], useLessonSports: () => [{ code: "padel", name: "Padel" }, { code: "tennis", name: "Tennis" }], useGameSports: () => [{ code: "padel", name: "Padel" }, { code: "tennis", name: "Tennis" }], useSportName: () => (c: string) => c }));
jest.mock("../lib/days", () => ({ useToday: () => "2026-12-20", sportName: jest.requireActual("../lib/days").sportName }));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}), impactAsync: jest.fn(async () => {}), notificationAsync: jest.fn(async () => {}) }));
jest.mock("../lib/supabase", () => ({
  supabase: {
    rpc: async (fn: string, args: Row) => { mockDb.calls.push({ fn, args }); const a = mockDb.answers[fn]?.(args) ?? {}; return { data: a.data ?? null, error: a.error ?? null }; },
    from: (t: string) => {
      const rows = (mockDb.tables[t] ?? []) as Row[];
      const q: Record<string, unknown> = {};
      const chain = () => q;
      for (const k of ["select", "eq", "is", "ilike", "overlaps", "limit"]) q[k] = chain;
      q.order = async () => ({ data: rows, error: null });
      q.then = (r: (v: unknown) => unknown) => r({ data: rows, error: null });
      return q;
    },
  },
}));
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import RegisterCoach from "../app/register-coach";
import LessonEdit from "../app/coach-lesson/edit";

const wrap = (el: React.ReactElement) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{el}</QueryClientProvider>;
const press = async (id: string) => { await fireEvent.press(screen.getByTestId(id)); await act(async () => {}); };
const calls = (fn: string) => mockDb.calls.filter((c) => c.fn === fn).map((c) => c.args);
beforeEach(() => { mockDb.calls = []; mockDb.answers = {}; mockDb.tables = { towns: TOWNS }; mockParams = {}; jest.clearAllMocks(); });

describe("coach registration (WS8, s12)", () => {
  it("sending an empty application names what is missing and sends nothing", async () => {
    await render(wrap(<RegisterCoach />));
    await screen.findByTestId("register-coach");
    await press("coach-send");
    expect(screen.getByTestId("coach-msg").props.children).toMatch(/^Still needed: At least one sport; The levels you coach; Your town;/);
    expect(calls("submit_coach_application")).toHaveLength(0);
  });

  it("a complete application is sent once, as 0159 reads it; Arabic town search finds Tourza", async () => {
    mockDb.answers.submit_coach_application = () => ({ data: { id: "app-1", status: "submitted", revision: 1 } });
    await render(wrap(<RegisterCoach />));
    await screen.findByTestId("register-coach");
    await press("coach-sport-padel");
    await press("coach-level-beginner");
    await fireEvent.changeText(screen.getByTestId("coach-town-search"), "طورزة");
    await screen.findByTestId("coach-town-t-2");
    await press("coach-town-t-2");
    await fireEvent.changeText(screen.getByTestId("coach-whatsapp"), "+961 70 123 456");
    await fireEvent.changeText(screen.getByTestId("coach-price"), "25");
    await press("coach-declaration");
    await press("coach-send");
    expect(calls("submit_coach_application")).toEqual([{ p_id: null, p_revision: null, p_data: { sports: ["padel"], levels: ["beginner"], town_id: "t-2", bio: "",
      whatsapp: "+961 70 123 456", price_usd: 25, declaration: true } }]);
    expect(screen.getByTestId("coach-msg").props.children).toMatch(/^Sent\./);
  });

  it("changes requested: MatchSlot's reason is shown, the details come back, and it is resent at its revision", async () => {
    mockDb.answers.my_coach_application = () => ({ data: { application: { id: "app-1", revision: 2, status: "changes_requested", reason: "Add your town", updated_at: "2026-12-17T00:00:00Z",
      data: { sports: ["padel"], levels: ["beginner"], town_id: "t-1", bio: "Juniors", whatsapp: "+96170123456", price_usd: 20 } }, coach: null } });
    mockDb.answers.submit_coach_application = () => ({ data: { id: "app-1", status: "submitted", revision: 3 } });
    await render(wrap(<RegisterCoach />));
    await screen.findByTestId("coach-app-reason");
    expect(screen.getByTestId("coach-app-reason").props.children).toEqual(["MatchSlot: ", "Add your town"]);
    await press("coach-declaration");
    await press("coach-send");
    expect(calls("submit_coach_application")[0]).toMatchObject({ p_id: "app-1", p_revision: 2, p_data: { bio: "Juniors", price_usd: 20 } });
  });

  it("any change after ticking the declaration unticks it (changed details are declared again)", async () => {
    await render(wrap(<RegisterCoach />));
    await screen.findByTestId("register-coach");
    await press("coach-declaration");
    await fireEvent.changeText(screen.getByTestId("coach-bio"), "R");
    await press("coach-send");
    expect(screen.getByTestId("coach-msg").props.children).toMatch(/The declaration/);
  });
});

const LESSON = (rev: number) => ({ id: "l-1", rev, kind: "individual", sport: "padel", during: '["2026-12-21 15:00:00+00","2026-12-21 16:00:00+00")', capacity: 1, place_club_id: null,
  place_text: null, status: "scheduled", note: null, clubs: null,
  lesson_participants: [{ id: "p-1", client_id: "cl-1", status: "in", price_usd: "30.00", paid_usd: "0", paid_method: null, attended: null, coach_clients: { name: "Maya" } }] });

describe("lesson editor (WS10, s12)", () => {
  beforeEach(() => {
    mockDb.tables.coach_clients = [{ id: "cl-1", name: "Maya", phone: null, notes: null, profile_id: null, lesson_participants: [] },
      { id: "cl-2", name: "Karim", phone: null, notes: null, profile_id: null, lesson_participants: [] }];
    mockDb.tables.coach_offerings = [{ id: "o-1", kind: "individual", sport: "padel", minutes: 60, price_usd: "30.00", capacity: 1 }];
    mockDb.answers.my_coach_application = () => ({ data: { application: null, coach: { id: "co-1", sports: ["padel"], levels: ["beginner"], town_id: "t-1", bio: "", whatsapp: "+96170123456",
      price_usd: 30, independent_at: "2026-12-01T00:00:00Z", active: true, blocked: false } } });
  });
  const fill = async () => {
    await render(wrap(<LessonEdit />));
    await screen.findByTestId("lesson-edit");
    await press("le-sport-padel");
    await screen.findByTestId("le-client-cl-1");
    await press("le-client-cl-1");
  };

  it("a new lesson is created once with the coach's own price (17:00 Beirut = 15:00 UTC), then opened", async () => {
    mockDb.answers.create_lesson = () => ({ data: "l-9" });
    await fill();
    await press("le-save");
    expect(calls("create_lesson")).toEqual([{ p_kind: "individual", p_sport: "padel", p_start: "2026-12-20T15:00:00.000Z", p_minutes: 60, p_capacity: 1, p_place_club: null,
      p_place_text: null, p_booking: null, p_clients: ["cl-1"], p_price: 30, p_note: null }]);
    expect(mockNav.replace).toHaveBeenCalledWith({ pathname: "/coach-lesson/[id]", params: { id: "l-9" } });
  });

  it("an overlap is refused in words, nothing else is sent, and the day is read again (a lost answer may have saved it)", async () => {
    mockDb.answers.create_lesson = () => ({ error: { message: "lesson_overlap" } });
    await fill();
    await press("le-save");
    expect(screen.getByTestId("le-problem").props.children).toBe("This time overlaps another of your lessons.");
    expect(calls("create_lesson")).toHaveLength(1);
    expect(mockNav.replace).not.toHaveBeenCalled();
  });

  it("an existing lesson: the change at its revision, then the client swap through remove and add", async () => {
    mockParams = { id: "l-1" };
    mockDb.tables.lessons = [LESSON(3)];
    mockDb.answers.update_lesson = () => ({ data: 4 });
    mockDb.answers.add_lesson_participant = () => ({ data: "p-2" });
    await render(wrap(<LessonEdit />));
    await screen.findByTestId("lesson-edit");
    await screen.findByTestId("le-client-cl-2");
    await press("le-client-cl-2");   // individual: picking Karim replaces Maya
    await press("le-save");
    expect(calls("update_lesson")[0]).toMatchObject({ p_lesson: "l-1", p_rev: 3, p_minutes: 60 });
    expect(calls("remove_lesson_participant")).toEqual([{ p_lesson: "l-1", p_client: "cl-1" }]);
    expect(calls("add_lesson_participant")).toEqual([{ p_lesson: "l-1", p_client: "cl-2", p_price: 30 }]);
    await waitFor(() => expect(mockNav.back).toHaveBeenCalled());
  });

  it("a lesson changed elsewhere (stale) is refused in words and read again, never overwritten", async () => {
    mockParams = { id: "l-1" };
    mockDb.tables.lessons = [LESSON(3)];
    mockDb.answers.update_lesson = () => ({ error: { message: "stale_lesson" } });
    await render(wrap(<LessonEdit />));
    await screen.findByTestId("lesson-edit");
    await press("le-save");
    expect(calls("update_lesson")[0]).toMatchObject({ p_rev: 3 });
    expect(calls("add_lesson_participant")).toHaveLength(0);
    expect(mockNav.back).not.toHaveBeenCalled();
  });
});
