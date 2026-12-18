/**
 * 18 Dec (WS8, WS10): coach registration and the lesson editor against a fake server answering with the contract's
 * shapes and refusal codes (lib/coach/api.ts). The server itself is Main's; these prove what the phone sends and shows.
 */
type Row = Record<string, unknown>;
const mockDb = {
  calls: [] as { fn: string; args: Row }[],
  answers: {} as Record<string, ((args: Row) => { data?: unknown; error?: { message: string } }) | undefined>,
};
const mockNav = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
let mockParams: Record<string, string> = {};
jest.mock("expo-router", () => ({ useRouter: () => mockNav, get router() { return mockNav; }, Redirect: () => null, Stack: { Screen: () => null }, useLocalSearchParams: () => mockParams }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "u-coach" } } }) }));
jest.mock("../lib/sports", () => ({ useSports: () => [{ code: "padel", name: "Padel" }, { code: "tennis", name: "Tennis" }], useSportName: () => (c: string) => c }));
jest.mock("../lib/days", () => ({ useToday: () => "2026-12-20" }));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}), impactAsync: jest.fn(async () => {}), notificationAsync: jest.fn(async () => {}) }));
jest.mock("../lib/supabase", () => ({
  supabase: {
    rpc: async (fn: string, args: Row) => { mockDb.calls.push({ fn, args }); const a = mockDb.answers[fn]?.(args) ?? {}; return { data: a.data ?? null, error: a.error ?? null }; },
    from: () => ({ select: () => ({ order: async () => ({ data: [{ id: "t-1", name_en: "Tripoli", name_ar: "طرابلس" }, { id: "t-2", name_en: "Tourza", name_ar: "طورزا" }], error: null }) }) }),
  },
}));
import { Alert } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import RegisterCoach from "../app/register-coach";
import LessonEdit from "../app/coach-lesson/edit";

const wrap = (el: React.ReactElement) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{el}</QueryClientProvider>;
const press = async (id: string) => { await fireEvent.press(screen.getByTestId(id)); await act(async () => {}); };
const calls = (fn: string) => mockDb.calls.filter((c) => c.fn === fn).map((c) => c.args);
beforeEach(() => { mockDb.calls = []; mockDb.answers = {}; mockParams = {}; jest.clearAllMocks(); });

describe("coach registration (WS8)", () => {
  it("sending an empty application names what is missing and sends nothing", async () => {
    await render(wrap(<RegisterCoach />));
    await screen.findByTestId("register-coach");
    await press("coach-send");
    expect(screen.getByTestId("coach-msg").props.children).toMatch(/^Still needed: Your name as players will see it; At least one sport;/);
    expect(calls("save_coach_application")).toHaveLength(0);
    expect(calls("submit_coach_application")).toHaveLength(0);
  });

  it("a complete application is saved, then sent at the saved revision; Arabic town search finds Tourza", async () => {
    mockDb.answers.save_coach_application = () => ({ data: [{ id: "app-1", revision: 1 }] });
    await render(wrap(<RegisterCoach />));
    await screen.findByTestId("register-coach");
    await fireEvent.changeText(screen.getByTestId("coach-name"), "Rami Haddad");
    await press("coach-sport-padel");
    await press("coach-level-beginner");
    await fireEvent.changeText(screen.getByTestId("coach-town-search"), "طورزة");
    await press(await screen.findByTestId("coach-town-t-2").then(() => "coach-town-t-2"));
    await press("offer-sport-padel");
    await fireEvent.changeText(screen.getByTestId("offer-price"), "30");
    await press("offer-add");
    await fireEvent.changeText(screen.getByTestId("coach-phone"), "+961 70 123 456");
    await press("coach-declaration");
    await press("coach-send");
    const saved = calls("save_coach_application");
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ p_id: null });
    expect(saved[0].p_fields).toMatchObject({ display_name: "Rami Haddad", sports: ["padel"], levels: ["beginner"], town_id: "t-2", phone: "+961 70 123 456", declaration: true,
      offerings: [{ kind: "individual", sport: "padel", minutes: 60, price_cents: 3000 }] });
    expect(calls("submit_coach_application")).toEqual([{ p_id: "app-1", p_revision: 1 }]);
    expect(screen.getByTestId("coach-msg").props.children).toMatch(/^Sent\./);
  });

  it("any change after ticking the declaration unticks it (changed details are declared again)", async () => {
    await render(wrap(<RegisterCoach />));
    await screen.findByTestId("register-coach");
    await press("coach-declaration");
    await fireEvent.changeText(screen.getByTestId("coach-name"), "R");
    await press("coach-send");
    expect(screen.getByTestId("coach-msg").props.children).toMatch(/The declaration/);
  });
});

describe("lesson editor (WS10)", () => {
  beforeEach(() => {
    mockDb.answers.coach_clients = () => ({ data: [{ id: "cl-1", name: "Maya", phone: null, linked: false, notes: null, upcoming: 0, unpaid_cents: 0, last_lesson: null }] });
    mockDb.answers.my_coach_application = () => ({ data: [{ id: "a", revision: 2, status: "approved", reason: null, updated_at: "2026-12-01T00:00:00Z",
      fields: { display_name: "Rami", bio: "", sports: ["padel"], levels: ["beginner"], town_id: "t-1", areas: "", qualifications: [], phone: "+96170123456", contact_via: "whatsapp", declaration: true,
        offerings: [{ kind: "individual", sport: "padel", minutes: 60, price_cents: 3000, capacity: null }] } }] });
  });
  const fill = async () => {
    await render(wrap(<LessonEdit />));
    await screen.findByTestId("lesson-edit");
    await press("le-sport-padel");
    await press(await screen.findByTestId("le-client-cl-1").then(() => "le-client-cl-1"));
  };

  it("outside the weekly hours: asks, and only 'Save anyway' sends again with the confirmation", async () => {
    const alert = jest.spyOn(Alert, "alert");
    mockDb.answers.create_lesson = (a) => (a.p_confirm_outside ? { data: [{ id: "l-9" }] } : { error: { message: "outside_hours" } });
    await fill();
    await press("le-save");
    expect(calls("create_lesson")).toHaveLength(1);
    const first = calls("create_lesson")[0];
    expect(first).toMatchObject({ p_confirm_outside: false, p_lesson: { kind: "individual", sport: "padel", minutes: 60, start: "2026-12-20T15:00:00.000Z",
      participants: [{ client_id: "cl-1", price_cents: 3000 }] } });   // 17:00 in Beirut (UTC+2); the coach's own price
    expect(alert).toHaveBeenCalledTimes(1);
    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    expect(buttons.map((b) => b.text)).toEqual(["Change it", "Save anyway"]);
    await act(async () => { buttons[1].onPress!(); });
    await act(async () => {});
    const second = calls("create_lesson")[1];
    expect(second).toMatchObject({ p_confirm_outside: true, p_request: first.p_request });   // the same request: never two lessons
    expect(mockNav.replace).toHaveBeenCalledWith({ pathname: "/coach-lesson/[id]", params: { id: "l-9" } });
  });

  it("an overlap or a full group is refused in words and nothing else is sent", async () => {
    mockDb.answers.create_lesson = () => ({ error: { message: "lesson_overlap" } });
    await fill();
    await press("le-save");
    expect(screen.getByTestId("le-problem").props.children).toBe("This time overlaps another of your lessons. Choose another time.");
    expect(calls("create_lesson")).toHaveLength(1);
    expect(mockNav.replace).not.toHaveBeenCalled();
  });

  it("a lesson changed elsewhere (stale revision) is reloaded, not overwritten", async () => {
    mockParams = { id: "l-1" };
    let rev = 3;
    mockDb.answers.coach_lesson = () => ({ data: [{ id: "l-1", rev, kind: "individual", sport: "padel", start: "2026-12-21T15:00:00Z", minutes: 60, capacity: null,
      place_club_id: null, place_text: null, note: null, status: "scheduled", participants: [{ client_id: "cl-1", name: "Maya", price_cents: 3000, paid_cents: 0, method: null, attended: null }] }] });
    mockDb.answers.update_lesson = () => { rev = 4; return { error: { message: "stale_revision" } }; };
    await render(wrap(<LessonEdit />));
    await screen.findByTestId("lesson-edit");
    await press("le-save");
    expect(calls("update_lesson")[0]).toMatchObject({ p_lesson: "l-1", p_rev: 3 });
    await act(async () => {});
    expect(mockDb.calls.filter((c) => c.fn === "coach_lesson").length).toBeGreaterThanOrEqual(2);   // read again
    expect(mockNav.back).not.toHaveBeenCalled();
  });
});
